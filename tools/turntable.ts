import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { argValue, hasFlag, startHarness } from './lib/harness.ts';
import { qa, totalAt } from './shot-presets.ts';

/**
 * Close-up review of every machine: one copy, four views across its front or back, on a sheet per machine.
 * Usage: node tools/turntable.ts [--only=pan,cart] [--owned=26] [--size=800x600] [--rear] [--out=dir]
 * --owned sets how many are bought, which decides the milestone trim on show.
 * --cycle holds the lens still for a poke, release, delivery and recovery.
 */
const MACHINES = [
  ['pan', 0, 0],
  ['microwave', 1, 0],
  ['cart', 2, 1],
  ['cannon', 3, 1],
  ['cinema', 4, 2],
  ['truck', 5, 2],
  ['factory', 6, 3],
  ['airship', 7, 3],
  ['volcano', 8, 4],
  ['orbital', 9, 4],
  ['toaster', 10, 0],
  ['mixer', 11, 1],
  ['organ', 12, 2],
  ['train', 13, 3],
  ['typhoon', 14, 4],
] as const;

const heading = hasFlag('rear') ? Math.PI : 0;
const cycle = hasFlag('cycle');
const only = argValue('only')?.split(',');
const owned = Number(argValue('owned') ?? 26);
const [width, height] = (argValue('size') ?? '800x600').split('x').map(Number);
const outDir = argValue('out') ?? join('artifacts', 'turntable');
mkdirSync(outDir, { recursive: true });

const harness = await startHarness();
try {
  for (const [kind, unit, stage] of MACHINES) {
    if (only && !only.includes(kind)) continue;
    const page = await harness.open('capture=1', { width: width!, height: height! });
    await page.addStyleTag({ content: 'body > *:not(canvas), #ui { visibility: hidden !important; } canvas { visibility: visible !important; }' });
    await qa(
      page,
      (api, value: { stage: number; unit: number; owned: number; total: number }) => {
        // A hundred machines can break out before the inspection starts.
        const sim = api.game.sim as unknown as { checkStage(): void };
        sim.checkStage = () => { api.game.sim.state.totalEarned = value.total; };
        api.set({ stage: value.stage, totalEarned: value.total, popcorn: 1e30 });
        api.advance(0.2);
        api.buy(value.unit, value.owned);
        api.set({ popcorn: 0 });
        api.advance(3.6);
        if (api.game.world.current?.spec.id !== value.stage) throw new Error('Wrong machine scene');
      },
      { stage, unit, owned, total: totalAt(stage, 0.02) },
    );
    const files: string[] = [];
    // Sweep both flanks with the same camera height and distance.
    for (let side = 0; side < 4; side += 1) {
      await qa(
        page,
        (api, value: { kind: string; angle: number; poke: number; advance: number }) => {
          api.viewMachine(value.kind, value.angle);
          if (value.poke >= 0) api.game.world.current!.pokeMachine(value.poke, 0);
          api.advance(value.advance);
        },
        {
          kind,
          angle: heading + (cycle ? 0.36 : [-1.05, -0.35, 0.35, 1.05][side]!),
          poke: cycle && side === 0 ? unit : -1,
          advance: cycle ? [0.05, 0.183, 0.168, 0.254][side]! : 1 / 60,
        },
      );
      const file = join(outDir, `${kind}-${side}.png`);
      await page.screenshot({ path: file, animations: 'disabled' });
      files.push(file);
    }
    const sheet = join(outDir, `${kind}.png`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...files.flatMap((file) => ['-i', file]), '-filter_complex', 'xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0', '-frames:v', '1', '-update', '1', sheet]);
    console.log(sheet);
    await page.close();
  }
} finally {
  await harness.close();
}
