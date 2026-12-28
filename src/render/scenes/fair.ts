import * as THREE from 'three';
import { Spring } from '../../motion/ease.ts';
import { Kit, M, P, at, V, rod, type Paint } from '../machines/common.ts';
import { star } from '../geometry/insignia.ts';
import type { SceneContext } from './types.ts';
import type { SetPieces } from './pieces.ts';

export const FAIR = { x: 39.7, z: -26.1, y: 15.4, radius: 11 };
const pi = Math.PI;
const gold = { ...M.brass, color: '#ffc44a', emissive: 0.1, outline: 0 };
const livery = [M.red, M.butter, M.teal, M.navy];
const flat: [number, number, number] = [pi / 2, 0, 0];

function cabin(color: Paint, light: number, pair: boolean): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.puck(1.084, 1.42, 0.922, 18, 0.131), { ...color, matrix: at(0, -2.459, 0) });
  for (const [radius, y] of [[1.156, -2.293], [1.399, -1.582], [1.54, -0.351]] as const) {
    kit.add(P.torus(radius, 0.053, 6, 19), { ...gold, matrix: at(0, y, 0, flat) });
  }
  for (const s of [-1, 1]) {
    for (const z of [-1, 1]) rod(kit, V(1.102 * s, -1.622, 0.749 * z), V(1.131 * s, -0.289, 0.751 * z), 0.052, M.cream);
    kit.add(P.sphere(0.181, 8, 6), { ...M.glow, light, matrix: at(s * 0.571, -1.944, 1.141) });
  }
  kit.add(P.lathe([[0, -0.379], [1.572, -0.379], [1.562, -0.277], [0.569, 0.198], [0, 0.211]], 22, 0.084, 2), color);
  kit.add(P.sphere(0.246, 10, 7), { ...gold, matrix: at(0, 0.179, 0) });
  kit.add(star(5, 0.488), { ...gold, matrix: at(0, -1.952, 1.289, [0.279, 0, 0], 0.343) });
  // Round-headed passengers, on the same pivot as their cabin.
  for (let i = 0; i < (pair ? 2 : 1); ++i) {
    const x = pair ? i * 0.953 - 0.477 : 0;
    kit.add(P.sphere(0.427, 10, 7), { ...M.cream, color: i ? '#b46743' : '#f8bd89', matrix: at(x, -1.127, 0.413) });
    kit.add(P.sphere(0.45, 10, 7), { ...M.navy, matrix: at(x, -0.866, 0.358, [0, 0, 0], [1.049, 0.561, 1]) });
    for (const s of [-1, 1]) kit.add(P.sphere(0.064, 6, 4), { ...M.dark, detail: 1, matrix: at(x + 0.154 * s, -1.129, 0.811) });
  }
  return kit.build();
}

export function fairPavilion(kit: Kit, light: number): void {
  const { x, y, z } = FAIR;
  for (const d of [-1, 1]) for (const side of [-1, 1]) {
    const foot = V(x + side * 5.91, 0.222, z + d * 3.52);
    rod(kit, foot, V(x, y, z + d * 2.146), 0.36, M.cream);
    kit.add(P.box(1.617, 2.118, 1.67, 0.169, 2), { ...M.red, matrix: at(foot.x, 1.089, foot.z) });
    kit.add(P.box(1.946, 0.349, 1.87, 0.081, 1), { ...gold, matrix: at(foot.x, 2.108, foot.z) });
    kit.add(P.sphere(0.391, 8, 6), { ...M.bulb, light, matrix: at(foot.x, 1.285, foot.z + 0.805) });
  }
  // Ticket kiosk out in front, with a deeply scalloped canopy.
  const K = at(x, 0, z + 5.61, [0, -0.371, 0]);
  const pose = (m: THREE.Matrix4) => K.clone().multiply(m);
  kit.add(P.puck(2.37, 2.356, 2.206, 16, 0.14), { ...M.teal, matrix: K });
  kit.add(P.puck(1.99, 1.988, 3.061, 16, 0.086), { ...M.windowPane, matrix: pose(at(0, 2.169, 0)) });
  for (let i = 0; i < 10; ++i) {
    const a = i * pi / 5;
    const dx = Math.cos(a), dz = Math.sin(a);
    kit.add(P.puck(0.114, 0.126, 3.1, 7), { ...M.cream, matrix: pose(at(dx * 2.076, 2.137, dz * 2.076)) });
    kit.add(P.sphere(1.013, 10, 6), { ...(i % 2 ? M.red : M.cream), matrix: pose(at(2.279 * dx, 5.172, 2.279 * dz, [0, -a, 0], [0.79, 0.657, 0.912])) });
  }
  kit.add(P.puck(3.027, 0.614, 1.692, 20, 0.082), { ...M.red, matrix: pose(at(0, 5.146, 0)) });
  kit.add(P.sphere(0.469, 11, 8), { ...M.glow, light, matrix: pose(at(0, 6.847, 0)) });
  kit.add(P.torus(2.316, 0.161, 6, 23), { ...gold, matrix: pose(at(0, 2.212, 0, flat)) });
}

export function fairRide(pieces: SetPieces, rim: THREE.BufferGeometry, light: number): (dt: number, ctx: SceneContext) => void {
  const wheel = pieces.group(undefined, FAIR.x, FAIR.y, FAIR.z);
  pieces.part(rim, wheel);
  const cars = livery.map((paint, i) => cabin(paint, light, i % 2 === 0));
  const gondolas: THREE.Group[] = [];
  for (let i = 0; i < 8; ++i) {
    const a = i * pi / 4;
    const pose = pieces.group(wheel, FAIR.radius * Math.cos(a), FAIR.radius * Math.sin(a), 0);
    pieces.part(cars[i % cars.length]!, pose);
    gondolas.push(pose);
  }
  let turn = 0;
  return (dt, ctx) => {
    const amp = ctx.director.calm ? 0.33 : 1;
    turn += dt * 0.159 * amp;
    wheel.rotation.z = turn;
    for (let i = 0; i < gondolas.length; ++i) {
      gondolas[i]!.rotation.z = -turn + 0.059 * amp * Math.sin(ctx.time * 1.831 + i * 1.62);
    }
  };
}

/** A little striking clock. Both hands share a single train of gears. Tapping it
 * advances one hour over three strokes and sends the bell into a decaying swing. */
export function carillon(pieces: SetPieces): { strike(): void; update(dt: number, ctx: SceneContext): void } {
  const pendulum = new Spring(0, 65, 3.42);
  const needle = (length: number, width: number, face: number) => {
    const kit = new Kit();
    kit.add(P.box(width, length + 0.386, 0.121, 0.049, 2), { ...M.navy, matrix: at(0, length * 0.5 - 0.193, 0) });
    kit.add(star(4, 0.411), { ...M.navy, matrix: at(0, length - 0.149, 0, [0, 0, 0], [width * 1.182, 0.427, 0.271]) });
    const hand = pieces.part(kit.build());
    hand.position.set(20, 23, face);
    return hand;
  };
  const minute = needle(1.918, 0.155, -35.868);
  const hour = needle(1.246, 0.255, -35.697);
  const bell = new Kit();
  bell.add(P.lathe([[0, -2.58], [1.318, -2.638], [1.292, -2.472], [0.994, -2.309], [0.843, -1.256], [0.521, -0.93], [0.227, -0.819], [0.172, -0.133], [0, -0.093]], 26, 0.096, 3), M.brass);
  bell.add(P.torus(1.087, 0.067, 6, 22), { ...M.copper, matrix: at(0, -2.377, 0, flat) });
  bell.add(P.sphere(0.325, 12, 7), { ...M.iron, matrix: at(0, -2.69, 0) });
  const pivot = pieces.group(undefined, 20, 5.695, -35.397);
  pieces.part(bell.build(), pivot);
  let angle = 0.726;
  let advance = 0;
  return {
    strike() {
      pendulum.kick(5.805);
      advance += 2 * pi / 3;
    },
    update(dt, ctx) {
      const pulse = advance * (1 - Math.exp(-dt * (ctx.director.calm ? 3.561 : 8.626)));
      advance -= pulse;
      angle += dt * pi / 24 + pulse;
      minute.rotation.z = -angle;
      hour.rotation.z = 1.176 - angle / 12;
      pivot.rotation.z = (pendulum.update(dt) + Math.sin(ctx.time * 2.911) * 0.074) * (ctx.director.calm ? 0.25 : 1);
    },
  };
}

export function belfry(kit: Kit): void {
  kit.add(P.box(3.911, 3.903, 0.497, 0.234, 2), { ...M.navy, matrix: at(20, 4.212, -36.399) });
  kit.add(P.torus(1.147, 0.098, 6, 24), { ...M.brass, matrix: at(20, 4.237, -36.14) });
  kit.add(P.box(4.323, 0.421, 2.31, 0.163, 2), { ...M.darkWood, matrix: at(20, 5.839, -35.461) });
  kit.add(P.box(4.679, 0.131, 2.459, 0.059, 2), { ...M.brass, matrix: at(20, 6.063, -35.459) });
  for (const s of [-1, 1]) kit.add(P.capsule(0.146, 4.633, 4, 8), { ...M.cream, matrix: at(20 + s * 1.907, 3.337, -35.499) });
  kit.add(P.sphere(0.263, 10, 8), { ...M.brass, matrix: at(20, 23, -35.604) });
  // Inset lancet windows on the two sides, visible when orbiting the diorama.
  for (const side of [-1, 1]) for (let n = -1; n <= 1; ++n) {
    kit.add(P.capsule(0.648, 5.8, 4, 8), {
      ...M.navy, matrix: at(20 + side * 3.496, 12.461, -40 + n * 1.952, [0, 0, 0], [0.421, 1, 1]),
    });
    kit.add(P.capsule(0.433, 5.23, 4, 8), {
      ...M.windowPane, matrix: at(20 + side * 3.694, 12.461, -40 + n * 1.952, [0, 0, 0], [0.39, 1, 1]),
    });
  }
  for (const s of [-1, 1]) for (const t of [-1, 1]) {
    const x = 20 + 3.752 * s;
    const z = -40 + 3.752 * t;
    kit.add(P.puck(0.374, 0.128, 2.449, 7, 0.07), { ...M.brass, matrix: at(x, 29.85, z) });
    kit.add(P.sphere(0.282, 9, 6), { ...M.glow, emissive: 0.56, matrix: at(x, 32.36, z) });
  }
}
