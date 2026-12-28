import * as THREE from 'three';
import { clamp01, Spring } from '../../motion/ease.ts';
import { at, Kit, M, P, Pattern, V, rod } from '../machines/common.ts';
import type { SetPieces } from './pieces.ts';
import type { SceneContext } from './types.ts';

const cream = { ...M.cream, color: '#fff1d7', pattern: Pattern.Fabric, sheen: 0.46, gloss: 0.24, soft: 0.55 };
const ginger = { ...cream, color: '#ed8d36' };
const patch = { ...cream, color: '#bd5627', outline: 0 };
const blush = { ...cream, color: '#ff9e8b', outline: 0 };
const dark = { ...M.dark, color: '#412032', gloss: 0.68 };
const pi = Math.PI;

function body(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.sphere(0.427, 20, 14), { ...ginger, matrix: at(0, 0.341, -0.051, [0.18, 0, 0], [0.886, 0.858, 1.083]) });
  kit.add(P.sphere(0.302, 14, 10), { ...cream, outline: 0, matrix: at(0, 0.383, 0.116, [0, 0, 0], [1, 1.07, 0.864]) });
  for (const s of [-1, 1]) {
    kit.add(P.sphere(0.148, 12, 8), { ...ginger, matrix: at(s * 0.272, 0.171, -0.082, [0, s * 0.189, 0], [1, 1.116, 1.498]) });
    kit.add(P.sphere(0.114, 12, 8), { ...cream, matrix: at(s * 0.293, 0.083, 0.138, [0, s * 0.209, 0], [1, 0.69, 1.369]) });
  }
  kit.add(P.torus(0.286, 0.041, 7, 22), { ...M.teal, color: '#298c89', matrix: at(0, 0.546, 0.097, [pi / 2, 0, 0]) });
  kit.add(P.sphere(0.078, 14, 9), { ...M.brass, matrix: at(0, 0.481, 0.409) });
  kit.add(P.torus(0.078, 0.008, 5, 12), { ...M.copper, outline: 0, matrix: at(0, 0.481, 0.409, [pi / 2, 0, 0]) });
  return kit.build();
}

function face(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.sphere(0.402, 24, 16), {
    ...ginger, matrix: at(0, 0, 0, [0, 0, 0], [1.173, 0.85, 0.96]),
    colorFn: (p, _n, out) => {
      if (p.y < -0.07 || (p.z > 0.14 && Math.abs(p.x) + p.y < 0.131)) out.set(cream.color);
      else if (p.x < -0.133 && p.y > 0.08) out.set('#764028');
    },
  });
  for (const s of [-1, 1]) {
    const ear = at(s * 0.306, 0.164, -0.033, [0.066, 0, -0.374 * s]);
    kit.add(P.puck(0.189, 0.054, 0.31, 9, 0.04), { ...(s < 0 ? patch : ginger), matrix: ear.clone().multiply(at(0, 0, 0, [0, 0, 0], [1, 1, 0.642])) });
    kit.add(P.puck(0.107, 0.023, 0.219, 8, 0.014), { ...blush, matrix: ear.clone().multiply(at(0.017, 0.037, 0.097, [-0.213, 0, 0], [1, 1, 0.25])) });
    kit.add(P.sphere(0.106, 13, 9), { ...cream, outline: 0, matrix: at(s * 0.081, -0.084, 0.309, [0.188, 0, 0], [1.109, 0.827, 1]) });
    kit.add(P.torus(0.054, 0.011, 5, 10, pi), { ...dark, matrix: at(s * 0.054, -0.074, 0.413, [0.235, 0, pi]) });
    kit.add(P.sphere(0.063, 11, 7), { ...blush, matrix: at(s * 0.289, -0.061, 0.294, [0.191, 0.571 * s, 0], [1, 0.526, 0.329]) });
    for (const i of [-1, 1]) {
      rod(kit, V(s * 0.303, -0.09, 0.237), V(s * 0.53, -0.09 + 0.061 * i, 0.196), 0.011, { ...dark, detail: 1 }, 5);
    }
  }
  kit.add(P.sphere(0.04, 12, 8), { ...dark, matrix: at(0, -0.055, 0.407, [0, 0, 0], [1.267, 0.797, 0.688]) });
  for (let i = -1; i <= 1; ++i) {
    const band: THREE.Vector3[] = [];
    for (let j = 0; j <= 8; ++j) {
      const a = 0.492 + (i ? 0.174 : 0) + j * 0.085;
      const b = i * (0.239 + j * 0.009);
      band.push(V(0.469 * Math.sin(b), 0.337 * Math.sin(a) * Math.cos(b), 0.378 * Math.cos(a) * Math.cos(b)));
    }
    kit.add(P.tube(band, 0.0235, 10, 7), patch);
    kit.add(P.sphere(0.0235, 8, 5), { ...patch, matrix: at(...band[0]!.toArray()) });
  }
  return kit.build();
}

function paw(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.puck(0.081, 0.079, 0.293, 14, 0.056), { ...ginger, matrix: at(0, -0.237, 0) });
  kit.add(P.lathe([[0, -0.412], [0.073, -0.388], [0.112, -0.31], [0.109, -0.234], [0.096, -0.193], [0, -0.187]], 16, 0.034, 3), {
    ...cream, matrix: at(0, 0, 0, [0, 0, 0], [1, 1, 0.846]),
  });
  kit.add(P.sphere(0.044, 11, 8), { ...blush, matrix: at(0, -0.253, -0.081, [0, 0, 0], [1, 1, 0.396]) });
  for (const x of [-1, 0, 1]) kit.add(P.sphere(0.019, 8, 5), { ...blush, matrix: at(x * 0.045, -0.327 + Math.abs(x) * 0.017, -0.078) });
  return kit.build();
}

function tail(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.tube([V(0, 0, 0), V(0.341, -0.035, 0.093), V(0.632, 0.205, 0.248), V(0.746, 0.457, 0.204), V(0.723, 0.686, 0.093)], 0.094, 18, 9), ginger);
  kit.add(P.sphere(0.111, 11, 7), { ...cream, matrix: at(0.729, 0.664, 0.1, [-0.411, 0, 0], [0.938, 1.356, 0.937]) });
  kit.add(P.puck(0.104, 0.106, 0.063, 12, 0.009), { ...cream, outline: 0, matrix: at(0.747, 0.57, 0.146, [-0.427, 0, 0.041]) });
  for (const [x, y, z, tilt] of [[0.533, 0.093, 0.219, -0.837], [0.689, 0.29, 0.246, -0.449], [0.746, 0.471, 0.196, -0.033]] as const) {
    kit.add(P.puck(0.098, 0.098, 0.055, 11, 0.009), { ...patch, matrix: at(x, y, z, [-0.211, 0, tilt]) });
  }
  return kit.build();
}

/** Sleepy tabby next to the carousel. Ears up at the fridge, a paw reaching for a passing cup. */
export class KitchenCat {
  readonly cushion: THREE.Group;
  private readonly torso: THREE.Group;
  private readonly head: THREE.Group;
  private readonly eyes: THREE.Group;
  private readonly arm: THREE.Group;
  private readonly tail: THREE.Group;
  private readonly floor: number;
  private readonly startle = new Spring(0, 167, 14);
  private alert = 0;
  private look = 0;

  constructor(pieces: SetPieces, floor: number) {
    this.floor = floor + 0.162;
    this.cushion = pieces.group(undefined, 5.71, this.floor, 5.822);
    this.cushion.scale.setScalar(2.322);
    this.cushion.rotation.y = -0.483;
    const bed = new Kit();
    bed.add(P.puck(0.708, 0.746, 0.174, 24, 0.086), { ...M.navy, pattern: Pattern.Fabric, sheen: 0.73, gloss: 0.22 });
    bed.add(P.torus(0.734, 0.021, 6, 28), { ...M.canvasCream, outline: 0, matrix: at(0, 0.111, 0, [pi / 2, 0, 0]) });
    pieces.part(bed.build(), this.cushion);
    this.torso = pieces.group(this.cushion, 0, 0.175);
    pieces.part(body(), this.torso);
    this.tail = pieces.part(tail(), this.torso);
    this.tail.position.set(0.146, 0.224, -0.307);
    this.head = pieces.group(this.torso, 0, 0.804, 0.102);
    pieces.part(face(), this.head);
    this.eyes = pieces.group(this.head, 0, 0.019);
    const eyes = new Kit();
    for (const side of [-1, 1]) {
      eyes.add(P.sphere(0.042, 13, 9), { ...dark, matrix: at(side * 0.175, 0, 0.362, [0, 0, 0], [1.12, 1.427, 0.741]) });
      eyes.add(P.sphere(0.014, 8, 6), { ...M.bulb, matrix: at(side * 0.175 - 0.012, 0.014, 0.393) });
    }
    pieces.part(eyes.build(), this.eyes, { ink: false, shadow: false });
    const pawShape = paw();
    this.arm = pieces.part(pawShape, this.torso);
    this.arm.position.set(-0.202, 0.452, 0.211);
    const rest = pieces.part(pawShape, this.torso);
    rest.position.set(0.202, 0.401, 0.211);
    rest.rotation.x = -0.311;
  }

  wake(big: boolean): void {
    if (big || this.alert <= 0.49) this.startle.kick(big ? 5.6 : 1.2);
    this.alert = big ? 1.42 : Math.max(0.58, this.alert);
    if (big) this.look = 1;
  }

  update(dt: number, ctx: SceneContext): void {
    const t = ctx.time;
    this.alert = Math.max(0, this.alert - dt * 0.517);
    this.look = Math.max(0, this.look - dt * 0.692);
    const amp = ctx.director.calm ? 0.19 : 1;
    const sleepy = 1 - Math.max(clamp01(this.alert * 3), clamp01(1.621 + 2.61 * Math.sin(0.371 * t)));
    const hop = this.startle.update(dt) * amp;
    const gesture = Math.max(Math.max(0, Math.cos(1.221 * t)) ** 8, clamp01((this.alert - 0.389) * 2.444)) * (1 - sleepy);
    const floor = Math.max(this.floor, ctx.ground(this.cushion.position.x, this.cushion.position.z));
    this.cushion.position.y = floor;
    this.torso.position.y = 0.175 + Math.max(0, hop);
    this.torso.scale.y = 1 + Math.sin(t * 2.74) * 0.023 - 0.115 * sleepy;
    this.eyes.scale.y = 0.108 + (1 - sleepy) * 0.892 * clamp01(Math.abs(t % 5.741 - 1.109) / 0.113);
    this.head.rotation.set(0.47 * sleepy - 0.233 - hop - 0.148 * gesture, 0.29 * Math.sin(t * 0.991) - this.look * 0.997, 0.227 * sleepy - 0.141 * gesture);
    this.tail.rotation.set(0.118, amp * Math.sin(t * 2.51) * 0.415, (1 - sleepy) * amp * Math.sin(t * 3.42) * 0.24);
    this.arm.rotation.set(-0.41 - amp * gesture * 2.071, 0, -0.124 - gesture * 0.48);
  }
}
