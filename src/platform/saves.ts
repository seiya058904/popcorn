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
export type LoadStatus = 'loaded' | 'empty' | 'recovered' | 'corrupted' | 'read-failed' | 'incompatible';

export interface SaveOptions {
  /** Number of read attempts per slot before treating a read as failed. */
  readRetries?: number;
  /** Base delay in ms between read retries. */
  retryDelayMs?: number;
}

export interface LoadOutcome {
  status: LoadStatus;
  source: 'new' | 'main' | 'backup' | 'rescue' | 'none';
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

type ParsedSave = Extract<LoadResult, { ok: true }>;
type SaveSummary = Pick<GameState, 'stage' | 'totalEarned' | 'popcorn'>;

export interface SaveConflict {
  readonly status: 'conflict';
  readonly writeProtected: true;
  readonly current: SaveSummary;
  readonly stored: SaveSummary;
  readonly source: LoadOutcome['source'];
  readonly migrated: boolean;
  /** Only exporting this exact session makes a subsequent confirmation valid. */
  exportBackup(): string | null;
  cancel(): void;
}

export type RetryOutcome = LoadOutcome | SaveConflict;

interface Candidate {
  status: LoadStatus;
  source: LoadOutcome['source'];
  recovered: boolean;
  save?: ParsedSave;
  rescue?: string | null;
  slots?: string;
}

const failedRead: Candidate = { status: 'read-failed', source: 'none', recovered: true };
const summary = ({ stage, totalEarned, popcorn }: GameState): SaveSummary => ({ stage, totalEarned, popcorn });
// The absence clock alone isn't play. Compare everything else, including albums, RNG and timers.
const progress = (state: GameState): string => JSON.stringify({ ...state, savedAt: 0 });

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type VersionChange = Pick<LoadOutcome, 'migrated' | 'upgraded' | 'converted'>;

const versionChange = (result: ParsedSave): VersionChange => ({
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
  private baseline = '';
  private pending?: { choice: SaveConflict; progress: string; slots: string; exported: boolean };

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

  get canImport(): boolean {
    return this.store.persistent !== false && (!this.writeProtected || this.loadStatus === 'corrupted');
  }

  /** Only confirmed damage can be replaced. A failed read or a newer version is never consent. */
  authorizeOverwrite(): void {
    if (this.enabled && !this.replacing && this.loadStatus === 'corrupted') this.writeProtected = false;
  }

  private canWrite(): boolean {
    return this.enabled && !this.replacing && !this.writeProtected;
  }

  /** Only boot may start from a read-only fallback. Live sessions must go through retryLoad. */
  async load(now = Date.now()): Promise<LoadOutcome> {
    if (this.loadStatus !== 'unloaded' || this.replacing || !this.enabled) throw new Error('Session already started');
    this.replacing = true;
    try {
      const candidate = await this.readCandidate(this.store);
      return this.apply(candidate, now);
    } finally {
      this.replacing = false;
    }
  }

  /** A choice is good for one retry and only for the exact disk and session it showed. */
  async retryLoad(now = Date.now(), nextStore = this.store, confirmed?: SaveConflict): Promise<RetryOutcome> {
    if (!this.enabled || this.replacing || !this.writeProtected || this.loadStatus === 'unloaded') {
      return this.describe(failedRead);
    }
    this.replacing = true;
    const pending = this.pending;
    this.pending = undefined;
    try {
      const candidate = nextStore.persistent === false ? failedRead : await this.readCandidate(nextStore);
      const outcome = this.describe(candidate);
      if (!this.enabled) return this.describe(failedRead);
      if (outcome.writeProtected) {
        this.loadStatus = outcome.status;
        if (outcome.status === 'corrupted') this.store = nextStore;
        return outcome;
      }

      const current = progress(this.sim.state);
      const accepted = confirmed && pending?.choice === confirmed && pending.exported && pending.progress === current
        && pending.slots === candidate.slots;
      // A different tab may have cleared the slots after the preview. Do not undo its wipe.
      if (confirmed && !candidate.save) return this.describe(failedRead);
      if (candidate.save && !accepted && (current !== this.baseline || confirmed)) {
        // The old corrupt-slot authorization no longer applies to a valid candidate.
        this.loadStatus = 'read-failed';
        const choice: SaveConflict = {
          status: 'conflict', writeProtected: true, source: candidate.source,
          current: summary(this.sim.state), stored: summary(candidate.save.state),
          migrated: outcome.migrated,
          exportBackup: () => {
            if (!this.enabled || this.pending?.choice !== choice || progress(this.sim.state) !== current) return null;
            const text = this.exportText();
            const parsed = parseSave(text);
            if (!parsed.ok) return null;
            // A visible hopper can have a timer just below zero. Loading clamps it to zero.
            if (progress(parsed.state) !== progress({ ...this.sim.state, hopperTimer: Math.max(0, this.sim.state.hopperTimer) })) return null;
            this.pending.exported = true;
            return text;
          },
          cancel: () => {
            if (this.pending?.choice === choice) this.pending = undefined;
          },
        };
        this.pending = { choice, progress: current, slots: candidate.slots!, exported: false };
        return choice;
      }
      // A verified empty store has nothing to restore. Keep any temporary progress intact.
      this.store = nextStore;
      return this.apply(candidate, now);
    } finally {
      this.replacing = false;
    }
  }

  private async readSlot(store: KeyValueStore, slot: 'main' | 'backup' | 'rescue'): Promise<string | null | undefined> {
    for (let attempt = 0; attempt < this.readRetries; attempt += 1) {
      try {
        return slot === 'rescue' ? store.readRescue() : await store.read(slot);
      } catch {
        if (attempt + 1 < this.readRetries && this.retryDelayMs > 0) {
          await wait(this.retryDelayMs * (attempt + 1));
        }
      }
    }
    return undefined; // Only null means the slot was confirmed absent.
  }

  /** Reads and validates all slots without loading the simulation or touching storage. */
  private async readCandidate(store: KeyValueStore): Promise<Candidate> {
    if (store.primaryUnavailable) return failedRead;
    const [main, backup] = await Promise.all([this.readSlot(store, 'main'), this.readSlot(store, 'backup')]);
    // Check the synchronous exit copy last, after any delayed database transactions.
    const rescue = await this.readSlot(store, 'rescue');
    const parse = (text: string | null | undefined) => text == null ? null : parseSave(text);
    const primary = parse(main);
    const spare = parse(backup);
    const exit = parse(rescue);
    const unreadable = main === undefined || backup === undefined || rescue === undefined;
    if ([primary, spare, exit].some(result => result && !result.ok && result.error === 'future-version')) {
      return { ...failedRead, status: 'incompatible' };
    }

    const newestBackup = spare?.ok ? { source: 'backup' as const, save: spare } : null;
    // On confirmed main corruption/absence (!unreadable), compare backup vs rescue by savedAt so
    // a stale exit copy never rolls back a newer valid backup. On unreadable main, keep rescue
    // as the read-only fallback preview while the session remains write-protected.
    const newestPrimary = primary?.ok ? { source: 'main' as const, save: primary } : unreadable ? null : newestBackup;
    const picked = exit?.ok && (!newestPrimary || exit.state.savedAt >= newestPrimary.save.state.savedAt)
      ? { source: 'rescue' as const, save: exit }
      : primary?.ok ? { source: 'main' as const, save: primary }
      : newestBackup;
    if (unreadable) return { ...failedRead, ...picked };
    if (!picked) {
      if (main !== null || backup !== null || rescue !== null) return { ...failedRead, status: 'corrupted' };
      return { status: 'empty', source: 'new', recovered: false };
    }
    return {
      ...picked, rescue, slots: JSON.stringify([main, backup, rescue]),
      status: picked.source === 'backup' ? 'recovered' : 'loaded',
      recovered: picked.source === 'backup' && main !== null,
    };
  }

  private describe({ status, source, recovered, save }: Candidate): LoadOutcome {
    return {
      status, source, recovered,
      writeProtected: status === 'read-failed' || status === 'corrupted' || status === 'incompatible',
      ...(save ? versionChange(save) : { migrated: false, upgraded: false, converted: null }),
      offline: null,
    };
  }

  private apply(candidate: Candidate, now: number): LoadOutcome {
    const outcome = this.describe(candidate);
    this.knownRescue = candidate.rescue ?? null;
    this.loadStatus = outcome.status;
    this.writeProtected = outcome.writeProtected;
    if (candidate.save) this.sim.load(candidate.save.state);
    if (this.writeProtected) this.baseline = progress(this.sim.state);
    if (candidate.save) outcome.offline = this.collectOffline(now);
    if (outcome.writeProtected) return outcome;
    // Only a confirmed load may consume the previous import's migration receipt.
    const note = takeImportNote();
    return note && candidate.save && !changed(outcome) ? { ...outcome, ...note } : outcome;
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
          try {
            if (this.store.readRescue() === this.knownRescue) this.store.clearRescue();
            this.knownRescue = null;
          } catch {
            // Keep an unreadable copy and still refresh the backup after a successful commit.
          }
        }
        if (refreshBackup) await this.store.write('backup', text);
      })
      .catch((error: unknown) => console.warn(`Save failed: ${String(error)}`));
    return text;
  }

  exportText(): string {
    return serializeSave({ ...this.sim.state, savedAt: Date.now() });
  }

  /**
   * A reload must only follow a committed main slot. Keep the old backup, block autosave
   * and pagehide from racing the replacement, and let a wipe wait for the same queue.
   */
  private async replaceForReload(next: GameState, authorized = false): Promise<boolean> {
    if (!this.enabled || this.replacing || this.store.persistent === false) return false;
    if (this.writeProtected && !(authorized && this.canImport)) return false;
    this.replacing = true;
    try {
      await this.writing;
      if (!this.enabled || (this.writeProtected && !(authorized && this.canImport))) return false;
      next.savedAt = Date.now();
      const write = this.store.write('main', serializeSave(next));
      this.writing = write.catch(() => undefined);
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
    if (!this.canWrite() || this.store.persistent === false) return false;
    this.replacing = true;
    try {
      await this.writing;
      if (!this.enabled || this.writeProtected) return false;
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
