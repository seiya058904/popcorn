import * as THREE from 'three';
import { clamp01 } from '../../motion/ease.ts';
import { Kit, M, P, Pattern, V, at, rod } from '../machines/common.ts';
import { gag, type EggSpot } from './eggs.ts';
import type { SetPieces } from './pieces.ts';
import type { SceneContext } from './types.ts';

// The same little clockwork courier in every set. Positions are in the play space, clear of
// the shop, with enough room for the letter to arc back towards the centre of the heap.
const ROUTE = [
  [1.85, 0.012, 1.72, 0.67, -0.32],
  [3.54, 0.025, 2.44, 2.42, -0.44],
  [-1.35, 0.04, 11.23, 4.16, 0.26],
  [-9.889, 0.102, 3.089, 6.22, 0.42],
  [-28.3, -14.7, 24, 5.8, 0.38],
] as const;

const yolk = { ...M.butter, color: '#ffce36', gloss: 0.53, soft: 0.72 };
const coral = { ...M.red, color: '#fe731e', gloss: 0.51, outline: 0.18 };
const hat = { ...M.navy, color: '#234c7b', gloss: 0.37, pattern: Pattern.Fabric, sheen: 0.62 };
const leather = { ...M.darkWood, color: '#994430', pattern: Pattern.Leather };
const scarf = { ...M.canvasRed, color: '#e52738', sheen: 0.55 };
const seal = { ...M.red, outline: 0, gloss: 0.63 };
const gold = { ...M.brass, outline: 0, emissive: 0.12 };
const paper = { ...M.cream, color: '#fff8e0', gloss: 0.15, pattern: Pattern.Paper };
const pi = Math.PI;

function letter(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.box(0.84, 0.54, 0.075, 0.035, 2), paper);
  for (const side of [-1, 1]) {
    rod(kit, V(0, -0.014, 0.04), V(0.405 * side, 0.245, 0.04), 0.014, leather, 5);
    rod(kit, V(0.087 * side, 0.025, 0.038), V(0.396 * side, -0.246, 0.038), 0.01, { ...leather, color: '#cc8b5d' }, 5);
    for (let i = 0; i < 5; ++i) {
      kit.add(P.slab(0.088, 0.035, 0.08), { ...(i % 2 ? hat : seal), outline: 0, matrix: at((i - 2) * 0.15, 0.233 * side, 0, [0, 0, 0.3]) });
    }
  }
  kit.add(P.sphere(0.087, 12, 8), { ...seal, matrix: at(0, 0.008, 0.054, [0, 0, 0], [1, 1, 0.4]) });
  kit.add(P.torus(0.054, 0.009, 5, 14), { ...gold, matrix: at(0, 0.008, 0.086) });
  return kit.build();
}

function plumage(stage: number): THREE.BufferGeometry {
  const body = new Kit();
  body.add(P.sphere(0.283, 18, 12), { ...yolk, matrix: at(0, 0.344, 0, [0, 0, 0], [1.08, 1, 0.94]) });
  body.add(P.sphere(0.21, 14, 10), { ...paper, pattern: Pattern.Fabric, outline: 0, matrix: at(0, 0.321, 0.118, [0.28, 0, 0], [0.98, 1.03, 0.8]) });
  for (const s of [-1, 1]) {
    body.add(P.sphere(0.116, 14, 8), { ...coral, matrix: at(s * 0.142, 0.065, 0.075, [0, s * 0.265, 0], [1, 0.56, 1.39]) });
    body.add(P.sphere(0.07, 10, 6), { ...yolk, matrix: at(s * 0.06, 0.28, -0.254, [0.99, s * 0.25, 0], [1, 1.9, 1]) });
  }
  // Brass winding key, cross-body leather strap and a letter peeking out of its satchel.
  rod(body, V(0, 0.25, -0.2), V(0, 0.37, -0.48), 0.036, gold);
  for (const s of [-1, 1]) body.add(P.torus(0.082, 0.027, 6, 12), { ...gold, matrix: at(s * 0.082, 0.39, -0.5, [0.45, 0, 0]) });
  body.add(P.tube([V(-0.195, 0.53, 0.105), V(-0.025, 0.38, 0.292), V(0.175, 0.242, 0.224)], 0.027, 10, 6), leather);
  const bag = at(0.166, 0.211, 0.22, [0, 0.42, -0.18]);
  body.add(P.box(0.24, 0.153, 0.08, 0.028, 2), { ...leather, matrix: bag });
  body.add(P.slab(0.84, 0.54, 0.062), { ...paper, matrix: bag.clone().multiply(at(0, 0.055, 0.009, [0, 0, 0.24], 0.239)) });
  body.add(P.box(0.239, 0.09, 0.02, 0.01, 1), { ...leather, color: '#bb5e38', matrix: bag.clone().multiply(at(0, 0.026, 0.042)) });
  body.add(P.sphere(0.021, 8, 6), { ...gold, matrix: bag.clone().multiply(at(0, -0.006, 0.05)) });
  body.add(P.torus(0.231, 0.056, 8, 22), { ...scarf, matrix: at(0, 0.494, 0, [1.67, 0, -0.08]) });
  body.add(P.sphere(0.07, 10, 7), { ...scarf, matrix: at(-0.204, 0.457, 0.19, [0, 0, -0.66], [0.65, 1.7, 0.65]) });
  if (stage === 1) {
    // A flour-dusted apron for the kitchen.
    body.add(P.box(0.24, 0.109, 0.05, 0.02, 1), { ...M.canvasCream, matrix: at(-0.042, 0.237, 0.245, [0.24, -0.22, 0]) });
    rod(body, V(-0.17, 0.24, 0.25), V(-0.24, 0.51, 0.213), 0.019, M.wood);
    body.add(P.sphere(0.075, 12, 7), { ...M.wood, matrix: at(-0.24, 0.51, 0.213, [0, 0, 0.2], [1, 1.35, 0.46]) });
  }
  return body.build();
}

function face(stage: number): THREE.BufferGeometry {
  const head = new Kit();
  head.add(P.sphere(0.362, 24, 15), { ...yolk, matrix: at(0, 0, 0, [0, 0, 0], [1.05, 0.92, 1]) });
  for (const s of [-1, 1]) {
    head.add(P.sphere(0.059, 12, 8), { ...coral, color: '#ff8472', outline: 0, matrix: at(0.234 * s, -0.072, 0.269, [0.17, 0.61 * s, 0], [1, 0.68, 0.34]) });
  }
  for (const i of [0, 1]) head.add(P.sphere(0.104 - 0.015 * i, 14, 8), {
    ...coral, matrix: at(0, -0.034 - 0.047 * i, 0.368, [0.068, 0, 0], [1, 0.42, 0.84]),
  });
  // Cap, visor and stamped brass postal badge. Three changes of uniform along the way.
  const cloth = stage === 2 ? { ...hat, color: '#bb2033' } : stage === 4 ? M.cream : hat;
  const pivot = at(0.008, 0.237, -0.054, [0.036, 0.09, -0.095]);
  const put = (m: THREE.Matrix4) => pivot.clone().multiply(m);
  head.add(P.puck(0.245, 0.228, 0.103, 26, 0.023), { ...cloth, matrix: pivot });
  head.add(P.torus(0.233, 0.011, 6, 26), { ...gold, matrix: put(at(0, 0.036, 0, [pi / 2, 0, 0])) });
  head.add(P.puck(0.214, 0.2, 0.039, 20, 0.016), { ...hat, matrix: put(at(0, 0.004, 0.189, [0.126, 0, 0], [1, 1, 0.84])) });
  head.add(P.sphere(0.274, 22, 10), { ...cloth, matrix: put(at(0, 0.127, 0, [0.07, 0, 0], [1.03, 0.31, 1])) });
  head.add(P.box(0.116, 0.077, 0.024, 0.009, 1), { ...gold, matrix: put(at(0, 0.099, 0.266)) });
  for (const s of [-1, 1]) head.add(P.slab(0.072, 0.011, 0.012), { ...leather, outline: 0, matrix: put(at(0.031 * s, 0.112, 0.279, [0, 0, s * 0.52])) });
  if (stage === 1) {
    for (let n = 0; n < 5; ++n) {
      const a = n * 2 * pi / 5;
      head.add(P.sphere(0.121, 12, 9), { ...M.canvasCream, matrix: put(at(Math.sin(a) * 0.126, 0.23, Math.cos(a) * 0.126)) });
    }
  } else if (stage === 2) {
    // Real stereoscopic glasses, with the eyes still visible.
    for (const s of [-1, 1]) {
      head.add(P.torus(0.113, 0.022, 6, 18), { ...(s === 1 ? M.teal : M.red), matrix: at(s * 0.166, 0.026, 0.343, [0, s * 0.44, 0]) });
      rod(head, V(s * 0.257, 0.041, 0.296), V(s * 0.363, 0.06, -0.102), 0.014, M.cream);
    }
    rod(head, V(-0.057, 0.051, 0.39), V(0.057, 0.051, 0.39), 0.018, M.cream);
  } else if (stage === 3) {
    for (const s of [-1, 1]) for (let i = 0; i < 3; ++i) {
      head.add(P.sphere(0.046, 8, 6), { ...M.cream, matrix: put(at((0.24 + 0.037 * i) * s, 0.06 + i * 0.064, 0, [0, 0, 0.98 * s], [1, 1.5 + i, 0.7])) });
    }
  } else if (stage === 4) {
    for (const s of [-1, 1]) {
      head.add(P.puck(0.152, 0.157, 0.106, 16, 0.021), { ...M.cream, matrix: at(s * 0.32, 0, -0.018, [0, 0, -s * pi / 2]) });
      head.add(P.puck(0.094, 0.094, 0.014, 12), { ...M.teal, matrix: at(s * 0.426, 0, -0.018, [0, 0, -s * pi / 2]) });
    }
    rod(head, V(0.38, 0.065, 0), V(0.42, 0.368, -0.058), 0.014, M.chrome);
    head.add(P.sphere(0.055, 10, 8), { ...M.coal, matrix: at(0.42, 0.368, -0.058) });
  }
  return head.build();
}

// On the last stop the bird gets a little jet-powered saucer.
function saucer(): THREE.BufferGeometry {
  const ship = new Kit();
  ship.add(P.lathe([[0, -0.258], [0.24, -0.258], [0.48, -0.128], [0.56, -0.079], [0.44, 0], [0, 0]], 24, 0.033), M.red);
  ship.add(P.torus(0.513, 0.025, 6, 28), { ...gold, matrix: at(0, -0.104, 0, [pi / 2, 0, 0]) });
  for (let i = 0; i < 12; ++i) {
    const a = i * pi / 6;
    ship.add(P.sphere(0.033, 8, 6), { ...M.glow, matrix: at(Math.sin(a) * 0.539, -0.059, Math.cos(a) * 0.539) });
  }
  ship.add(P.puck(0.17, 0.204, 0.085, 14), { ...M.chrome, matrix: at(0, -0.324, 0) });
  ship.add(P.sphere(0.153, 14, 10), { ...M.bulb, color: '#7dfcff', matrix: at(0, -0.33, 0, [0, 0, 0], [1, 1.55, 1]) });
  return ship.build();
}

export class Postbird {
  readonly spot: EggSpot;
  private readonly perch: THREE.Group;
  private readonly bird: THREE.Group;
  private readonly head: THREE.Group;
  private readonly eyes: THREE.Group;
  private readonly wings: THREE.Group[] = [];
  private readonly note: THREE.Group;
  private readonly base: number;
  private readonly turn: number;
  private readonly size: number;
  private readonly flying: boolean;
  private timer = 3;
  private nextWink = 0;
  private readonly tip = new THREE.Vector3();

  constructor(pieces: SetPieces, stage: number) {
    const [x, y, z, k, turn] = ROUTE[stage]!;
    this.size = k;
    this.base = y;
    this.turn = turn;
    this.flying = stage === 4;
    this.perch = pieces.group(undefined, x, y, z);
    this.perch.scale.setScalar(k);
    if (this.flying) pieces.part(saucer(), this.perch);
    this.bird = pieces.group(this.perch);
    pieces.part(plumage(stage), this.bird);
    this.head = pieces.group(this.bird, 0, 0.736, 0.016);
    pieces.part(face(stage), this.head);
    this.eyes = pieces.group(this.head, 0, 0.034);
    const eyes = new Kit();
    for (const s of [-1, 1]) {
      eyes.add(P.sphere(0.045, 14, 9), { ...M.dark, gloss: 0.92, matrix: at(s * 0.146, 0, 0.326, [0, 0, 0], [1, 1.22, 0.79]) });
      eyes.add(P.sphere(0.013, 8, 6), { ...M.bulb, matrix: at(s * 0.146 - 0.012, 0.021, 0.356) });
      const wing = new Kit();
      wing.add(P.sphere(0.126, 14, 9), { ...yolk, matrix: at(0, -0.09, 0, [0, 0, 0], [0.7, 1.25, 1.03]) });
      for (const z of [-1, 0, 1]) {
        wing.add(P.sphere(0.05, 8, 6), { ...yolk, outline: 0, matrix: at(s * 0.02, -0.17, z * 0.067, [0.18 * z, 0, 0], [1, 1.78, 1]) });
      }
      const joint = pieces.group(this.bird, 0.276 * s, 0.449, -0.016);
      pieces.part(wing.build(), joint);
      this.wings.push(joint);
    }
    pieces.part(eyes.build(), this.eyes, { ink: false, shadow: false });
    this.note = pieces.part(letter());
    this.note.visible = false;
    this.spot = {
      id: 'egg-post-' + stage,
      position: V(x, y + k * 0.64, z),
      radius: 0.52 * k,
      active: () => this.timer > 1.55,
      play: ctx => {
        this.timer = 0;
        if (!ctx.director.calm) gag.sparkle(ctx, this.spot.position, 0.7 * k, 5);
      },
    };
  }

  update(dt: number, ctx: SceneContext): void {
    const t = ctx.time;
    const k = this.size;
    const p = this.perch.position;
    const calm = ctx.director.calm;
    const amp = calm ? 0.18 : 1;
    const age = this.timer = Math.min(3, this.timer + dt);
    const u = clamp01((age - 0.17) / 0.61);
    const bounce = clamp01((age - 0.78) / 0.35);
    const squash = Math.sin(pi * clamp01(age / 0.17)) + 0.42 * Math.sin(pi * clamp01((age - 0.73) / 0.16));
    const hop = amp * (u * (1 - u) * 2.45 + bounce * (1 - bounce) * 0.63);
    const nod = Math.sin(t * 3.1 + 0.4);
    const flap = Math.max(hop, Math.max(0, Math.sin(t * 1.3)) ** 12 * 0.4, Math.min(0.24, ctx.director.comboCount * 0.009));
    const breath = (0.024 * nod - squash * 0.218 + hop * 0.13) * amp;
    const floor = this.flying ? this.base + k * 0.195 * Math.sin(1.5 * t) * amp : Math.max(this.base, ctx.ground(p.x, p.z));
    // Ride on the rising popcorn, even when loading an almost full save.
    p.y = floor >= p.y || this.flying ? floor : p.y + (floor - p.y) * (1 - Math.exp(-dt * 8));
    this.spot.position.y = p.y + k * (0.64 + hop);
    this.perch.rotation.z = this.flying ? 0.074 * Math.sin(1.52 * t) * amp : 0;
    this.bird.position.y = hop;
    this.bird.scale.set(1 - 0.42 * breath, 1 + breath, 1 - 0.42 * breath);
    this.bird.rotation.set(-0.071 - hop * 0.25, this.turn + amp * 0.129 * Math.sin(t * 1.4) + this.turn * hop, hop * 0.28);
    this.head.rotation.set(-0.092 + amp * nod * 0.056 - hop * 0.44, amp * (0.24 * Math.sin(t * 1.14) + 0.15 * Math.sin(t * 0.66)), -0.111 * Math.sin(t * 1.77) - hop * 0.15);
    this.eyes.scale.y = 0.08 + 0.92 * clamp01(Math.abs((t % 4.87) - 3.62) / 0.094);
    const wing = 0.24 + amp * (0.076 * nod + flap * (1.29 + 0.77 * Math.sin(t * 27)));
    this.wings[0]!.rotation.z = -wing;
    this.wings[1]!.rotation.z = wing;
    if (age < 1.65) this.deliver(ctx, age, dt);
  }

  private deliver(ctx: SceneContext, age: number, dt: number): void {
    const k = this.size;
    const p = this.perch.position;
    const u = clamp01((age - 0.31) / 1.12);
    this.note.visible = u > 0 && u < 1;
    if (u <= 0 || (u >= 1 && age - dt >= 1.43)) return;
    const arc = 4 * u * (1 - u);
    const end = Math.max(ctx.ground(0, 0) + 0.55 * k, p.y + k * 1.05);
    const tilt = ctx.director.calm ? 0.12 : 1;
    this.note.position.set(
      p.x * (1 - u) + k * tilt * Math.sin(u * 2 * pi) * 0.42,
      (p.y + k * 0.54) * (1 - u) + end * u + arc * k * (0.7 + tilt * 1.13),
      p.z * (1 - u) + 0.49 * k,
    );
    this.note.scale.setScalar(k * (0.24 + 0.86 * arc));
    this.note.rotation.set(-0.24, Math.sin(2 * pi * u) * 0.7 * tilt, tilt * (0.18 + 0.4 * Math.sin(9 * u)));
    if (u >= 1) {
      gag.sparkle(ctx, this.note.position, k, ctx.director.calm ? 2 : 9);
      gag.burst(ctx, this.note.position, ctx.director.calm ? 1 : 5);
    } else if (!ctx.director.calm && ctx.time >= this.nextWink) {
      this.nextWink = ctx.time + 0.09;
      this.tip.copy(this.note.position).x -= 0.34 * k;
      gag.wink(ctx, this.tip, 0.4 * k);
    }
  }
}
