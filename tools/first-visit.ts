import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { argValue, hasFlag } from './lib/harness.ts';
import { GPU_ARGS } from './lib/gpu-args.ts';
import { seedGame } from './lib/sample-save.ts';
import { STAGES } from '../src/content/stages.ts';

/**
 * Usage: node tools/first-visit.ts [--mbps=10] [--latency=40] [--size=1920x1080] [--cpu-throttle=4] [--url=https://…]
 *
 * A first visit to the production build, as a new player makes it: empty cache, a throttled
 * connection, then ten seconds of play right after the title. Reports when the loading screen
 * and the title appeared, how much was downloaded, and the frames of the first seconds of play.
 * Needs a fresh `npm run build`, unless --url points at a deployed copy
 * or --dist points at a previous production build under the same network limits.
 * --stage=0..4 restores the stock gallery save first. --programs records when
 * each shader is submitted and first observed ready, without making extra GL calls.
 * Add --breakout to --stage=0..3 to trigger a real passage through the next
 * miniature on the first few ticks, and verify the destination on the HUD.
 */
const mbps = Number(argValue('mbps') ?? 10);
const latency = Number(argValue('latency') ?? 40);
const cpuThrottle = Number(argValue('cpu-throttle') ?? 1);
const [width, height] = (argValue('size') ?? '1920x1080').split('x').map(Number);
const remote = argValue('url');
const stage = argValue('stage');
const programs = hasFlag('programs');
const breakout = hasFlag('breakout');
if (breakout && (stage === undefined || Number(stage) >= STAGES.length - 1)) throw new Error('Use --stage=0..3 for a breakout');

type Program = { name: string; submitted: number; ready?: number; longestPoll: number };
type RunWindow = Window & { programs?: Program[] };

function observePrograms(): void {
  const proto = WebGL2RenderingContext.prototype;
  const { shaderSource, attachShader, linkProgram, getProgramParameter } = proto;
  const names = new WeakMap<WebGLShader, string>();
  const labels = new WeakMap<WebGLProgram, string>();
  const jobs = new WeakMap<WebGLProgram, Program>();
  const list: Program[] = [];
  (window as RunWindow).programs = list;
  proto.shaderSource = function (shader, source) {
    const name = /#define SHADER_NAME[ \t]+([^\r\n]+)/.exec(source)?.[1] ?? `shader-${source.length}`;
    names.set(shader, name);
    shaderSource.call(this, shader, source);
  };
  proto.attachShader = function (program, shader) {
    labels.set(program, names.get(shader) ?? 'unknown');
    attachShader.call(this, program, shader);
  };
  proto.linkProgram = function (program) {
    const job = { name: labels.get(program) ?? 'unknown', submitted: Math.round(performance.now()), longestPoll: 0 };
    list.push(job);
    jobs.set(program, job);
    linkProgram.call(this, program);
  };
  proto.getProgramParameter = function (program, param) {
    const before = performance.now();
    const result = getProgramParameter.call(this, program, param);
    const job = jobs.get(program);
    if (job) {
      const now = performance.now();
      job.longestPoll = Math.max(job.longestPoll, Math.round(now - before));
      if (result && (param === this.LINK_STATUS || param === 0x91b1)) job.ready ??= Math.round(now);
    }
    return result;
  };
}

const server = remote ? null : await preview({
  build: { outDir: argValue('dist') ?? 'dist' },
  preview: { host: '127.0.0.1', port: 0 }, logLevel: 'warn',
});
const url = remote ?? server!.resolvedUrls!.local[0]!;
const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const context = await browser.newContext({ viewport: { width: width!, height: height! }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  if (stage !== undefined) await seedGame(page, url, Number(stage), argValue('quality') ?? 'ultra', breakout);
  if (programs) await page.addInitScript(observePrograms);
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('requestfailed', (request) => problems.push(`failed: ${request.url()}`));
  const cdp = await context.newCDPSession(page);
  if (cpuThrottle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency,
    downloadThroughput: (mbps * 1e6) / 8,
    uploadThroughput: (mbps * 1e6) / 16,
  });
  let bytes = 0;
  let requests = 0;
  cdp.on('Network.loadingFinished', (event: { encodedDataLength: number }) => {
    bytes += event.encodedDataLength;
    requests += 1;
  });

  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForFunction(() => !document.querySelector('#boot') && document.querySelector('.title-logo'), undefined, { timeout: 120_000 });
  const timing = await page.evaluate(() => {
    const paint = performance.getEntriesByName('first-contentful-paint')[0];
    const marks = Object.fromEntries(performance.getEntriesByType('mark').filter((mark) => mark.name.startsWith('boot:')).map((mark) => [mark.name.slice(5), Math.round(mark.startTime)]));
    return { firstPaintMs: Math.round(paint?.startTime ?? -1), titleMs: Math.round(performance.now()), marks };
  });

  // Start, then pop the pot for ten seconds, timing every frame.
  // The start button breathes, so it is never "stable": press its center like a player would.
  const button = page.locator('[data-action="start"]');
  if (stage !== undefined && (await button.textContent()) !== '继续这一锅') throw new Error('The busy save failed to load');
  const start = (await button.boundingBox())!;
  await page.mouse.click(start.x + start.width / 2, start.y + start.height / 2);
  await page.waitForFunction(() => !document.querySelector('.title'));
  const frames = await page.evaluate(
    ({ w, h }) =>
      new Promise<number[]>((resolve) => {
        const intervals: number[] = [];
        const canvas = document.querySelector('#stage')!;
        const click = setInterval(() => {
          const init = { clientX: w * 0.42, clientY: h * 0.55, button: 0, bubbles: true, pointerId: 1, isPrimary: true };
          canvas.dispatchEvent(new PointerEvent('pointerdown', init));
          canvas.dispatchEvent(new PointerEvent('pointerup', init));
        }, 125);
        let last = performance.now();
        const end = last + 10_000;
        const step = (now: number): void => {
          intervals.push(now - last);
          last = now;
          if (now < end) requestAnimationFrame(step);
          else {
            clearInterval(click);
            resolve(intervals);
          }
        };
        requestAnimationFrame(step);
      }),
    { w: width!, h: height! },
  );
  const sorted = [...frames].sort((a, b) => a - b);
  const destination = breakout ? await page.locator('.stagebar-label span').first().textContent() : undefined;
  if (breakout && destination !== '当前：' + STAGES[Number(stage) + 1]!.name) throw new Error('Missed breakout, got ' + destination);
  console.log(
    JSON.stringify({
      network: `${mbps} Mbps, ${latency} ms`,
      cpuThrottle,
      requests,
      downloadedMb: Number((bytes / 1048576).toFixed(2)),
      stage: stage === undefined ? undefined : Number(stage),
      destination,
      ...timing,
      programs: programs ? await page.evaluate(() => (window as RunWindow).programs) : undefined,
      play: {
        frames: frames.length,
        meanMs: Number((frames.reduce((sum, value) => sum + value, 0) / frames.length).toFixed(2)),
        p95Ms: Number(sorted[Math.floor((sorted.length - 1) * 0.95)]!.toFixed(1)),
        p99Ms: Number(sorted[Math.floor((sorted.length - 1) * 0.99)]!.toFixed(1)),
        maxMs: Number(sorted[sorted.length - 1]!.toFixed(1)),
        over50ms: frames.filter((value) => value > 50).length,
      },
      problems,
    }),
  );
} finally {
  await browser.close();
  await server?.close();
}
