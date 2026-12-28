import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRODUCERS, PRODUCERS_IN_ORDER } from '../src/content/producers.ts';
import { STAGES } from '../src/content/stages.ts';
import { argValue, startHarness } from './lib/harness.ts';
import { advance, qa } from './shot-presets.ts';

/**
 * node tools/arrivals.ts [--size=1440x900,390x844] [--out=artifacts/arrivals] [--ids=5,12] [--shop]
 *
 * Buy each machine in catalog order, with the earlier lots occupied. Sample the actual
 * FP16 scene target before bloom or tone mapping can hide a NaN. No readbacks in play.
 */
const out = argValue('out') ?? 'artifacts/arrivals';
const sizes = (argValue('size') ?? '1440x900,390x844').split(',');
const ids = argValue('ids')?.split(',').map(Number);
const shop = process.argv.includes('--shop');
const checkpoints = [0.77, 1.25, 2.08];
const shots = [];
const failures: string[] = [];
mkdirSync(out, { recursive: true });
const harness = await startHarness();
try {
  for (const size of sizes) {
    const [width, height] = size.split('x').map(Number);
    const page = await harness.open('capture=1&quality=ultra', { width, height });
    for (const machine of PRODUCERS_IN_ORDER) {
      if (ids && !ids.includes(machine.id)) continue;
      const previous = PRODUCERS.map((item) => item.order < machine.order ? 6 : 0);
      const stage = machine.unlockStage;
      const total = Math.max(460, stage ? STAGES[stage - 1]!.threshold : 0, machine.baseCost * 2);
      await qa(page, (api, data: { stage: number; total: number; previous: number[] }) => {
        const { stage, total, previous } = data;
        api.set({ stage, popcorn: total, totalEarned: total, owned: previous, flavors: stage * 2 });
        api.advance(0.1);
        api.game.world.current!.syncUnits(previous, false);
        api.advance(0.12);
      }, { stage, previous, total });
      if (shop) {
        const drawer = page.locator('[data-action="drawer"]');
        if (await drawer.isVisible() && await drawer.getAttribute('aria-expanded') === 'false') await drawer.click();
        const ticket = page.locator(`[data-unit="${machine.id}"]`);
        await ticket.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await ticket.click({ timeout: 6000 });
      }
      await qa(page, (api, data: { id: number; shop: boolean }) => {
        if (!data.shop) api.buy(data.id);
        if (api.game.sim.state.owned[data.id] !== 1) throw Error('First purchase failed');
      }, { id: machine.id, shop });
      let elapsed = 0;
      for (const t of checkpoints) {
        const result = await qa(page, (api, data: { id: number; dt: number }) => {
          api.advance(data.dt);
          const { post, renderer, camera } = api.game.stage;
          const target = post.sceneTarget;
          const { width, height } = target;
          const samples = new Uint16Array(width * height * 4);
          renderer.readRenderTargetPixels(target, 0, 0, width, height, samples);
          let invalid = 0;
          let nonzero = false;
          // An exponent of 31 means infinity or NaN, independently of the sign.
          for (let i = 0; i < samples.length; ++i) {
            if ((samples[i]! & 0x7c00) === 0x7c00) invalid++;
            if (samples[i]) nonzero = true;
          }
          const copy = api.game.world.current!.machineFocus(data.id);
          const point = copy?.center.project(camera);
          return { invalid, nonzero, point: point?.toArray(), width, height };
        }, { id: machine.id, dt: t - elapsed });
        elapsed = t;
        const file = `${size}-${machine.id}-${Math.round(t * 100)}`;
        const [x, y, z] = result.point ?? [NaN, NaN, NaN];
        if (machine.id && t === checkpoints.at(-1) && !(Math.abs(x) < 0.55 && Math.abs(y) < 0.46 && Math.abs(z) < 1)) {
          failures.push(`${file} off center ${result.point}`);
        }
        if (!result.nonzero || result.invalid) failures.push(`${file} invalid ${result.invalid}, nonzero ${result.nonzero}`);
        shots.push({ file, t, id: machine.id, stage, ...result });
        await page.screenshot({ path: join(out, file + '.png'), animations: 'disabled' });
      }
      console.log(size, machine.name, 'checked', checkpoints.length, 'samples');
      await advance(page, 1);
    }
    await page.close();
  }
} finally {
  writeFileSync(join(out, 'report.json'), JSON.stringify({ shots, failures }, null, 1));
  await harness.close();
}
if (!shots.length) throw Error('No scenes matched');
if (failures.length) throw Error(failures.join('\n'));
console.log(shots.length, 'clean frames');
