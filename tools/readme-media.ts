import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { argValue, startHarness } from './lib/harness.ts';
import { qa, totalAt } from './shot-presets.ts';

/**
 * npm run build && node tools/gallery.ts --out=docs/media && node tools/readme-media.ts
 * Gallery takes the production title and scenes. For these three fleeting moments only,
 * the QA clock lets us stop precisely on the pose, using the game's own event handlers.
 */
const OUT = argValue('out') ?? 'docs/media';
const SIZE = { width: 1600, height: 900 };
const QUALITY = 90;
mkdirSync(OUT, { recursive: true });

/** Every machine of the scenes so far, a few of each, and every flavor up to `flavors`. */
const MACHINES = [
  [0, 1, 10],
  [2, 3, 11],
  [4, 5, 12],
  [6, 7, 13],
  [8, 9, 14],
];

async function scene(page: Page, stage: number, progress: number, flavors: number): Promise<void> {
  await qa(
    page,
    (api, value: { stage: number; total: number; units: number[]; flavors: number }) => {
      api.set({ stage: value.stage, totalEarned: value.total, popcorn: 1e30, flavors: value.flavors });
      for (const unit of value.units) api.buy(unit, value.stage === 0 ? 2 : 6);
      api.set({ popcorn: value.total });
      // Anyone this far in has clicked, so the first-click hint is long gone.
      api.game.sim.state.stats.clicks = Math.max(1, api.game.sim.state.stats.clicks);
      api.advance(2.8);
    },
    { stage, total: totalAt(stage, progress), units: MACHINES.slice(0, stage + 1).flat(), flavors },
  );
  // Let the purchase notifications leave on their own wall clock.
  await page.waitForTimeout(4800);
}

const save = async (page: Page, name: string): Promise<void> => {
  // The counter's digits roll on the wall clock; let them land.
  await page.waitForTimeout(700);
  writeFileSync(`${OUT}/${name}.jpg`, await page.screenshot({ type: 'jpeg', quality: QUALITY }));
  console.log(name);
};

const harness = await startHarness();
try {
  // Halfway through the climb out of the cinema, motion blur and all.
  const breakout = await harness.open('capture=1', SIZE);
  await scene(breakout, 2, 0.92, 3);
  await qa(breakout, (api) => {
    api.earn(1e12);
    api.advance(2.47);
  }, null);
  await save(breakout, 'breakout');
  await breakout.close();

  // The fridge door flies open and the fridge turns out to be full of popcorn too.
  const egg = await harness.open('capture=1', SIZE);
  await scene(egg, 1, 0.35, 0);
  const point = await qa(egg, (api) => api.eggPoint('egg-fridge'), null);
  if (!point) throw new Error('Fridge unavailable');
  await qa(egg, (api, p: { x: number; y: number }) => {
    api.click(p.x, p.y);
    // The bubble uses real time. Hold it in sync with the paused 3D clock.
    const bubble = document.querySelector('.egg-bubble')!.getAnimations()[0]!;
    bubble.pause();
    bubble.currentTime = 750;
    api.advance(0.75);
    if (!api.game.sim.state.legacy.found.includes('egg-fridge')) throw new Error('Fridge did not open');
  }, point);
  await save(egg, 'eggs');
  await egg.close();

  // A golden kernel, made to happen on the next click.
  const golden = await harness.open('capture=1', SIZE);
  await scene(golden, 0, 0.6, 0);
  await qa(golden, (api) => {
    Object.assign(api.game.sim.derived, { goldenChance: 1 });
    api.click(700, 500);
    api.advance(0.48);
    if (!api.game.sim.state.stats.goldenPops) throw new Error('Missing golden pop');
  }, null);
  await save(golden, 'golden');
  await golden.close();
} finally {
  await harness.close();
}
