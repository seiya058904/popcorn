import type { Page } from '@playwright/test';
import { DECOR } from '../../src/content/decor.ts';
import { PRODUCERS } from '../../src/content/producers.ts';
import { STAGES } from '../../src/content/stages.ts';
import { EventBus } from '../../src/events/bus.ts';
import { createState, Simulation } from '../../src/sim/simulation.ts';
import { serializeSave } from '../../src/sim/save.ts';
import { totalAt } from '../shot-presets.ts';

/** Same stock saves for visual comparisons and a cold return to a busy set. */
function savedGame(stage: number, breakout: boolean): string {
  const state = createState();
  state.stage = stage;
  state.stats.clicks = 100;
  state.totalEarned = state.popcorn = totalAt(stage, [0.65, 0.58, 0.62, 0.56, 0.53][stage]!);
  state.legacy.lifetimeEarned = state.totalEarned;
  state.flavors = state.legacy.flavorAlbum = [0, 2, 3, 4, 8][stage]!;
  state.owned = PRODUCERS.map(({ unlockStage, order }) =>
    unlockStage > stage ? 0 : Math.min(55, (stage - unlockStage) * 14 + [5, 3, 2][order % 3]!));
  state.upgrades = DECOR.filter((item) => item.stage <= stage).map((item) => item.id);
  const sim = new Simulation(new EventBus(), state);
  state.stats.purchases = state.owned.reduce((sum, count) => sum + count, 0) + state.flavors + state.upgrades.length;
  if (breakout) {
    // A real returning player only a couple of simulation steps from the lip.
    // Preserve machine density, decoration and flavor, and earn the rest in play.
    const threshold = STAGES[stage]!.threshold;
    const left = Math.max(1, Math.ceil(sim.perSecond * 0.25));
    state.legacy.lifetimeEarned = state.totalEarned = threshold - left;
  }
  sim.checkAchievements();
  return serializeSave(state);
}

/** Only call on a fresh, isolated Playwright context before the first visit. */
export async function seedGame(page: Page, url: string, stage: number, quality: string, breakout = false): Promise<void> {
  if (!Number.isInteger(stage) || stage < 0 || stage > 4) throw new Error('Select a stage from 0 to 4');
  // Populate the same database as a returning player before loading the game.
  const seed = new URL('seed', url).href;
  await page.route(seed, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Save setup</title>' }), { times: 1 });
  await page.goto(seed);
  await page.evaluate(({ save, settings }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('pop-popcorn', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('saves');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('saves', 'readwrite');
      tx.objectStore('saves').put(save, 'main');
      tx.objectStore('saves').put(settings, 'settings');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }), { save: savedGame(stage, breakout), settings: JSON.stringify({ quality }) });
}
