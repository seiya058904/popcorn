import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { seedGame } from './lib/sample-save.ts';
import { GPU_ARGS } from './lib/gpu-args.ts';
import { argValue } from './lib/harness.ts';

// npm run build && node tools/gallery.ts --out=artifacts/gallery --size=1920x1080 --dpr=1
// Real production entry point, fresh profiles, same save and camera per scene. Animation time is live.
const out = argValue('out') ?? 'artifacts/gallery';
const [width, height] = (argValue('size') ?? '1920x1080').split('x').map(Number);
const dpr = Number(argValue('dpr') ?? 1);
const names = ['stove', 'kitchen', 'cinema', 'town', 'earth'];
const only = argValue('only')?.split(',');
const quality = argValue('quality') ?? 'ultra';
const server = await preview({ build: { outDir: argValue('dist') ?? 'dist' }, preview: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
const url = server.resolvedUrls!.local[0]!;
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  for (const [stage, name] of names.entries()) {
    if (only && !only.includes(name) && !(stage === 0 && only.includes('cover'))) continue;
    const context = await browser.newContext({
      viewport: { width: width!, height: height! }, deviceScaleFactor: dpr,
    });
    const page = await context.newPage();
    await seedGame(page, url, stage, quality);
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (event) => { if (event.type() === 'error') problems.push(event.text()); });
    if (stage === 0 && (!only || only.includes('cover'))) {
      const fresh = await browser.newPage({ viewport: { width: width!, height: height! }, deviceScaleFactor: dpr });
      await fresh.goto(url);
      await fresh.waitForFunction(() => !document.querySelector('#boot') && document.querySelector('.title-logo'));
      await fresh.waitForTimeout(1800);
      await fresh.screenshot({ path: `${out}/cover.jpg`, quality: 91 });
      await fresh.close();
    }
    await page.goto(url);
    await page.waitForFunction(() => !document.querySelector('#boot') && document.querySelector('.title-logo'));
    const start = page.locator('[data-action="start"]');
    await start.click({ force: true });
    await page.waitForFunction(() => !document.querySelector('.title'));
    await page.waitForTimeout(3500);
    const result = await page.evaluate(async () => {
      if ('__pop' in window) throw new Error('Production build required');
      const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
      const samples: number[] = [];
      let t0 = 0;
      let last = 0;
      await new Promise<void>((done) => {
        const frame = (now: number) => {
          t0 ||= now;
          if (last) samples.push(now - last);
          last = now;
          if (now - t0 < 5000) requestAnimationFrame(frame);
          else done();
        };
        requestAnimationFrame(frame);
      });
      samples.sort((a, b) => a - b);
      const ms = (q: number) => +samples[Math.floor((samples.length - 1) * q)]!.toFixed(2);
      return {
        build: document.querySelector('meta[name=build]')?.getAttribute('content'), canvas: [canvas.width, canvas.height],
        fps: +(samples.length * 1000 / (last - t0)).toFixed(2), frames: samples.length,
        p50: ms(0.5), p95: ms(0.95), p99: ms(0.99), max: ms(1), over50: samples.filter((dt) => dt > 50).length,
      };
    });
    await page.screenshot({ path: `${out}/${name}.jpg`, quality: 91 });
    console.log(JSON.stringify({ name, browser: browser.version(), quality, dpr, ...result, problems }));
    if (problems.length) process.exitCode = 1;
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
