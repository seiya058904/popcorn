import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { STAGES } from '../../src/content/stages.ts';
import { EventBus } from '../../src/events/bus.ts';
import type { GameEvents } from '../../src/events/game-events.ts';
import { SaveManager, type RetryOutcome, type SaveConflict } from '../../src/platform/saves.ts';
import { memoryStore, type KeyValueStore } from '../../src/platform/storage.ts';
import { checksum, parseSave, serializeSave } from '../../src/sim/save.ts';
import { createState } from '../../src/sim/state.ts';
import { Simulation } from '../../src/sim/simulation.ts';

const T0 = 1_800_000_000_000;

function session(store: KeyValueStore): { sim: Simulation; saves: SaveManager } {
  const sim = new Simulation(new EventBus<GameEvents>());
  return { sim, saves: new SaveManager(sim, store, { retryDelayMs: 0 }) };
}

async function startedSession(store: KeyValueStore, now = T0): Promise<{ sim: Simulation; saves: SaveManager }> {
  const created = session(store);
  await created.saves.load(now);
  return created;
}

/** A store whose regular writes never land, like a page killed mid-save. */
function dyingStore(store: KeyValueStore): KeyValueStore {
  return {
    read: (slot) => store.read(slot),
    write: () => new Promise(() => undefined),
    clearSaves: () => store.clearSaves(),
    writeRescue: (text) => store.writeRescue(text),
    readRescue: () => store.readRescue(),
    clearRescue: () => store.clearRescue(),
  };
}

/** Memory backing with a persistent store's replacement and wipe semantics. */
function diskStore(store: KeyValueStore): KeyValueStore {
  return { ...dyingStore(store), write: (slot, text) => store.write(slot, text) };
}

function conflict(outcome: RetryOutcome): SaveConflict {
  if (outcome.status !== 'conflict') throw Error(`Expected a choice, got ${outcome.status}`);
  return outcome;
}

describe('saving as the page goes away', () => {
  it('keeps progress even if the regular write never finishes', async () => {
    const store = memoryStore();
    const first = await startedSession(store);
    first.sim.state.popcorn = 10;
    await first.saves.save(T0);
    const leaving = await startedSession(dyingStore(store));
    leaving.sim.state.popcorn = 99;
    leaving.saves.saveForExit(T0 + 1000);
    const next = session(store);
    await next.saves.load(T0 + 1000);
    expect(next.sim.state.popcorn).toBe(99);
  });

  it('drops the copy once the regular save has landed', async () => {
    const store = memoryStore();
    const { sim, saves } = await startedSession(store);
    sim.state.popcorn = 5;
    saves.saveForExit(T0);
    expect(store.readRescue()).not.toBeNull();
    await saves.save(T0);
    expect(store.readRescue()).toBeNull();
  });

  it('ignores a copy older than the main save', async () => {
    const store = memoryStore();
    const old = await startedSession(store);
    old.sim.state.popcorn = 1;
    old.saves.saveForExit(T0);
    const stale = store.readRescue()!;
    const current = await startedSession(store);
    current.sim.state.popcorn = 50;
    await current.saves.save(T0 + 5000);
    store.writeRescue(stale);
    const next = session(store);
    await next.saves.load(T0 + 5000);
    expect(next.sim.state.popcorn).toBe(50);
  });

  it('retires the previous exit copy when a recovered run is saved after a clock rollback', async () => {
    const store = memoryStore();
    const old = await startedSession(dyingStore(store));
    old.sim.state.owned[0] = 1;
    old.saves.saveForExit(T0);
    const resumed = session(store);
    await resumed.saves.load(T0 - 10000);
    expect(resumed.sim.state.owned[0]).toBe(1);
    resumed.sim.state.owned[0] = 2;
    await resumed.saves.save(T0 - 5000);
    const reopened = session(store);
    await reopened.saves.load(T0 - 5000);
    expect(reopened.sim.state.owned[0]).toBe(2);
    expect(store.readRescue()).toBeNull();
  });

  it.each(['before', 'during'])('a save cannot retire another session’s emergency copy made %s the write', async (when) => {
    const store = memoryStore();
    const first = await startedSession(store);
    const latest = await startedSession(dyingStore(store));
    latest.sim.state.owned[0] = 3;
    if (when === 'before') latest.saves.saveForExit(T0 + 1);
    const write = first.saves.save(T0);
    if (when === 'during') latest.saves.saveForExit(T0 + 1);
    await write;
    const reopened = session(store);
    await reopened.saves.load(T0 + 1);
    expect(reopened.sim.state.owned[0]).toBe(3);
  });

  it('recovers an old backup taken between the last stage break and the ending event', async () => {
    const store = memoryStore();
    const last = createState();
    last.stage = STAGES.length;
    last.totalEarned = STAGES.at(-1)!.threshold;
    await store.write('main', 'broken');
    await store.write('backup', serializeSave(last));
    const { sim, saves } = session(store);
    expect(await saves.load()).toMatchObject({ status: 'recovered', source: 'backup', recovered: true, writeProtected: false });
    sim.step(1 / 60);
    expect(sim.state.ended).toBe(true);
    expect(sim.state.legacy.achievements).toContain('moon');
    expect(sim.nextRunState()?.legacy.runs).toBe(1);
  });

  it('can still finish an imported run with an impossible final stage', async () => {
    const { sim, saves } = await startedSession(diskStore(memoryStore()));
    const broken = { ...createState(), stage: STAGES.length, totalEarned: 100 };
    expect(await saves.importText(serializeSave(broken))).toBeNull();
    expect(sim.state).toMatchObject({ stage: 0, ended: false, totalEarned: 100 });
    sim.state.totalEarned = STAGES.at(-1)!.threshold;
    sim.step(1 / 60);
    expect(sim.state.ended).toBe(true);
    expect(sim.nextRunState()?.legacy.runs).toBe(1);
  });

  it('never turns incomplete or overflowing input into an accepted replacement', async () => {
    const store = memoryStore();
    const { sim, saves } = await startedSession(diskStore(store));
    sim.state.popcorn = 42;
    await saves.save(T0);
    const before = await store.read('main');
    for (const raw of [
      {}, { version: 2 }, { ...createState(), version: undefined }, { ...createState(), version: '5' },
      { ...createState(), owned: [100_000] },
    ]) {
      const body = JSON.stringify(raw);
      const text = JSON.stringify({ format: 'pop-popcorn-save', version: 5, sum: checksum(body), body });
      expect(await saves.importText(text)).toBe('invalid-data');
      expect(await store.read('main')).toBe(before);
      expect(sim.state.popcorn).toBe(42);
    }
    const extended = { ...createState(), __converted: { rungs: 'untrusted' } };
    expect(parseSave(serializeSave(extended))).toMatchObject({ ok: true, converted: null });
  });

  it('says whether an older save kept its run or had to start over', async () => {
    const wrap = (raw: object): string => {
      const body = JSON.stringify(raw);
      return JSON.stringify({ format: 'pop-popcorn-save', version: (raw as { version: number }).version, sum: checksum(body), body });
    };
    const v3 = { ...createState(), version: 3, owned: [5, 0, 0, 0, 0, 0, 0, 0, 0, 0], totalEarned: 500, savedAt: T0 };
    const kept = memoryStore();
    await kept.write('main', wrap(v3));
    const carried = session(kept);
    expect(await carried.saves.load(T0)).toMatchObject({ status: 'loaded', source: 'main', migrated: false, upgraded: true, converted: { rungs: 0, refunded: 0 } });
    expect(carried.sim.state.owned[0]).toBe(5);

    const reset = memoryStore();
    await reset.write('main', wrap({ ...v3, version: 2 }));
    expect(await session(reset).saves.load(T0)).toMatchObject({ status: 'loaded', migrated: true, upgraded: false, converted: null });

    const current = memoryStore();
    const fresh = await startedSession(current);
    await fresh.saves.save(T0);
    expect(await session(current).saves.load(T0)).toMatchObject({ status: 'loaded', migrated: false, upgraded: false, converted: null });
  });

  it('after a stall, pays only for the time the game was not running, not again for what it already played', async () => {
    const { sim, saves } = await startedSession(memoryStore());
    sim.state.owned[0] = 40;
    sim.invalidate();
    await saves.save(T0);
    // The game played on for 25 seconds after that save, then the machine slept for ten minutes.
    const report = saves.resume(T0 + 25_000 + 600_000, T0 + 25_000)!;
    expect(report.seconds).toBeCloseTo(600);
    // Without a later frame to go by, the last save is all there is.
    await saves.save(T0);
    expect(saves.resume(T0 + 600_000)!.seconds).toBeCloseTo(600);
  });

  it('keeps the whole old run through failed imports and restarts, even after a late abort', async () => {
    const store = memoryStore();
    let fail = true;
    const disk: KeyValueStore = {
      ...dyingStore(store),
      write: (slot, value) => fail ? Promise.reject(new Error('quota')) : store.write(slot, value),
    };
    const { sim, saves } = await startedSession(disk);
    sim.state.popcorn = 42;
    sim.state.ended = true;
    const original = sim.state;
    const text = session(store).saves.exportText();
    store.writeRescue(saves.exportText());
    expect(await saves.importText(text)).toBe('storage');
    expect(await saves.restartRun()).toBe(false);
    expect(sim.state).toBe(original);
    expect(sim.state.legacy.runs).toBe(0);
    expect(store.readRescue()).not.toBeNull();
    fail = false;
    await saves.save(T0);
    const recovered = session(store);
    await recovered.saves.load(T0);
    expect(recovered.sim.state).toMatchObject({ popcorn: 42, ended: true });
    expect(await saves.restartRun()).toBe(true);
    expect(sim.state.legacy.runs).toBe(1);
    expect(store.readRescue()).toBeNull();
    const reopened = session(store);
    await reopened.saves.load();
    expect(reopened.sim.state.legacy.runs).toBe(1);
  });

  it('commits the chosen enamel and the next run in one save', async () => {
    const store = memoryStore();
    const { sim, saves } = await startedSession(diskStore(store));
    sim.state.ended = true;
    sim.state.legacy.runs = 2;
    sim.state.legacy.potSkin = 2;
    expect(await saves.restartRun(5)).toBe(false);
    expect(sim.state.legacy).toMatchObject({ runs: 2, potSkin: 2 });
    expect(await saves.restartRun(1)).toBe(true);
    const reopened = session(store);
    await reopened.saves.load();
    expect(reopened.sim.state.legacy).toMatchObject({ runs: 3, potSkin: 1 });
  });

  it.each(['restart', 'import'])('preserves the committed %s until a slow navigation finishes', async (kind) => {
    const store = memoryStore();
    const { sim, saves } = await startedSession(diskStore(store));
    if (kind === 'restart') {
      sim.state.ended = true;
      expect(await saves.restartRun()).toBe(true);
    } else {
      expect(await saves.importText(session(store).saves.exportText())).toBeNull();
    }
    const committed = await store.read('main');
    sim.step(0.1);
    expect(sim.state.totalEarned).toBeGreaterThan(0);
    saves.saveForExit();
    await saves.save();
    expect(await store.read('main')).toBe(committed);
    expect(store.readRescue()).toBeNull();
  });

  it('never reloads on a volatile store or carries a held cannon across saves', async () => {
    const { sim, saves } = await startedSession(memoryStore());
    sim.cannonHeld = true;
    const text = saves.exportText();
    expect(await saves.importText(text)).toBe('storage');
    expect(await saves.wipe()).toBe(false);
    sim.load(createState());
    expect(sim.cannonHeld).toBe(false);
  });

  it('a failed wipe keeps the exit copy and allows saving again', async () => {
    const store = memoryStore();
    store.clearSaves = async () => { throw new Error('aborted'); };
    const { sim, saves } = await startedSession(diskStore(store));
    store.writeRescue(saves.exportText());
    expect(await saves.wipe()).toBe(false);
    expect(store.readRescue()).not.toBeNull();
    sim.state.popcorn = 42;
    await saves.save(T0);
    expect(await store.read('main')).toBe(serializeSave(sim.state));
  });

  it('a wipe removes the copy too, but keeps settings', async () => {
    const store = memoryStore();
    await store.write('settings', 'keep');
    const { saves } = await startedSession(diskStore(store));
    saves.saveForExit(T0);
    expect(await saves.wipe()).toBe(true);
    expect(await store.read('main')).toBeNull();
    expect(await store.read('backup')).toBeNull();
    expect(await store.read('settings')).toBe('keep');
    expect(store.readRescue()).toBeNull();
    saves.saveForExit(T0 + 1);
    expect(store.readRescue()).toBeNull();
  });

  it('protects writes when storage reads fail on boot instead of silently starting a writable new game', async () => {
    const backing = memoryStore();
    const saved = createState();
    saved.popcorn = 77;
    await backing.write('backup', serializeSave(saved));
    const flakyMain: KeyValueStore = {
      ...dyingStore(backing),
      read: (slot) => slot === 'main' ? Promise.reject(new Error('idb abort')) : backing.read(slot),
    };
    const fromBackup = session(flakyMain);
    expect(await fromBackup.saves.load(T0)).toMatchObject({
      status: 'read-failed',
      source: 'backup',
      recovered: true,
      writeProtected: true,
    });
    expect(fromBackup.sim.state.popcorn).toBe(77);
    expect(fromBackup.saves.isWriteProtected).toBe(true);

    // If rescue exists while main read throws, rescue is loaded read-only so it cannot overwrite an unconfirmed main.
    const rescueState = createState();
    rescueState.popcorn = 123;
    backing.writeRescue(serializeSave(rescueState));
    const fromRescue = session(flakyMain);
    expect(await fromRescue.saves.load(T0)).toMatchObject({
      status: 'read-failed',
      source: 'rescue',
      recovered: true,
      writeProtected: true,
    });
    expect(fromRescue.sim.state.popcorn).toBe(123);
    expect(fromRescue.saves.isWriteProtected).toBe(true);

    // If both main and backup fail and there is no rescue, report read-failed and block writes.
    backing.clearRescue();
    const deadReads: KeyValueStore = {
      ...dyingStore(backing),
      read: () => Promise.reject(new Error('corrupt db')),
    };
    const fresh = session(deadReads);
    expect(await fresh.saves.load(T0)).toMatchObject({
      status: 'read-failed',
      source: 'none',
      recovered: true,
      writeProtected: true,
    });
    expect(fresh.saves.isWriteProtected).toBe(true);
  });

  it('nextRunState does not alias legacy arrays with the active run', () => {
    const { sim } = session(memoryStore());
    sim.state.ended = true;
    sim.state.legacy.achievements.push('moon');
    sim.state.legacy.found.push('egg-clock');
    const next = sim.nextRunState()!;
    next.legacy.achievements.push('other');
    next.legacy.found.push('egg-cat');
    expect(sim.state.legacy.achievements).toEqual(['moon']);
    expect(sim.state.legacy.found).toEqual(['egg-clock']);
  });
});

describe('save overwrite protection and fault injection', () => {
  it('refuses a wipe before loading and after a read abort even when deletes would commit', async () => {
    const disk = diskStore(memoryStore());
    const text = serializeSave({ ...createState(), popcorn: 72 });
    await disk.write('main', text);
    await disk.write('backup', text);
    disk.writeRescue(text);
    const clear = vi.spyOn(disk, 'clearSaves');
    const rescue = vi.spyOn(disk, 'clearRescue');
    const { saves } = session({ ...disk, read: async () => { throw new Error('aborted'); } });
    expect(await saves.wipe()).toBe(false);
    await saves.load(T0);
    expect(await saves.wipe()).toBe(false);
    expect(clear).not.toHaveBeenCalled();
    expect(rescue).not.toHaveBeenCalled();
    expect([await disk.read('main'), await disk.read('backup'), disk.readRescue()]).toEqual([text, text, text]);
  });

  it.each(['backup', 'rescue'])('keeps temporary play through a failed retry even with a valid %s', async (slot) => {
    const disk = diskStore(memoryStore());
    const text = serializeSave({ ...createState(), savedAt: T0, popcorn: 17 });
    if (slot === 'rescue') disk.writeRescue(text);
    else await disk.write('backup', text);
    const { sim, saves } = await startedSession({
      ...disk,
      read: key => key === 'main' ? Promise.reject(new Error('aborted')) : disk.read(key),
    });
    sim.state.popcorn = 81;
    const before = serializeSave(sim.state);
    const load = vi.spyOn(sim, 'load');
    saves.authorizeOverwrite();
    expect(await saves.importText(text)).toBe('storage');
    expect(await saves.retryLoad(T0 + 90_000)).toMatchObject({ status: 'read-failed', writeProtected: true });
    expect(load).not.toHaveBeenCalled();
    expect(serializeSave(sim.state)).toBe(before);
    expect(disk.readRescue()).toBe(slot === 'rescue' ? text : null);
    expect(await disk.read('main')).toBeNull();
  });

  it('compares the entire protected session, invalidates cancelled choices and rechecks both sides', async () => {
    const store = diskStore(memoryStore());
    const state = { ...createState(), savedAt: T0, popcorn: 20 };
    await store.write('main', serializeSave(state));
    const { sim, saves } = await startedSession({ ...store, primaryUnavailable: true });
    sim.state.legacy.found.push('egg-clock');
    const initial = conflict(await saves.retryLoad(T0, store));
    const unconfirmed = conflict(await saves.retryLoad(T0, store, initial)); // No export.
    expect(initial.exportBackup()).toBeNull();
    expect(parseSave(unconfirmed.exportBackup()!)).toMatchObject({ ok: true, state: { legacy: { found: ['egg-clock'] } } });
    unconfirmed.cancel();
    const cancelled = conflict(await saves.retryLoad(T0, store, unconfirmed));
    expect(cancelled.exportBackup()).toBeTruthy();
    sim.state.stats.pokes++;
    const played = conflict(await saves.retryLoad(T0, store, cancelled));
    expect(played.exportBackup()).toBeTruthy();
    const other = serializeSave({ ...state, popcorn: 70 });
    store.writeRescue(other);
    const updated = conflict(await saves.retryLoad(T0, store, played));
    expect(updated).toMatchObject({ source: 'rescue', stored: { popcorn: 70 } });
    expect(sim.state.stats.pokes).toBe(1);
    expect(saves.isWriteProtected).toBe(true);
    expect(updated.exportBackup()).toBeTruthy();
    const failed = { ...store, readRescue: () => { throw Error('blocked'); } };
    const before = serializeSave(sim.state);
    expect(await saves.retryLoad(T0, failed, updated)).toMatchObject({ status: 'read-failed', writeProtected: true });
    expect(serializeSave(sim.state)).toBe(before);
    expect(store.readRescue()).toBe(other);
    const last = conflict(await saves.retryLoad(T0, store, updated));
    expect(last.exportBackup()).toBeTruthy();
    expect(await saves.retryLoad(T0, store, last)).toMatchObject({ status: 'loaded', source: 'rescue' });
    expect(sim.state.popcorn).toBe(70);
    expect(store.readRescue()).toBe(other);
  });

  it('applies the v4 backup conversion and offline earnings only once after the player restores', async () => {
    const disk = diskStore(memoryStore());
    const old = readFileSync(new URL('../fixtures/save-v4.txt', import.meta.url), 'utf8');
    const parsed = parseSave(old);
    if (!parsed.ok) throw Error('Invalid fixture');
    const now = parsed.state.savedAt + 120_000;
    await disk.write('main', 'damaged');
    await disk.write('backup', old);
    const { sim, saves } = await startedSession({ ...disk, primaryUnavailable: true }, now);
    sim.step(0.1);
    const pay = vi.spyOn(sim, 'applyOffline');
    const choice = conflict(await saves.retryLoad(now, disk));
    expect(choice.source).toBe('backup');
    expect(pay).not.toHaveBeenCalled();
    expect(parseSave(choice.exportBackup()!)).toMatchObject({ ok: true, state: { version: 5, stats: { playSeconds: 0.1 } } });
    const outcome = await saves.retryLoad(now, disk, choice);
    expect(outcome).toMatchObject({
      status: 'recovered', upgraded: true, converted: { rungs: 23, refunded: 141617146375 }, offline: { seconds: 120 },
    });
    expect(sim.state.owned).toEqual(parsed.state.owned);
    expect(await disk.read('main')).toBe('damaged');
    expect(await disk.read('backup')).toBe(old);
    await saves.retryLoad(now, disk, choice);
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it.each(['main', 'backup', 'rescue'] as const)('protects a newer %s even alongside an otherwise usable save', async (slot) => {
    const disk = diskStore(memoryStore());
    const future = serializeSave({ ...createState(), version: 6 });
    const ordinary = serializeSave(createState());
    await disk.write('main', slot === 'main' ? future : ordinary);
    await disk.write('backup', slot === 'backup' ? future : ordinary);
    if (slot === 'rescue') disk.writeRescue(future);
    const { sim, saves } = await startedSession(disk);
    sim.state.popcorn = 9;
    saves.authorizeOverwrite();
    expect(await saves.retryLoad(T0)).toMatchObject({ status: 'incompatible', writeProtected: true });
    expect(await saves.wipe()).toBe(false);
    expect(await saves.importText(ordinary)).toBe('storage');
    saves.saveForExit();
    await saves.save();
    expect(sim.state.popcorn).toBe(9);
    expect(slot === 'rescue' ? disk.readRescue() : await disk.read(slot)).toBe(future);
  });

  it('protects a future envelope even if its body format has changed', async () => {
    const disk = diskStore(memoryStore());
    await disk.write('main', JSON.stringify({ format: 'pop-popcorn-save', version: 6, body: {} }));
    await disk.write('backup', serializeSave(createState()));
    const { saves } = await startedSession(disk);
    expect(saves.status).toBe('incompatible');
    expect(await saves.wipe()).toBe(false);
  });

  it('does not re-create a game cleared by another tab after the restore preview', async () => {
    const disk = diskStore(memoryStore());
    await disk.write('main', serializeSave(createState()));
    const { sim, saves } = await startedSession({ ...disk, primaryUnavailable: true });
    sim.state.popcorn = 18;
    const choice = conflict(await saves.retryLoad(T0, disk));
    expect(choice.exportBackup()).toBeTruthy();
    await disk.clearSaves();
    expect(await saves.retryLoad(T0, disk, choice)).toMatchObject({ writeProtected: true });
    saves.saveForExit();
    await saves.save();
    expect(sim.state.popcorn).toBe(18);
    expect(await disk.read('main')).toBeNull();
    expect(disk.readRescue()).toBeNull();
  });

  it('blocks restoration when the temporary progress cannot be exported intact', async () => {
    const disk = diskStore(memoryStore());
    await disk.write('main', serializeSave(createState()));
    const { sim, saves } = await startedSession({ ...disk, primaryUnavailable: true });
    sim.state.owned[0] = 100_000;
    const choice = conflict(await saves.retryLoad(T0, disk));
    expect(choice.exportBackup()).toBeNull();
    expect(await saves.retryLoad(T0, disk, choice)).toMatchObject({ status: 'conflict', writeProtected: true });
    expect(sim.state.owned[0]).toBe(100_000);
  });

  it('never considers a failed backup read or a volatile fallback proof of emptiness', async () => {
    const disk = diskStore(memoryStore());
    const { sim, saves } = await startedSession({ ...disk, primaryUnavailable: true });
    sim.state.stats.clicks = 8;
    const failed = { ...disk, read: async (slot: string) => {
      if (slot === 'backup') throw new Error('denied');
      return null;
    } };
    expect(await saves.retryLoad(T0, failed)).toMatchObject({ status: 'read-failed', writeProtected: true });
    expect(await saves.retryLoad(T0, memoryStore())).toMatchObject({ status: 'read-failed', writeProtected: true });
    expect(await saves.retryLoad(T0, disk)).toMatchObject({ status: 'empty', writeProtected: false });
    expect(sim.state.stats.clicks).toBe(8);
    await saves.save(T0);
    expect(parseSave((await disk.read('main'))!)).toMatchObject({ ok: true, state: { stats: { clicks: 8 } } });
  });

  it('ignores stale retries after the tab gives up ownership, including in-flight reads', async () => {
    const disk = diskStore(memoryStore());
    await disk.write('main', serializeSave({ ...createState(), popcorn: 50 }));
    const { sim, saves } = await startedSession({ ...disk, primaryUnavailable: true });
    const retry = saves.retryLoad(T0, disk);
    saves.disable();
    expect(await retry).toMatchObject({ writeProtected: true });
    expect(sim.state.popcorn).toBe(0);
    expect(await saves.wipe()).toBe(false);
    expect(saves.isWriteProtected).toBe(true);
  });

  it('blocks all write paths before load() reliably confirms existing save state', async () => {
    const backing = memoryStore();
    const original = createState();
    original.popcorn = 8888;
    original.owned[0] = 9;
    original.savedAt = T0;
    const originalMain = serializeSave(original);
    await backing.write('main', originalMain);
    await backing.write('backup', originalMain);

    const { sim, saves } = session(diskStore(backing));
    expect(saves.status).toBe('unloaded');
    expect(saves.isWriteProtected).toBe(true);
    sim.state.popcorn = 1;
    sim.state.ended = true;

    saves.tick(60);
    await saves.save(T0 + 1000);
    saves.saveForExit(T0 + 2000);
    expect(await saves.restartRun()).toBe(false);

    expect(await backing.read('main')).toBe(originalMain);
    expect(await backing.read('backup')).toBe(originalMain);
    expect(backing.readRescue()).toBeNull();
  });

  it('preserves original main and backup saves through transient read failure, subsequent write recovery, and retry', async () => {
    const backing = memoryStore();
    const mainState = createState();
    mainState.popcorn = 5000;
    mainState.totalEarned = 5000;
    mainState.owned[0] = 12;
    mainState.savedAt = T0;
    const backupState = createState();
    backupState.popcorn = 3000;
    backupState.totalEarned = 3000;
    backupState.owned[0] = 8;
    backupState.savedAt = T0 - 60_000;
    const originalMain = serializeSave(mainState);
    const originalBackup = serializeSave(backupState);
    await backing.write('main', originalMain);
    await backing.write('backup', originalBackup);

    let failReads = true;
    let writeCalls = 0;
    const flakyStore: KeyValueStore = {
      read: (slot) => (failReads ? Promise.reject(new Error('transient idb failure')) : backing.read(slot)),
      write: (slot, text) => {
        writeCalls += 1;
        return backing.write(slot, text);
      },
      clearSaves: () => backing.clearSaves(),
      writeRescue: (text) => backing.writeRescue(text),
      readRescue: () => backing.readRescue(),
      clearRescue: () => backing.clearRescue(),
    };

    const { sim, saves } = session(flakyStore);
    const firstLoad = await saves.load(T0 + 10_000);
    expect(firstLoad).toMatchObject({
      status: 'read-failed',
      source: 'none',
      recovered: true,
      writeProtected: true,
    });
    expect(saves.isWriteProtected).toBe(true);

    // Storage recovers, and gameplay/timer/event/exit saves are triggered without user overwrite authorization.
    failReads = false;
    sim.state.popcorn = 5;
    sim.state.ended = true;
    saves.tick(35);
    await saves.save(T0 + 20_000);
    saves.saveForExit(T0 + 30_000);
    expect(await saves.restartRun()).toBe(false);

    // Zero writes occurred; main, backup, and rescue remain completely untouched.
    expect(writeCalls).toBe(0);
    expect(await backing.read('main')).toBe(originalMain);
    expect(await backing.read('backup')).toBe(originalBackup);
    expect(backing.readRescue()).toBeNull();

    // Reading the candidate cannot discard the protected session, even when the disk total is higher.
    const current = serializeSave(sim.state);
    const choice = conflict(await saves.retryLoad(T0 + 40_000));
    expect(serializeSave(sim.state)).toBe(current);
    expect(saves.isWriteProtected).toBe(true);
    expect(writeCalls).toBe(0);
    expect(parseSave(choice.exportBackup()!)).toMatchObject({ ok: true, state: { popcorn: 5, ended: true } });
    expect(serializeSave(sim.state)).toBe(current);
    const retried = await saves.retryLoad(T0 + 40_000, undefined, choice);
    expect(retried).toMatchObject({
      status: 'loaded',
      source: 'main',
      recovered: false,
      writeProtected: false,
    });
    expect(sim.state.owned[0]).toBe(12);
    expect(sim.state.popcorn).toBeGreaterThanOrEqual(5000);
    expect(saves.isWriteProtected).toBe(false);

    // Subsequent normal saves work again.
    sim.state.owned[0] = 13;
    await saves.save(T0 + 50_000);
    expect(writeCalls).toBeGreaterThan(0);
    const reopened = session(backing);
    await reopened.saves.load(T0 + 50_000);
    expect(reopened.sim.state.owned[0]).toBe(13);
  });

  it('never lets a stale rescue or older backup overwrite an unconfirmed newer main save', async () => {
    const backing = memoryStore();
    const newerMain = createState();
    newerMain.popcorn = 9000;
    newerMain.owned[0] = 15;
    newerMain.savedAt = T0 + 10_000;
    const staleRescue = createState();
    staleRescue.popcorn = 100;
    staleRescue.owned[0] = 1;
    staleRescue.savedAt = T0;
    const originalMain = serializeSave(newerMain);
    await backing.write('main', originalMain);
    backing.writeRescue(serializeSave(staleRescue));

    let failMainRead = true;
    const flakyMain: KeyValueStore = {
      ...diskStore(backing),
      read: (slot) => (slot === 'main' && failMainRead ? Promise.reject(new Error('idb abort')) : backing.read(slot)),
    };

    const { sim, saves } = session(flakyMain);
    const outcome = await saves.load(T0 + 15_000);
    expect(outcome).toMatchObject({ status: 'read-failed', source: 'rescue', writeProtected: true });
    expect(sim.state.owned[0]).toBe(1);

    failMainRead = false;
    saves.tick(40);
    await saves.save(T0 + 20_000);
    saves.saveForExit(T0 + 25_000);
    expect(await backing.read('main')).toBe(originalMain);

    const recovered = await saves.retryLoad(T0 + 30_000);
    expect(recovered).toMatchObject({ status: 'loaded', source: 'main', writeProtected: false });
    expect(sim.state.owned[0]).toBe(15);
  });

  it('automatically recovers from brief transient read errors via built-in retries', async () => {
    const backing = memoryStore();
    const saved = createState();
    saved.popcorn = 4321;
    saved.owned[0] = 6;
    saved.savedAt = T0;
    await backing.write('main', serializeSave(saved));

    let attempts = 0;
    const flakyOnce: KeyValueStore = {
      ...diskStore(backing),
      read: (slot) => {
        if (slot === 'main') {
          attempts += 1;
          if (attempts < 3) return Promise.reject(new Error('temporary busy'));
        }
        return backing.read(slot);
      },
    };

    const { sim, saves } = session(flakyOnce);
    const outcome = await saves.load(T0);
    expect(attempts).toBe(3);
    expect(outcome).toMatchObject({ status: 'loaded', source: 'main', writeProtected: false });
    expect(sim.state.owned[0]).toBe(6);
  });

  it('distinguishes confirmed empty, corrupted, and explicit user overwrite authorization', async () => {
    // 1. Confirmed empty -> writable immediately.
    const emptyBacking = memoryStore();
    const emptySession = session(diskStore(emptyBacking));
    expect(await emptySession.saves.load(T0)).toMatchObject({
      status: 'empty',
      source: 'new',
      recovered: false,
      writeProtected: false,
    });
    emptySession.sim.state.popcorn = 25;
    await emptySession.saves.save(T0);
    expect(await emptyBacking.read('main')).not.toBeNull();

    // 2. Corrupted main + corrupted backup -> write-protected until explicit user authorization.
    const brokenBacking = memoryStore();
    await brokenBacking.write('main', '{"broken');
    await brokenBacking.write('backup', '{"also-broken');
    const brokenSession = session(diskStore(brokenBacking));
    expect(await brokenSession.saves.load(T0)).toMatchObject({
      status: 'corrupted',
      source: 'none',
      recovered: true,
      writeProtected: true,
    });
    brokenSession.sim.state.popcorn = 10;
    await brokenSession.saves.save(T0);
    brokenSession.saves.saveForExit(T0 + 1);
    expect(await brokenBacking.read('main')).toBe('{"broken');
    expect(await brokenBacking.read('backup')).toBe('{"also-broken');
    expect(brokenBacking.readRescue()).toBeNull();

    // After explicit authorization, saving is unlocked.
    brokenSession.saves.authorizeOverwrite();
    expect(brokenSession.saves.isWriteProtected).toBe(false);
    await brokenSession.saves.save(T0 + 2);
    expect(parseSave((await brokenBacking.read('main'))!)).toMatchObject({ ok: true });
  });

  it('recovers when retryLoad switches from an unavailable primary store to a reopened persistent store', async () => {
    const backing = memoryStore();
    const saved = createState();
    saved.owned[0] = 11;
    saved.savedAt = T0;
    await backing.write('main', serializeSave(saved));

    const unavailable: KeyValueStore = { ...memoryStore(), primaryUnavailable: true };
    const { sim, saves } = session(unavailable);
    expect(await saves.load(T0)).toMatchObject({ status: 'read-failed', writeProtected: true });

    const recovered = await saves.retryLoad(T0, diskStore(backing));
    expect(recovered).toMatchObject({ status: 'loaded', source: 'main', writeProtected: false });
    expect(sim.state.owned[0]).toBe(11);
  });

  it('prefers a newer valid backup over a stale rescue when main is corrupted or absent', async () => {
    const backing = memoryStore();
    const newerBackup = createState();
    newerBackup.popcorn = 8888;
    newerBackup.owned[0] = 20;
    newerBackup.savedAt = T0 + 60_000;
    const staleRescue = createState();
    staleRescue.popcorn = 123;
    staleRescue.owned[0] = 2;
    staleRescue.savedAt = T0;

    // 1. Corrupted main + newer backup + stale rescue -> recover backup, never roll back to rescue.
    await backing.write('main', '{"corrupt');
    await backing.write('backup', serializeSave(newerBackup));
    backing.writeRescue(serializeSave(staleRescue));
    const corruptedCase = session(diskStore(backing));
    expect(await corruptedCase.saves.load(T0 + 60_000)).toMatchObject({
      status: 'recovered',
      source: 'backup',
      recovered: true,
      writeProtected: false,
    });
    expect(corruptedCase.sim.state.owned[0]).toBe(20);

    // 2. Missing main + newer rescue + older backup -> still prefer the newer rescue.
    const rescueWinsBacking = memoryStore();
    const olderBackup = { ...createState(), owned: [5, ...createState().owned.slice(1)], savedAt: T0 };
    const newerRescue = { ...createState(), owned: [25, ...createState().owned.slice(1)], savedAt: T0 + 60_000 };
    await rescueWinsBacking.write('backup', serializeSave(olderBackup));
    rescueWinsBacking.writeRescue(serializeSave(newerRescue));
    const rescueCase = session(diskStore(rescueWinsBacking));
    expect(await rescueCase.saves.load(T0 + 60_000)).toMatchObject({
      status: 'loaded',
      source: 'rescue',
      recovered: false,
      writeProtected: false,
    });
    expect(rescueCase.sim.state.owned[0]).toBe(25);
  });

  it('aborts replaceForReload cleanly if the session is disabled while a prior write is in flight', async () => {
    const backing = memoryStore();
    let releaseFirstWrite!: () => void;
    let markFirstWriteStarted!: () => void;
    const firstWriteStarted = new Promise<void>((resolve) => {
      markFirstWriteStarted = resolve;
    });
    let mainWrites = 0;
    const slowStore: KeyValueStore = {
      ...diskStore(backing),
      write: (slot, text) => {
        if (slot === 'main') {
          mainWrites += 1;
          if (mainWrites === 1) {
            markFirstWriteStarted();
            return new Promise<void>((resolve) => {
              releaseFirstWrite = () => {
                void backing.write(slot, text).then(resolve);
              };
            });
          }
        }
        return backing.write(slot, text);
      },
    };
    const { sim, saves } = await startedSession(slowStore);
    sim.state.popcorn = 77;
    const firstSave = saves.save(T0);
    await firstWriteStarted;
    const replacement = serializeSave({ ...createState(), popcorn: 999, savedAt: T0 + 5000 });
    const importPromise = saves.importText(replacement);
    // Outgoing page disables the session before the queued autosave finishes.
    saves.disable();
    releaseFirstWrite();
    await firstSave;
    expect(await importPromise).toBe('storage');
    expect(mainWrites).toBe(1);
    expect(parseSave((await backing.read('main'))!)).toMatchObject({ ok: true, state: { popcorn: 77 } });
  });

  it('recovers and upgrades the legacy v4 fixture cleanly even when main is corrupted and rescue is stale', async () => {
    const v4Text = readFileSync('tests/fixtures/save-v4.txt', 'utf8');
    const backing = memoryStore();
    await backing.write('main', 'truncated');
    await backing.write('backup', v4Text);
    const olderRescue = { ...createState(), popcorn: 10, savedAt: 1 };
    backing.writeRescue(serializeSave(olderRescue));
    const { sim, saves } = session(diskStore(backing));
    const outcome = await saves.load(1_795_613_205_958);
    expect(outcome).toMatchObject({
      status: 'recovered',
      source: 'backup',
      recovered: true,
      upgraded: true,
      migrated: false,
      writeProtected: false,
    });
    expect(outcome.converted).not.toBeNull();
    expect(sim.state.stage).toBe(3);
    expect(sim.state.owned[0]).toBe(121);
  });
});
