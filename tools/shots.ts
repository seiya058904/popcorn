import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { argValue, hasFlag, startHarness } from './lib/harness.ts';
import { shotPresets, type ShotPreset } from './shot-presets.ts';

/**
 * Usage: npm run shots -- [--only=a,b] [--out=dir] [--verify] [--canvas-only] [--isolated]
 * --verify renders every preset twice in fresh pages and fails on any byte difference.
 * --isolated runs the repeat in a second browser process, so both start from cold shader caches.
 * --canvas-only captures the WebGL buffer directly, isolating it from HTML and CSS timing.
 */
const outDir = argValue('out') ?? 'artifacts/shots';
const only = argValue('only')?.split(',');
const verify = hasFlag('verify');
const canvasOnly = hasFlag('canvas-only');
const presets = only ? shotPresets.filter((preset) => only.includes(preset.name)) : shotPresets;

async function capture(page: Page, preset: ShotPreset): Promise<Buffer> {
  await preset.run(page);
  if (canvasOnly) {
    const data = await page.locator('#stage').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL('image/png'));
    return Buffer.from(data.split(',')[1]!, 'base64');
  }
  // CSS animations run on the wall clock, so a byte-exact comparison has to stop them.
  return page.screenshot({ type: 'png', animations: verify ? 'disabled' : 'allow' });
}

const sha = (data: Buffer): string => createHash('sha256').update(data).digest('hex').slice(0, 16);

mkdirSync(outDir, { recursive: true });
const harness = await startHarness();
let repeat = harness;
let failures = 0;
try {
  if (verify && hasFlag('isolated')) repeat = await startHarness();
  for (const preset of presets) {
    const size = preset.size ?? { width: 1280, height: 720 };
    const query = `capture=1${preset.query ? `&${preset.query}` : ''}`;
    const page = await harness.open(query, size);
    const first = await capture(page, preset);
    await page.close();
    writeFileSync(join(outDir, `${preset.name}.png`), first);
    let status = sha(first);
    if (verify) {
      const again = await repeat.open(query, size);
      const second = await capture(again, preset);
      await again.close();
      const same = first.equals(second);
      status += same ? '  identical' : `  DIFFERENT (${sha(second)})`;
      if (!same) {
        writeFileSync(join(outDir, `${preset.name}-repeat.png`), second);
        failures += 1;
      }
    }
    console.log(`${preset.name.padEnd(28)} ${status}`);
  }
} finally {
  if (repeat !== harness) await repeat.close();
  await harness.close();
}
if (failures > 0) {
  console.error(`${failures} shot(s) were not reproducible`);
  process.exit(1);
}
