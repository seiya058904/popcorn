import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Rng } from '../../src/motion/rng.ts';
import { PopDirector } from '../../src/render/popcorn/director.ts';
import { Pile, type PileShape } from '../../src/render/popcorn/pile.ts';
import type { Stage } from '../../src/render/core/stage.ts';
import { createFlakeGeometry, FLAKE_DETAIL_HIGH, FLAKE_DETAIL_LOW, FLAKE_SHAPES } from '../../src/render/geometry/popcorn.ts';
import { ATLAS_ROWS, flakeAtlas, type PieceBatches } from '../../src/render/popcorn/batches.ts';
import type { Sprites } from '../../src/render/fx/sprites.ts';

function pot(camera = new THREE.PerspectiveCamera()) {
  const idle = () => {};
  const pile = {
    shape: { k: 1, centerX: 0, centerZ: 0, landingRadius: () => 1 },
    heightAt: () => 0, covers: () => true, impact: idle, currentLevel: 0.35,
  } as unknown as Pile;
  let highPoint = -Infinity;
  const batches = {
    group: new THREE.Group(), capacityPerShape: 4, begin: idle, end: idle,
    push: (_: number, matrix: THREE.Matrix4, _pop: number, _glow: number, gold: number) => {
      if (gold === 1) highPoint = Math.max(highPoint, new THREE.Vector3().setFromMatrixPosition(matrix).project(camera).y);
    },
  } as unknown as PieceBatches;
  const sprites = { spawn: idle } as unknown as Sprites;
  let landed = 0;
  const director = new PopDirector(pile, batches, sprites, new Rng(1), {
    camera, onSquash: idle, onBurst: idle, onLand: (_, gain) => { landed += gain; },
  }, 1);
  const run = (frames: number) => {
    for (let i = 0; i < frames; i++) director.update(1 / 60);
  };
  run(40);
  return { director, run, landed: () => landed, highPoint: () => highPoint };
}

describe('manual popcorn', () => {
  it('keeps a golden flake below the marquee and preserves its landing beat on a close camera', () => {
    function flight(distance: number) {
      const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 100);
      camera.position.set(0.35, 0.45, distance);
      camera.lookAt(0, 0.35, 0);
      camera.setViewOffset(1600, 900, 135, -15, 1600, 900);
      camera.updateMatrixWorld();
      const { director, run, highPoint, landed } = pot(camera);
      director.click(null, 1, 1, 21);
      let frames = 0;
      while (!landed() && frames++ < 85) run(1);
      expect(landed()).toBe(21);
      return { high: highPoint(), frames };
    }
    const close = flight(5);
    const far = flight(24);
    expect(close.high).toBeGreaterThan(0.45);
    expect(close.high).toBeLessThanOrEqual(0.501);
    expect(far.high).toBeGreaterThan(0.12);
    expect(far.high).toBeLessThan(close.high);
    expect(close.frames).toBe(far.frames);
  });

  it('counts the first click, including after a pause in the run', () => {
    const { director, run } = pot();
    for (let i = 0; i < 12; i++) {
      director.click(null, 1, 1);
      run(6);
    }
    expect(director.comboCount).toBe(12);
    run(40);
    expect(director.comboCount).toBe(0);
    director.click(null, 1, 1);
    expect(director.comboCount).toBe(1);
  });

  it('only delays income for pieces actually in the air when the pool fills', () => {
    const { director, run, landed } = pot();
    for (let i = 0; i < 100; i++) director.launch(0, 0, 0);
    director.click(null, 50, 1, 21);
    run(1);
    const pending = director.pendingGain;
    expect(pending).toBeGreaterThan(20);
    expect(pending).toBeLessThan(70);
    run(150);
    expect(landed()).toBe(pending);
    expect(director.pendingGain).toBe(0);
  });

  it('leaves no rounding residue even across overlapping jackpots', () => {
    const { director, run, landed } = pot();
    for (let i = 0; i < 8; i++) {
      director.click(null, 5, 1.1, 1.2e16);
      run(7);
    }
    run(120);
    expect(landed()).toBeGreaterThan(1.2e16);
    expect(director.pendingGain).toBe(0);
  });
});

describe('the kernel and the heap', () => {
  it('keeps all ten shapes finite and inside the batch bounds at both detail levels', () => {
    for (const detail of [FLAKE_DETAIL_LOW, FLAKE_DETAIL_HIGH]) {
      for (let i = 0; i < FLAKE_SHAPES; i++) {
        const shape = createFlakeGeometry(i, detail);
        const vertex = new THREE.Vector3();
        for (const key of ['position', 'aKernelPos']) {
          const attribute = shape.getAttribute(key);
          let radius = 0;
          let inner = Infinity;
          for (let j = 0; j < attribute.count; j++) {
            const distance = vertex.fromBufferAttribute(attribute, j).length();
            radius = Math.max(radius, distance);
            inner = Math.min(inner, distance);
          }
          expect(inner).toBeGreaterThan(0.12);
          expect(radius).toBeLessThanOrEqual(shape.boundingSphere!.radius);
        }
      }
    }
  });

  it('keeps the seed coating and tip in the same frame of reference for every shape', () => {
    const { texture } = flakeAtlas(FLAKE_DETAIL_HIGH);
    const { width, data } = texture.image;
    if (!data) throw new Error('The flake atlas has no data');
    const stride = width * 4;
    let worst = 0;
    for (let i = 0; i < FLAKE_SHAPES; ++i) {
      for (let v = 0; v < width; ++v) {
        const offset = i * ATLAS_ROWS.length * stride + 4 * v + 3;
        const x = data[offset + 2 * stride]!;
        const y = data[offset + 3 * stride]!;
        const z = data[offset + 4 * stride]! * 2 - 1;
        worst = Math.max(worst, Math.abs(1 - (x * x + y * y + z * z)));
      }
    }
    expect(worst).toBeLessThan(1e-5);
  });

  it('transmits ripples between rows and matches the full spring grid after distant impacts', () => {
    const n = 51;
    const stage = { quality: { pileGrid: n }, shadow: { add: () => {} } } as unknown as Stage;
    const shape: PileShape = {
      centerX: 0, centerZ: 0, size: n - 1, k: 1, flakeScale: 0.2, wallHeight: 0,
      floor: () => 0, moundAtLevel: () => () => 1, landingRadius: () => 20, density: () => 0, clearance: () => 1,
    };
    const pile = new Pile(stage, new THREE.Group(), shape, false);
    const batched = new Pile(stage, new THREE.Group(), shape, false);
    for (const _ of batched.build(stage)) void _;
    batched.setLevel(0.5);
    batched.update(0);
    for (const _ of pile.build(stage)) void _;
    pile.setLevel(0.5);
    pile.update(0);
    const y = new Float32Array(n * n);
    const v = new Float32Array(n * n);
    const rest = Float32Array.from(y, (_, c) => pile.heightAt(c % n - 25, Math.floor(c / n) - 25));
    let error = 0;
    let batchedError = 0;
    let steps = 0;
    for (let frame = 0; frame < 105; frame++) {
      if ([0, 13, 21, 55, 70].includes(frame)) {
        const x = (frame * 7) % (n - 2) + 1;
        const z = (frame * 11) % (n - 2) + 1;
        pile.impact(x - 25, z - 25, 2, 0.5);
        batched.impact(x - 25, z - 25, 2, 0.5);
        v[x + z * n]! -= 2;
      }
      for (let j = 1; j < n - 1; j++) {
        for (let i = 1; i < n - 1; i++) {
          const c = i + j * n;
          const near = (y[c - 1]! + y[c + 1]! + y[c - n]! + y[c + n]!) / 4;
          v[c]! += ((near - y[c]!) * 150 - y[c]! * 210 - v[c]! * 13) / 60;
        }
      }
      pile.update(1 / 60);
      // A slow presentation frame may step the spring up to four times.
      // Flush before the next impact so both clocks see it at the same time.
      const flush = ++steps === 3 || [13, 21, 55, 70, 105].includes(frame + 1);
      if (flush) {
        batched.update(steps / 60);
        steps = 0;
      }
      for (let c = 0; c < y.length; c++) {
        y[c]! += v[c]! / 60;
        const shown = pile.heightAt(c % n - 25, Math.floor(c / n) - 25);
        if (flush) batchedError = Math.max(batchedError, Math.abs(shown - batched.heightAt(c % n - 25, Math.floor(c / n) - 25)));
        error = Math.max(error, Math.abs(rest[c]! + y[c]! - shown));
      }
    }
    expect(error).toBeLessThan(0.0001);
    expect(batchedError).toBeLessThan(1e-6);
  });
});
