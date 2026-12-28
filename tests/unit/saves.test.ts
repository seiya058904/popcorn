import { describe, expect, it } from 'vitest';
import { STAGES } from '../../src/content/stages.ts';
import { EventBus } from '../../src/events/bus.ts';
import type { GameEvents } from '../../src/events/game-events.ts';
import { SaveManager } from '../../src/platform/saves.ts';
import { memoryStore, type KeyValueStore } from '../../src/platform/storage.ts';
import { checksum, parseSave, serializeSave } from '../../src/sim/save.ts';
import { createState } from '../../src/sim/state.ts';
import { Simulation } from '../../src/sim/simulation.ts';

const T0 = 1_800_000_000_000;

function session(store: KeyValueStore): { sim: Simulation; saves: SaveManager } {
  const sim = new Simulation(new EventBus<GameEvents>());
  return { sim, saves: new SaveManager(sim, store) };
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

describe('saving as the page goes away', () => {
  it('keeps progress even if the regular write never finishes', async () => {
    const store = memoryStore();
    const first = session(store);
    first.sim.state.popcorn = 10;
    await first.saves.save(T0);
    const leaving = session(dyingStore(store));
    leaving.sim.state.popcorn = 99;
    leaving.saves.saveForExit(T0 + 1000);
    const next = session(store);
    await next.saves.load(T0 + 1000);
    expect(next.sim.state.popcorn).toBe(99);
  });

  it('drops the copy once the regular save has landed', async () => {
    const store = memoryStore();
    const { sim, saves } = session(store);
    sim.state.popcorn = 5;
    saves.saveForExit(T0);
    expect(store.readRescue()).not.toBeNull();
    await saves.save(T0);
    expect(store.readRescue()).toBeNull();
  });

  it('ignores a copy older than the main save', async () => {
    const store = memoryStore();
    const old = session(store);
    old.sim.state.popcorn = 1;
    old.saves.saveForExit(T0);
    const stale = store.readRescue()!;
    const current = session(store);
    current.sim.state.popcorn = 50;
    await current.saves.save(T0 + 5000);
    store.writeRescue(stale);
    const next = session(store);
    await next.saves.load(T0 + 5000);
    expect(next.sim.state.popcorn).toBe(50);
  });

  it('retires the previous exit copy when a recovered run is saved after a clock rollback', async () => {
    const store = memoryStore();
    const old = session(dyingStore(store));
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
    const first = session(store);
    const latest = session(dyingStore(store));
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
    expect(await saves.load()).toMatchObject({ source: 'backup', recovered: true });
    sim.step(1 / 60);
    expect(sim.state.ended).toBe(true);
    expect(sim.state.legacy.achievements).toContain('moon');
    expect(sim.nextRunState()?.legacy.runs).toBe(1);
  });

  it('can still finish an imported run with an impossible final stage', async () => {
    const { sim, saves } = session(diskStore(memoryStore()));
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
    const { sim, saves } = session(diskStore(store));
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
    expect(await carried.saves.load(T0)).toMatchObject({ source: 'main', migrated: false, upgraded: true, converted: { rungs: 0, refunded: 0 } });
    expect(carried.sim.state.owned[0]).toBe(5);

    const reset = memoryStore();
    await reset.write('main', wrap({ ...v3, version: 2 }));
    expect(await session(reset).saves.load(T0)).toMatchObject({ migrated: true, upgraded: false, converted: null });

    const current = memoryStore();
    await session(current).saves.save(T0);
    expect(await session(current).saves.load(T0)).toMatchObject({ migrated: false, upgraded: false, converted: null });
  });

  it('after a stall, pays only for the time the game was not running, not again for what it already played', async () => {
    const { sim, saves } = session(memoryStore());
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
    const { sim, saves } = session(disk);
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
    const { sim, saves } = session(diskStore(store));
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
    const { sim, saves } = session(diskStore(store));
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
    const { sim, saves } = session(memoryStore());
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
    const { sim, saves } = session(diskStore(store));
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
    const { saves } = session(diskStore(store));
    saves.saveForExit(T0);
    expect(await saves.wipe()).toBe(true);
    expect(await store.read('main')).toBeNull();
    expect(await store.read('backup')).toBeNull();
    expect(await store.read('settings')).toBe('keep');
    expect(store.readRescue()).toBeNull();
    saves.saveForExit(T0 + 1);
    expect(store.readRescue()).toBeNull();
  });

  it('recovers gracefully when storage reads fail on boot', async () => {
    const backing = memoryStore();
    const saved = createState();
    saved.popcorn = 77;
    await backing.write('backup', serializeSave(saved));
    const flakyMain: KeyValueStore = {
      ...dyingStore(backing),
      read: (slot) => slot === 'main' ? Promise.reject(new Error('idb abort')) : backing.read(slot),
    };
    const fromBackup = session(flakyMain);
    expect(await fromBackup.saves.load(T0)).toMatchObject({ source: 'backup', recovered: true });
    expect(fromBackup.sim.state.popcorn).toBe(77);

    // If rescue exists while main read throws, rescue still wins.
    const rescueState = createState();
    rescueState.popcorn = 123;
    backing.writeRescue(serializeSave(rescueState));
    const fromRescue = session(flakyMain);
    expect(await fromRescue.saves.load(T0)).toMatchObject({ source: 'main', recovered: false });
    expect(fromRescue.sim.state.popcorn).toBe(123);

    // If both main and backup fail and there is no rescue, start fresh with recovered notice.
    backing.clearRescue();
    const deadReads: KeyValueStore = {
      ...dyingStore(backing),
      read: () => Promise.reject(new Error('corrupt db')),
    };
    const fresh = session(deadReads);
    expect(await fresh.saves.load(T0)).toMatchObject({ source: 'new', recovered: true });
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
