import * as THREE from 'three';
import { Rng } from '../motion/rng.ts';
import { applyLamps, applyLightRig, globals } from './core/globals.ts';
import { defaultPostParams, type PostParams } from './core/pipeline.ts';
import type { Stage } from './core/stage.ts';
import { SpriteKind, Sprites } from './fx/sprites.ts';
import { star } from './geometry/insignia.ts';
import { addToy, at, Kit, P, Pattern, releaseSharedShapes, smoothLatheSeam } from './geometry/kit.ts';
import { FLAKE_SHAPES } from './geometry/popcorn.ts';
import { M } from './machines/common.ts';
import { PieceBatches } from './popcorn/batches.ts';
import type { UnitKindName, UnitSlot } from './scenes/types.ts';
import { UNIT_ORDER, UnitRig, type UnitHost } from './units.ts';

/** The machines were sculpted at five very different scales. Set each one down
 * on the same plinth, leaving room for its moving parts and its first pop. */
const DISPLAY: Record<UnitKindName, UnitSlot> = {
  pan: { scale: 1.47, x: -0.55, y: 0, z: 0 },
  toaster: { scale: 1.43, x: 0, y: 0, z: 0 },
  microwave: { scale: 1.52, x: 0, y: 0, z: -0.38 },
  cart: { scale: 1.04, x: 0, y: 0, z: 0 },
  mixer: { scale: 1.64, x: 0, y: 0, z: 0 },
  cannon: { scale: 1.38, x: 0, y: 0, z: 0 },
  cinema: { scale: 0.85, x: 0, y: 0, z: 0 },
  organ: { scale: 0.82, x: 0, y: 0, z: 0 },
  truck: { scale: 0.68, x: -0.21, y: 0, z: 0 },
  factory: { scale: 0.574, x: 0, y: 0, z: 0 },
  train: { scale: 1.1, x: -0.15, y: 0, z: 0 },
  airship: { scale: 0.545, x: 0, y: 1.92, z: 0 },
  volcano: { scale: 0.617, x: 0, y: 0, z: 0 },
  typhoon: { scale: 0.561, x: 0, y: 0.55, z: 0 },
  orbital: { scale: 0.505, x: 0, y: 1.073, z: 0 },
};

const tau = 2 * Math.PI;
const flat: [number, number, number] = [Math.PI / 2, 0, 0];
const trim = { ...M.brass, color: '#ffca61', emissive: 0.11 };
const pearl = { ...M.glow, color: '#ffdfa1', emissive: 1.36 };

/** One shared, static surround. No backdrop images, camera cutouts or second WebGL context. */
function theatre(): THREE.BufferGeometry {
  const kit = new Kit();
  const folds = P.lathe([[16, 27], [16, 1], [16, -0.72]], 480, 0);
  const pos = folds.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const a = Math.atan2(x, z) * 60;
    const r = 1 + 0.022 * Math.sin(a) + 0.006 * Math.sin(2 * a);
    pos.setXYZ(i, x * r, pos.getY(i), z * r);
  }
  folds.computeVertexNormals();
  smoothLatheSeam(folds, 480);
  kit.add(folds, { color: '#334979', gloss: 0.24, pattern: Pattern.Fabric });
  const rng = new Rng(730);
  const point = (t: number): THREE.Vector3 => new THREE.Vector3(Math.sin(t) * 14.8, 3.65 + Math.cos(10 * t) * 1.24, Math.cos(t) * 14.8);
  const wire = Array.from({ length: 120 }, (_, i) => point(i * tau / 120));
  kit.add(P.tube(wire, 0.023, 240, 5, true), trim);
  for (let i = 0; i < 120; i++) {
    const p = wire[i]!;
    kit.add(P.sphere(0.128, 8, 5), { ...pearl, matrix: at(p.x, p.y - 0.114, p.z) });
    const a = rng.next() * tau;
    const s = rng.range(0.09, 0.46);
    kit.add(star(4, 0.335), { ...trim, emissive: 0.45, matrix: at(Math.sin(a) * 14, rng.range(0.33, 11), Math.cos(a) * 14, [0, a + Math.PI, 0.18], s) });
  }
  kit.add(P.puck(17, 17, 0.15, 64), { color: '#244370', gloss: 0.35, pattern: Pattern.Fabric, matrix: at(0, -0.77, 0) });
  for (const r of [3.1, 3.16, 5.52, 5.57]) kit.add(P.torus(r, 0.013, 5, 94), { ...trim, matrix: at(0, -0.618, 0, flat) });
  for (let i = 0; i < 95; ++i) {
    const a = rng.next() * tau;
    const r = rng.range(3.45, 11.05);
    kit.add(star(i % 4 === 0 ? 5 : 4, 0.39), {
      color: i % 3 ? '#5a96a9' : '#edb471', gloss: 0.53, metal: 0.62,
      matrix: at(Math.sin(a) * r, -0.617, Math.cos(a) * r, [-Math.PI / 2, 0, 3 * a], rng.range(0.046, 0.186)),
    });
  }
  return kit.build({ frozen: true });
}

function podium(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.puck(2.36, 2.28, 0.55, 88, 0.087), { ...M.deepRed, matrix: at(0, -0.62, 0) });
  kit.add(P.puck(2.252, 2.226, 0.152, 88, 0.057), { color: '#2e877e', gloss: 0.26, pattern: Pattern.Fabric, matrix: at(0, -0.152, 0) });
  for (const [r, tube, y] of [[2.32, 0.054, -0.537], [2.278, 0.048, -0.127], [2.212, 0.028, -0.033], [2.105, 0.01, 0], [1.921, 0.012, 0]] as const) {
    kit.add(P.torus(r, tube, 8, 92), { ...trim, matrix: at(0, y, 0, flat) });
  }
  for (let i = 0; i < 72; ++i) {
    const a = i * tau / 72;
    const x = Math.sin(a);
    const z = Math.cos(a);
    kit.add(P.box(0.023, 0.012, i % 6 ? 0.06 : 0.135, 0, 0), { ...trim, matrix: at(x * 2.014, 0.001, z * 2.014, [0, a, 0]) });
    if (i % 2) continue;
    kit.add(P.sphere(0.102, 10, 6), { ...trim, matrix: at(x * 2.3, -0.33, z * 2.3) });
    kit.add(P.sphere(0.076, 10, 6), { ...pearl, matrix: at(x * 2.368, -0.33, z * 2.368) });
    const b = a + tau / 72;
    kit.add(star(4, 0.48), { ...trim, matrix: at(Math.sin(b) * 2.328, -0.33, Math.cos(b) * 2.328, [0, b, 0], 0.107) });
  }
  return kit.build({ frozen: true });
}

const white = new THREE.Color('#fff2d8');
const amber = new THREE.Color('#ffac32');
const sugar = new THREE.Color('#f7b270');
const matrix = new THREE.Matrix4();

interface Flake {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; shape: number;
}

export class MachineStudio {
  private readonly stage: Stage;
  private readonly root = new THREE.Group();
  private readonly saved: PostParams;
  private readonly host: UnitHost;
  private readonly batches: PieceBatches;
  private readonly flakes: Flake[] = [];
  private readonly set = new THREE.Group();
  private unit = -1;
  private rig?: UnitRig;
  private sprites!: Sprites;
  private lastAspect = 0;
  time = 0;

  constructor(stage: Stage, calm: boolean, sound: (name: string) => void) {
    this.stage = stage;
    this.saved = { ...stage.post.params };
    stage.scene.add(this.root);
    addToy(stage, this.root, theatre(), { shadow: false, outline: false });
    addToy(stage, this.root, podium(), { outline: false });
    this.batches = new PieceBatches(stage, this.root, 2);
    const rng = new Rng(39);
    const steam = (x: number, y: number, z: number, size: number, color = white): void => {
      this.sprites.spawn({ x, y, z, vy: size * 0.87, drag: 1.3, sizeStart: size * 0.35, sizeEnd: size * 1.21, life: 0.91, color, alpha: 0.28, kind: SpriteKind.Puff });
    };
    const sparkle = (x: number, y: number, z: number, size: number): void => {
      this.sprites.spawn({ x, y, z, vy: 0.68, sizeStart: size * 0.71, sizeEnd: 0.035, life: 0.44, color: amber, alpha: 0.95, additive: 1, kind: SpriteKind.Star, spin: 1.3 });
    };
    this.host = {
      rng, calm, sound, heightAt: () => -100,
      launch: (x, y, z) => {
        const a = rng.next() * tau;
        if (this.flakes.length >= 20) return;
        this.flakes.push({ x, y, z, vx: 1.6 * Math.sin(a), vy: rng.range(2.91, 3.77), vz: 1.6 * Math.cos(a), age: 0, shape: rng.int(0, FLAKE_SHAPES) });
        if (!calm) sparkle(x, y, z, 0.454);
      },
      flash: sparkle, sparkle, ember: sparkle, smoke: steam, dust: steam,
      caramel: (x, y, z, size) => steam(x, y, z, size, sugar),
      thump() {}, onCannonFired() {},
    };

    applyLightRig({
      sunDir: [-0.67, 0.99, 0.66], sunColor: '#fff1dc', sunIntensity: 1.23, shadeTint: '#565178',
      sky: '#c2dbff', skyIntensity: 0.32, ground: '#ffd6b6', groundIntensity: 0.16,
      rim: '#b2fff6', rimIntensity: 0.7, rimDir: [0.72, 0.32, -0.65],
      fog: '#35476f', fogRange: [16, 51], pool: [0, 1, 0, 4.8], poolFloor: 0.52,
    });
    applyLamps([
      { position: [2.62, 2.88, 2.63], color: '#ffd592', intensity: 0.43, radius: 6 },
      { position: [-2.23, 1.09, -1.52], color: '#6fdfff', intensity: 0.54, radius: 4 },
    ], 0, stage.quality.lamps);
    globals.uEnvOn.value = 0;
    globals.uBounceColor.value.setRGB(0, 0, 0);
    globals.uOutlineRefDist.value = 7.8;
    stage.shadow.setFrustum(new THREE.Vector3(0, 1.25, 0), 3.78);
    Object.assign(stage.post.params, defaultPostParams(), { exposure: 0.97, aoRadius: 0.25, focusRange: 3.02, maxBlurPx: 10, bloom: 0.49 });
    stage.viewShiftX = 0;
  }

  show(unit: number, owned: number): { target: THREE.Vector3; distance: number } {
    const kind = UNIT_ORDER[unit]!;
    if (unit !== this.unit) {
      this.unit = unit;
      if (this.rig) {
        this.stage.discardTree(this.set);
        this.set.clear();
      }
      this.root.add(this.set);
      this.flakes.length = 0;
      this.sprites = new Sprites(this.set, 128);
      this.rig = new UnitRig(this.stage, this.set, kind, [DISPLAY[kind]], this.host);
      releaseSharedShapes();
    }
    this.rig!.sync(owned, false);
    this.update(0);
    const target = new THREE.Vector3(0, 1.073, 0);
    const distance = 10.4;
    const { camera, post } = this.stage;
    camera.position.set(0.29, 0.236, 1).setLength(distance).add(target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    post.params.focusDistance = distance;
    return { target, distance };
  }

  focus(ray: THREE.Ray): number | null {
    const hit = this.rig?.pick(ray);
    if (!hit) return null;
    this.rig!.poke(hit.copy);
    return hit.distance;
  }

  update(dt: number): void {
    if (this.stage.needsResize()) this.stage.resize();
    const camera = this.stage.camera;
    if (this.lastAspect !== camera.aspect) {
      this.lastAspect = camera.aspect;
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(0.287 / Math.max(0.32, Math.min(1, camera.aspect))));
      camera.updateProjectionMatrix();
    }
    this.time += dt;
    this.stage.setTime(this.time);
    this.rig?.update(dt, this.time, 1);
    this.sprites.flush();
    this.batches.begin();
    for (let i = this.flakes.length - 1; i >= 0; i--) {
      const f = this.flakes[i]!;
      const t = (f.age += dt);
      const y = f.y + f.vy * t - 5.61 * t * t;
      if (y < 0 || t >= 1.05) {
        this.flakes.splice(i, 1);
        continue;
      }
      const pop = Math.min(1, t * 9.4);
      const size = 0.128 * Math.min(1, y * 3, (1.05 - t) * 5.2);
      matrix.makeRotationX(t * 6.17).multiplyScalar(size);
      matrix.elements[15] = 1;
      matrix.setPosition(f.x + f.vx * t, y, f.z + f.vz * t);
      this.batches.push(f.shape, matrix, pop, 1 - pop);
    }
    this.batches.end();
  }

  dispose(): void {
    this.stage.discardTree(this.root);
    Object.assign(this.stage.post.params, this.saved);
  }
}
