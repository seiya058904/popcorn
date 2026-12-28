import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { PRODUCERS, PRODUCERS_IN_ORDER } from '../src/content/producers.ts';
import { totalAt } from './shot-presets.ts';
import { STAGES } from '../src/content/stages.ts';
import type { QaApi } from '../src/debug/index.ts';
import { argValue, hasFlag, startHarness } from './lib/harness.ts';

/**
 * Live capture of a whole breakout, or the ending, with the game's own mixed stereo sound.
 * No microphone, OS recording, clock stepping, post-dub or exposure correction. Chrome sends
 * only the game canvas and the output of its audio graph to MediaRecorder.
 * node tools/reel.ts --scenes=0,1,2,3,4 --size=1280x720 --fps=60 --out=artifacts/reel
 * --mode=portraits or --mode=machines records the three photo views or toys of each set.
 * Use a fresh output directory per run. Clips never overwrite earlier takes.
 */
const route = (argValue('scenes') ?? '0,1,2,3,4').split(',').map(Number);
const [width, height] = (argValue('size') ?? '1280x720').split('x').map(Number);
const fps = Number(argValue('fps') ?? 60);
const out = argValue('out') ?? 'artifacts/reel';
const calm = hasFlag('calm');
const quality = argValue('quality') ?? 'ultra';
const mode = argValue('mode') ?? 'breakout';
if (!['breakout', 'portraits', 'machines'].includes(mode)) throw new Error('Unknown reel mode');
mkdirSync(out, { recursive: true });

type WindowQA = Window & { __pop: QaApi; captureMix: MediaStream; appendClip: (bytes: string) => Promise<void> };
const h = await startHarness({ cacheDir: join(out, 'cache') });
try {
  for (const stage of route) {
    const name = 'reel-' + stage;
    const clip: Buffer[] = [];
    const errors: string[] = [];
    const page = await h.open(`quality=${quality}`, { width: width!, height: height! });
    page.on('pageerror', error => errors.push(error.message));
    await page.exposeFunction('appendClip', (bytes: string) => clip.push(Buffer.from(bytes, 'base64')));
    await page.evaluate(({ stage, total, owned, calm, mode }) => {
      const target = window as unknown as WindowQA;
      const api = target.__pop;
      const { game } = api;
      // Tap the final shaper during audio unlock, then restore the native method.
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (this: AudioNode, sink: AudioNode, output?: number, input?: number) {
        if (sink === this.context.destination && this.context instanceof AudioContext) {
          const split = this.context.createMediaStreamDestination();
          connect.call(this, split as never);
          target.captureMix = split.stream;
          AudioNode.prototype.connect = connect;
        }
        return Reflect.apply(connect, this, [sink, output ?? 0, input ?? 0]);
      } as typeof connect;
      if (mode === 'portraits') game.sim.findEgg('egg-post-' + stage);
      api.set({
        stage, totalEarned: total, popcorn: total, flavors: stage * 3, owned,
        upgrades: stage === 4 ? ['decor-ring', 'decor-aurora'] : [],
      });
      game.world.reduceMotion = calm;
      if (!stage) game.world.current?.syncUnits(owned, false);
      game.audio.setTrack(stage < 2 ? 'home' : 'world');
      game.audio.setSpace(stage);
    }, {
      stage, mode, calm,
      total: mode === 'breakout' ? STAGES[stage]!.threshold * 0.788 : totalAt(stage, [0.34, 0.25, 0.56, 0.75, 0.43][stage]!),
      owned: PRODUCERS.map(unit => mode !== 'breakout' || unit.unlockStage > stage ? 0 : stage === 0 ? 2 : unit.unlockStage === stage ? 4 : 10),
    });
    await page.mouse.click(width! * 0.41, height! * 0.49);
    await page.waitForFunction(stage => {
      const api = (window as unknown as WindowQA).__pop;
      const bank = (api.game.audio as unknown as { bank: Map<string, AudioBuffer> }).bank;
      return bank.has('music-world-lead') && api.game.world.current?.spec.id === stage && !api.game.world.preparing;
    }, stage, { timeout: 45000 });
    const cast = PRODUCERS_IN_ORDER.filter(unit => unit.unlockStage === stage).map(unit => String(unit.id));
    if (mode !== 'breakout') {
      await page.keyboard.press('p');
      if (mode === 'machines') {
        await page.evaluate(owned => (window as unknown as WindowQA).__pop.set({ owned }), PRODUCERS.map(p => p.unlockStage <= stage ? 100 : 0));
        await page.locator('[data-action="photo-studio"]').click();
        await page.locator('.studio-model').selectOption(cast[0]!);
        if (!calm) await page.locator('[data-action="photo-orbit"]').click();
      } else {
        await page.locator('.photo-locations').selectOption('1');
        await page.locator('[data-action="photo-motion"]').click();
      }
      await page.waitForFunction(() => (window as unknown as WindowQA).__pop.game.stage.viewShiftX === 0);
    }
    const result = await page.evaluate(async ({ width, height, fps, stage, threshold, cast, mode }) => {
      const target = window as unknown as WindowQA;
      const api = target.__pop;
      const { game } = api;
      const canvas = game.stage.renderer.domElement;
      const stream = canvas.captureStream(fps);
      for (const track of target.captureMix.getAudioTracks()) stream.addTrack(track);
      const recorder = new MediaRecorder(stream, {
        mimeType: 'video/webm;codecs=vp8,opus', videoBitsPerSecond: Math.round(width * height * fps * 0.22), audioBitsPerSecond: 192000,
      });
      const chunks: Blob[] = [];
      recorder.addEventListener('dataavailable', e => chunks.push(e.data));
      const ended = new Promise<void>((resolve, reject) => {
        recorder.onstop = () => resolve();
        recorder.onerror = () => reject(new Error('MediaRecorder failed'));
      });
      const frames: number[] = [];
      let marker = -1;
      const cuts: number[] = [];
      const start = performance.now();
      game.onFrame(() => {
        if (recorder.state === 'recording') frames.push(performance.now() - start);
      });
      recorder.start();
      await new Promise<void>((resolve, reject) => {
        const check = () => {
          const elapsed = performance.now() - start;
          if (elapsed > 42000) return reject(new Error('Scene did not complete'));
          if (mode !== 'breakout') {
            const studio = mode === 'machines';
            const first = studio ? 2380 : stage === 0 ? 5280 : 2960;
            const period = studio ? 2380 : 2960;
            if (elapsed >= first + cuts.length * period) {
              if (cuts.length === 2) return resolve();
              const select = document.querySelector<HTMLSelectElement>(studio ? '.studio-model' : '.photo-locations')!;
              const next = studio ? cast[cuts.length + 1]! : String(cuts.length + 2);
              select.value = next;
              if (select.value !== next) return reject(new Error('Missing shot ' + next));
              select.dispatchEvent(new Event('change', { bubbles: true }));
              if (!cuts.length) marker = elapsed;
              cuts.push(elapsed);
            }
            requestAnimationFrame(check);
            return;
          }
          if (marker < 0 && elapsed > 1150) {
            if (game.sim.state.stage !== stage) return reject(new Error('Missed trigger'));
            api.earn(threshold - game.sim.state.totalEarned + threshold * 0.001);
            marker = elapsed;
          }
          if (marker > 0 && elapsed - marker > (stage === 4 ? 22500 : 5350) && !game.world.inTransition && !game.world.inFinale) resolve();
          else requestAnimationFrame(check);
        };
        check();
      });
      recorder.stop();
      await ended;
      for (const track of stream.getTracks()) track.stop();
      const data = new Uint8Array(await new Blob(chunks).arrayBuffer());
      for (let off = 0; off < data.byteLength; off += 393216) {
        let part = '';
        for (let i = off; i < Math.min(data.byteLength, off + 393216); i += 16384) {
          part += String.fromCharCode(...data.subarray(i, Math.min(i + 16384, off + 393216)));
        }
        await target.appendClip(btoa(part));
      }
      return { marker, cuts, frames, view: api.info(), stage: game.sim.state.stage, ended: game.sim.state.ended };
    }, { width: width!, height: height!, fps, stage, threshold: STAGES[stage]!.threshold, cast, mode });
    await page.close();
    const complete = mode === 'breakout' ? (stage === 4 ? result.ended : result.stage === stage + 1) : result.cuts.length === 2 && result.stage === stage;
    if (errors.length || !complete) throw new Error(name + ' ' + JSON.stringify(errors));
    writeFileSync(join(out, name + '.json'), JSON.stringify({ ...result, width, height, fps, quality, calm, mode }, null, 1));
    execFileSync('ffmpeg', [
      '-loglevel', 'error', '-n', '-i', 'pipe:0', '-map', '0:v:0', '-map', '0:a:0',
      '-vf', `fps=${fps},scale=${width}:${height}:flags=lanczos`, '-c:v', 'libx264', '-preset', 'fast', '-crf', '17',
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', join(out, name + '.mp4'),
    ], { input: Buffer.concat(clip), maxBuffer: 4e6 });
    console.log(name, result.marker.toFixed(0), 'ms trigger,', result.frames.length, 'rendered frames');
  }
} finally {
  await h.close();
}
