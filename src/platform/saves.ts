import { elapsedSince, migrationResetsRun, parseSave, serializeSave, type LoadError, type LoadResult, type UpgradeConversion } from '../sim/save.ts';
import type { OfflineReport, Simulation } from '../sim/simulation.ts';
import type { GameState } from '../sim/state.ts';
import { reloadNote, type KeyValueStore } from './storage.ts';

const AUTOSAVE_SECONDS = 30;
/** The backup slot is refreshed every few saves, so one bad write cannot take both copies. */
const BACKUP_EVERY = 4;
const DEFAULT_READ_RETRIES = 3;
const DEFAULT_RETRY_DELAY_MS = 120;

export type ImportError = LoadError | 'storage';
export type LoadStatus = 'loaded' | 'empty' | 'recovered' | 'corrupted' | 'read-failed';

export interface SaveOptions {
  /** Number of read attempts per slot before treating a read as failed. */
  readRetries?: number;
  /** Base delay in ms between read retries. */
  retryDelayMs?: number;
}

export interface LoadOutcome {
  status: LoadStatus;
  source: 'new' | 'main' | 'backup';
  /** The main save existed or failed to read and could not be used directly. */
  recovered: boolean;
  /** Writes are blocked until existing save state is reliably confirmed or the user authorizes overwriting. */
  writeProtected: boolean;
  /** The save came from an older version whose run could not continue. */
  migrated: boolean;
  /** The save came from an older version and its run carries on, with new things to discover. */
  upgraded: boolean;
  /** The save's old upgrades were moved onto the upgrade rows, with what was paid back. */
  converted: UpgradeConversion | null;
  offline: OfflineReport | null;
}

type SlotRead =
  | { state: 'ok'; text: string }
  | { state: 'empty' }
  | { state: 'failed' };

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type VersionChange = Pick<LoadOutcome, 'migrated' | 'upgraded' | 'converted'>;

const versionChange = (result: Extract<LoadResult, { ok: true }>): VersionChange => ({
  migrated: migrationResetsRun(result.migratedFrom),
  upgraded: result.migratedFrom !== null && !migrationResetsRun(result.migratedFrom),
  converted: migrationResetsRun(result.migratedFrom) ? null : result.converted,
});

const changed = (change: VersionChange): boolean => change.migrated || change.upgraded || change.converted !== null;

/** What an imported save's version change was, left for the reload after the import to tell. */
function takeImportNote(): VersionChange | null {
  const text = reloadNote.take();
  if (text === null) return null;
  try {
    const note = JSON.parse(text) as Partial<VersionChange>;
    const converted = note.converted;
    const validConversion = converted === null || (typeof converted === 'object' && Number.isFinite(converted?.rungs) && Number.isFinite(converted?.refunded));
    if (typeof note.migrated !== 'boolean' || typeof note.upgraded !== 'boolean' || !validConversion) return null;
    return { migrated: note.migrated, upgraded: note.upgraded, converted: converted ?? null };
  } catch {
    return null;
  }
}

export class SaveManager {
  /** Reports commits to the main slot separately from the less frequent backup. */
  onSave?: (saved: boolean) => void;
  private readonly sim: Simulation;
  private store: KeyValueStore;
  private readonly readRetries: number;
  private readonly retryDelayMs: number;
  private timer = AUTOSAVE_SECONDS;
  private saves = 0;
  private writing: Promise<void> = Promise.resolve();
  /** Only retire a copy that this session loaded or created itself. */
  private knownRescue: string | null = null;
  private enabled = true;
  private replacing = false;
  /** Block all destructive/overwriting saves until load() reliably confirms existing save state. */
  private writeProtected = true;
  private loadStatus: LoadStatus | 'unloaded' = 'unloaded';

  constructor(sim: Simulation, store: KeyValueStore, options: SaveOptions = {}) {
    this.sim = sim;
    this.store = store;
    this.readRetries = Math.max(1, options.readRetries ?? DEFAULT_READ_RETRIES);
    this.retryDelayMs = Math.max(0, options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS);
  }

  get status(): LoadStatus | 'unloaded' {
    return this.loadStatus;
  }

  get isWriteProtected(): boolean {
    return this.writeProtected;
  }

  /** Explicitly authorizes overwriting unconfirmed or damaged save slots after user confirmation. */
  authorizeOverwrite(): void {
    this.writeProtected = false;
  }

  private canWrite(): boolean {
    return this.enabled && !this.replacing && !this.writeProtected;
  }

  async load(now = Date.now()): Promise<LoadOutcome> {
    const outcome = await this.loadSaved(now);
    // A save imported just before this load was already brought up to date and stored; its own
    // version change only survives in the note the import left.
    const note = takeImportNote();
    return note && outcome.source !== 'new' && !changed(outcome) ? { ...outcome, ...note } : outcome;
  }

  /** Retries reading saves (optionally with a newly reopened store) without clearing existing slots. */
  async retryLoad(now = Date.now(), nextStore?: KeyValueStore): Promise<LoadOutcome> {
    await this.writing;
    if (nextStore) this.store = nextStore;
    return this.load(now);
  }

  private async readSlot(slot: 'main' | 'backup'): Promise<SlotRead> {
    for (let attempt = 0; attempt < this.readRetries; attempt += 1) {
      try {
        const text = await this.store.read(slot);
        return text === null ? { state: 'empty' } : { state: 'ok', text };
      } catch {
        if (attempt + 1 < this.readRetries && this.retryDelayMs > 0) {
          await wait(this.retryDelayMs * (attempt + 1));
        }
      }
    }
    return { state: 'failed' };
  }

  private async loadSaved(now: number): Promise<LoadOutcome> {
    if (this.store.primaryUnavailable) {
      this.knownRescue = null;
      this.writeProtected = true;
      this.loadStatus = 'read-failed';
      return {
        status: 'read-failed',
        source: 'new',
        recovered: true,
        writeProtected: true,
        migrated: false,
        upgraded: false,
        converted: null,
        offline: null,
      };
    }

    const mainRead = await this.readSlot('main');
    const parsedMain = mainRead.state === 'ok' ? parseSave(mainRead.text) : null;
    // A rescue copy only exists when the last regular save may not have finished.
    const rescueText = this.store.readRescue();
    const rescue = rescueText === null ? null : parseSave(rescueText);

    // Main slot read failed: we cannot confirm whether main is intact or newer than rescue/backup.
    // Keep write protection active so no autosave, event save, or exit save can overwrite it.
    if (mainRead.state === 'failed') {
      this.knownRescue = null;
      this.writeProtected = true;
      this.loadStatus = 'read-failed';
      if (rescue?.ok) {
        this.sim.load(rescue.state);
        return {
          status: 'read-failed',
          source: 'main',
          recovered: true,
          writeProtected: true,
          ...versionChange(rescue),
          offline: this.collectOffline(now),
        };
      }
      const backupRead = await this.readSlot('backup');
      if (backupRead.state === 'ok') {
        const parsedBackup = parseSave(backupRead.text);
        if (parsedBackup.ok) {
          this.sim.load(parsedBackup.state);
          return {
            status: 'read-failed',
            source: 'backup',
            recovered: true,
            writeProtected: true,
            ...versionChange(parsedBackup),
            offline: this.collectOffline(now),
          };
        }
      }
      return {
        status: 'read-failed',
        source: 'new',
        recovered: true,
        writeProtected: true,
        migrated: false,
        upgraded: false,
        converted: null,
        offline: null,
      };
    }

    // Main slot was reliably read (ok, empty, or corrupted).
    if (rescue?.ok && (!parsedMain?.ok || rescue.state.savedAt >= parsedMain.state.savedAt)) {
      this.knownRescue = rescueText;
      this.writeProtected = false;
      this.loadStatus = 'loaded';
      this.sim.load(rescue.state);
      return {
        status: 'loaded',
        source: 'main',
        recovered: false,
        writeProtected: false,
        ...versionChange(rescue),
        offline: this.collectOffline(now),
      };
    }
    if (parsedMain?.ok) {
      this.knownRescue = rescueText;
      this.writeProtected = false;
      this.loadStatus = 'loaded';
      this.sim.load(parsedMain.state);
      return {
        status: 'loaded',
        source: 'main',
        recovered: false,
        writeProtected: false,
        ...versionChange(parsedMain),
        offline: this.collectOffline(now),
      };
    }

    const backupRead = await this.readSlot('backup');
    if (backupRead.state === 'failed') {
      this.knownRescue = null;
      this.writeProtected = true;
      this.loadStatus = 'read-failed';
      return {
        status: 'read-failed',
        source: 'new',
        recovered: true,
        writeProtected: true,
        migrated: false,
        upgraded: false,
        converted: null,
        offline: null,
      };
    }

    if (backupRead.state === 'ok') {
      const parsedBackup = parseSave(backupRead.text);
      if (parsedBackup.ok) {
        this.knownRescue = rescueText;
        this.writeProtected = false;
        this.loadStatus = 'recovered';
        this.sim.load(parsedBackup.state);
        return {
          status: 'recovered',
          source: 'backup',
          recovered: mainRead.state === 'ok',
          writeProtected: false,
          ...versionChange(parsedBackup),
          offline: this.collectOffline(now),
        };
      }
      this.knownRescue = null;
      this.writeProtected = true;
      this.loadStatus = 'corrupted';
      return {
        status: 'corrupted',
        source: 'new',
        recovered: true,
        writeProtected: true,
        migrated: false,
        upgraded: false,
        converted: null,
        offline: null,
      };
    }

    // Both main and backup were reliably read and neither has a valid save.
    const hadCorrupted = mainRead.state === 'ok' || rescueText !== null;
    this.knownRescue = null;
    this.writeProtected = hadCorrupted;
    this.loadStatus = hadCorrupted ? 'corrupted' : 'empty';
    return {
      status: this.loadStatus,
      source: 'new',
      recovered: hadCorrupted,
      writeProtected: hadCorrupted,
      migrated: false,
      upgraded: false,
      converted: null,
      offline: null,
    };
  }

  private collectOffline(now: number): OfflineReport | null {
    const report = this.sim.applyOffline(elapsedSince(this.sim.state.savedAt, now));
    // Restart the absence clock, so the same time away can never be paid twice.
    if (now > this.sim.state.savedAt) this.sim.state.savedAt = now;
    return report;
  }

  /**
   * Credits time spent suspended or in a background tab, and restarts the absence clock.
   * `activeUntil` is when the game last ran: after a stall the economy was already played up to then,
   * so the absence starts there rather than at the last save, which can be half a minute earlier.
   */
  resume(now = Date.now(), activeUntil = 0): OfflineReport | null {
    if (activeUntil > this.sim.state.savedAt && activeUntil <= now) this.sim.state.savedAt = activeUntil;
    const report = this.collectOffline(now);
    // A clock that jumped backward also restarts here, so play is not lost to it later.
    this.sim.state.savedAt = now;
    return report;
  }

  tick(deltaSeconds: number): void {
    if (!this.canWrite()) return;
    this.timer -= deltaSeconds;
    if (this.timer <= 0) void this.save();
  }

  /** Saves are chained, so a slow write can never finish after a newer one. */
  save(now = Date.now()): Promise<void> {
    if (this.canWrite()) this.enqueue(now);
    return this.writing;
  }

  /** For a page being hidden or closed: the regular save may be cut off, so keep a copy too. */
  saveForExit(now = Date.now()): void {
    if (!this.canWrite()) return;
    this.knownRescue = this.enqueue(now);
    this.store.writeRescue(this.knownRescue);
  }

  private enqueue(now: number): string {
    this.timer = AUTOSAVE_SECONDS;
    this.sim.state.savedAt = now;
    const text = serializeSave(this.sim.state);
    const priorRescue = this.knownRescue;
    this.saves += 1;
    const refreshBackup = this.saves % BACKUP_EVERY === 1;
    this.writing = this.writing
      .then(async () => {
        try {
          await this.store.write('main', text);
        } catch (error) {
          this.onSave?.(false);
          throw error;
        }
        this.onSave?.(true);
        // Retire an earlier rescue even after the clock moved back. Never
        // retire a different exit copy made while this commit was pending.
        if (this.knownRescue === text || (priorRescue !== null && this.knownRescue === priorRescue)) {
          if (this.store.readRescue() === this.knownRescue) this.store.clearRescue();
          this.knownRescue = null;
        }
        if (refreshBackup) await this.store.write('backup', text);
      })
      .catch((error: unknown) => console.warn(`Save failed: ${String(error)}`));
    return text;
  }

  exportText(): string {
    this.sim.state.savedAt = Date.now();
    return serializeSave(this.sim.state);
  }

  /**
   * A reload must only follow a committed main slot. Keep the old backup, block autosave
   * and pagehide from racing the replacement, and let a wipe wait for the same queue.
   */
  private async replaceForReload(next: GameState, authorized = false): Promise<boolean> {
    if (!this.enabled || this.replacing || this.store.persistent === false) return false;
    if (!authorized && this.writeProtected) return false;
    this.replacing = true;
    next.savedAt = Date.now();
    const write = this.writing.then(() => this.store.write('main', serializeSave(next)));
    this.writing = write.catch(() => undefined);
    try {
      await write;
      this.store.clearRescue();
      // Navigation can take several ticks. Only the next page may write the
      // replacement, including the synchronous rescue copy made at pagehide.
      this.disable();
      return true;
    } catch {
      return false;
    } finally {
      this.replacing = false;
    }
  }

  async restartRun(skin?: number): Promise<boolean> {
    const fresh = this.sim.nextRunState(skin);
    if (!fresh || !await this.replaceForReload(fresh, false)) return false;
    return this.sim.restartRun(fresh);
  }

  async importText(text: string): Promise<ImportError | null> {
    const parsed = parseSave(text.trim());
    if (!parsed.ok) return parsed.error;
    if (!await this.replaceForReload(parsed.state, true)) return 'storage';
    this.sim.load(parsed.state);
    const change = versionChange(parsed);
    if (changed(change)) reloadNote.write(JSON.stringify(change));
    return null;
  }

  /** A committed replacement or wipe must survive the outgoing page's last frame. */
  disable(): void {
    this.enabled = false;
  }

  async wipe(): Promise<boolean> {
    if (!this.enabled || this.replacing || this.store.persistent === false) return false;
    this.replacing = true;
    try {
      await this.writing;
      await this.store.clearSaves();
      this.store.clearRescue();
      this.disable();
      return true;
    } catch {
      return false;
    } finally {
      this.replacing = false;
    }
  }
}
