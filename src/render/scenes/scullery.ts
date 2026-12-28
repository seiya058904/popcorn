import * as THREE from 'three';
import { at, Kit, M, P, Pattern, puffs, V, rod } from '../machines/common.ts';
import { crest, star } from '../geometry/insignia.ts';
import type { SetPieces } from './pieces.ts';
import type { SceneContext } from './types.ts';

const icing = { ...M.cream, gloss: 0.82, pattern: Pattern.Glaze, outline: 0 };
const light = { ...icing, color: '#e9f8ff', emissive: 0.25 };
const cocoa = { ...M.darkWood, outline: 0 };

/** A hollow refrigerator. The liner steps behind the hinge, leaving room for the door bins. */
export function coldStore(kit: Kit, ground: number, paint: string): void {
  const shell = { ...M.teal, gloss: 0.85, color: paint };
  const x = -21;
  const y = ground + 6.7;
  kit.add(P.box(6.2, 12.8, 2.09, 0.72, 5), { ...shell, matrix: at(x, y, -15.255) });
  for (const s of [-1, 1]) {
    kit.add(P.box(0.574, 12.5, 3.825, 0.25, 3), { ...shell, matrix: at(x + 2.809 * s, y, -13.459) });
    kit.add(P.box(6.02, 0.628, 3.81, 0.275, 4), { ...shell, matrix: at(x, y + 6.057 * s, -13.455) });
    kit.add(P.box(0.15, 11.5, 2.247, 0.066, 1), { ...light, matrix: at(x + 2.5 * s, y, -13.041) });
    kit.add(P.box(0.12, 11.4, 0.24, 0.058, 1), { ...M.steel, matrix: at(x + 2.933 * s, y, -11.566) });
    kit.add(P.box(0.5, 0.4, 3.4, 0.08, 1), { ...M.chrome, matrix: at(x + s * 2.3, ground + 0.2, -13.9) });
  }
  kit.add(P.box(5.34, 11.82, 0.32, 0.13, 3), { ...light, color: '#b4d9e6', matrix: at(x, y, -14.19) });
  for (let i = 0; i < 6; ++i) {
    const shelf = ground + 1.072 + 1.934 * i;
    kit.add(P.box(5.061, 0.113, 1.97, 0.051, 2), { ...light, matrix: at(x, shelf, -13.098) });
    kit.add(P.box(5.014, 0.164, 0.085, 0.03, 1), { ...M.steel, matrix: at(x, shelf, -12.096) });
    kit.add(P.box(4.63, 0.052, 0.252, 0.021, 1), { ...M.bulb, color: '#ccefff', emissive: 0.53, matrix: at(x, shelf + 1.842, -12.465) });
    if (i === 0 || i === 4) {
      kit.add(P.box(4.695, 1.38, 1.84, 0.154, 3), { ...light, color: '#92c9da', matrix: at(x, shelf + 0.789, -13.075) });
      kit.add(P.box(1.47, 0.18, 0.135, 0.061, 2), { ...M.chrome, matrix: at(x, shelf + 0.991, -12.13) });
      const snow = star(6, 0.32);
      kit.add(snow, { ...light, matrix: at(x, shelf + 0.547, -12.14, [0, 0, 0], 0.267) });
    } else if (i === 2) {
      for (let j = -2; j <= 2; ++j) {
        const place = (h: number) => at(x + j * 0.885, shelf + h, -12.686);
        kit.add(P.lathe([[0, 0], [0.33, 0], [0.34, 0.825], [0.185, 1.058], [0.185, 1.33], [0, 1.33]], 16, 0.063, 3), { ...light, matrix: place(0.076) });
        const fruit = [M.red, M.butter, M.teal, M.red, M.teal][j + 2]!;
        kit.add(P.puck(0.219, 0.219, 0.131, 16, 0.021), { ...fruit, matrix: place(1.402) });
        kit.add(P.puck(0.346, 0.346, 0.422, 18, 0.002), { ...fruit, pattern: Pattern.Paper, outline: 0, matrix: place(0.363) });
        kit.add(P.sphere(0.121, 9, 6), { ...M.cream, outline: 0, matrix: at(x + j * 0.885, shelf + 0.58, -12.356, [0, 0, 0], [1, 1, 0.35]) });
      }
    } else {
      // Keep the front row behind the door even on the first frame of its swing.
      kit.add(P.box(4.71, 0.532, 1.85, 0.141, 2), { ...(i === 3 ? M.red : M.teal), matrix: at(x, shelf + 0.343, -13.055) });
      puffs(kit, x, shelf + 0.741, -12.94, 2.094, 0.631, 19, 0.36, 37 + i);
      for (const s of [-1, 1]) puffs(kit, x + s * 1.47, shelf + 0.754, -12.751, 0.559, 0.22, 4, 0.313, 72 + i + s);
    }
  }
}

export function fridgeTrim(kit: Kit): void {
  for (const y of [-4.28, -1.74, 0.859, 3.752]) {
    kit.add(P.box(4.419, 0.639, 0.361, 0.088, 2), { ...light, matrix: at(2.9, y, -0.35) });
    kit.add(P.box(4.271, 0.081, 0.08, 0.024, 1), { ...M.chrome, matrix: at(2.9, y + 0.202, -0.496) });
  }
  for (const y of [-4.45, 0.835, 4.1]) kit.add(P.puck(0.145, 0.145, 0.62, 14, 0.041), { ...M.chrome, matrix: at(0.014, y, -0.031) });
  for (const y of [-0.28, 1.71]) rod(kit, V(5.1, y, 0.06), V(5.1, y, 0.424), 0.105, M.chrome);
  for (let i = 0; i < 4; ++i) {
    kit.add(P.slab(i % 3 === 0 ? 0.616 : 0.824, 0.051, 0.016), { ...cocoa, detail: 1, matrix: at(1.84, -0.912 - i * 0.186, 0.289, [0, 0, 0.05]) });
  }
  // The crescent and constellation are fridge magnets.
  kit.add(P.sphere(0.395, 16, 11), { ...M.butter, matrix: at(3.324, 0.7, 0.298, [0, 0, 0], [1, 1, 0.33]) });
  kit.add(P.sphere(0.34, 14, 10), { ...M.navy, matrix: at(3.468, 0.796, 0.349, [0, 0, 0], [1, 1, 0.31]) });
  for (let i = 0; i < 3; ++i) kit.add(star(5, 0.5), { ...[M.red, M.cream, M.butter][i]!, matrix: at(4.33 - i * 0.383, 1.55 + Math.sin(i * 2) * 0.215, 0.332, [0, 0, 0.16 - i], 0.235 - i * 0.032) });
  crest(kit, at(2.9, 2.334, 0.342, [0, 0, 0], 0.403));
}

const pi = Math.PI;
const facing: [number, number, number] = [pi / 2, 0, 0];
const gold = { ...M.brass, outline: 0, color: '#ffd179', emissive: 0.08 };

/** Silverware, berry jam and a stack of pancakes off-centre from the hero bowl.
 * The narrow rim is intentionally repeated on the tea ride and the lampshade. */
export function placeSetting(kit: Kit, ground: number): void {
  const plate = at(-3.479, 0.017, 1.018, [0, -0.384, 0]);
  const place = (m: THREE.Matrix4) => plate.clone().multiply(m);
  kit.add(P.lathe([[0, 0], [0.65, 0], [1.08, 0.107], [1.12, 0.18], [0.945, 0.19], [0.691, 0.12], [0, 0.12]], 42, 0.042, 2), { ...icing, matrix: plate });
  kit.add(P.torus(1.043, 0.023, 6, 36), { ...gold, matrix: place(at(0, 0.189, 0, facing)) });
  kit.add(P.torus(0.865, 0.031, 6, 36), { ...M.teal, outline: 0, matrix: place(at(0, 0.172, 0, facing)) });
  for (let i = 0; i < 3; ++i) {
    const y = 0.12 + i * 0.172;
    kit.add(P.puck(0.751, 0.754, 0.174, 24, 0.075), {
      color: '#ffd07c', gloss: 0.24, soft: 0.72, outline: 0.24, pattern: Pattern.Paper, matrix: place(at(i * 0.028 - 0.013, y, Math.sin(i * 4.8) * 0.052)),
      colorFn: (p, n, out) => {
        if (n.y > 0.49) out.set('#db8742');
        else out.multiplyScalar(0.931 + 0.051 * Math.sin(p.x * 14 + p.z * 8));
      },
    });
  }
  const jam = { ...M.deepRed, color: '#ce3924', gloss: 0.96, coat: 0.62, outline: 0 };
  kit.add(P.sphere(0.603, 24, 10), { ...jam, matrix: place(at(0.032, 0.632, 0.089, [0, 0, 0], [1, 0.096, 1])) });
  for (const a of [0.066, 1.02, -1.96]) {
    const point = (r: number, y: number) => V(0.042 + r * Math.sin(a), y, 0.029 + r * Math.cos(a)).applyMatrix4(plate);
    const end = point(0.741, 0.378 + 0.08 * Math.cos(4 * a));
    kit.add(P.tube([point(0.495, 0.645), point(0.704, 0.616), point(0.759, 0.553), end], 0.061, 12, 7), jam);
    kit.add(P.sphere(0.081, 10, 7), { ...jam, matrix: at(end.x, end.y, end.z) });
  }
  kit.add(P.box(0.373, 0.111, 0.329, 0.048, 2), { ...M.butter, color: '#ffe38a', matrix: place(at(-0.093, 0.738, -0.021, [0.05, -0.276, 0.082])) });
  for (const [x, y, z] of [[0.243, 0.729, 0.172], [0.423, 0.704, -0.121], [0.319, 0.868, -0.028], [-0.387, 0.687, -0.186]] as const) {
    kit.add(P.sphere(0.121, 12, 9), { ...M.navy, gloss: 0.32, soft: 0.32, matrix: place(at(x, y, z)) });
    kit.add(star(5, 0.423), { ...M.dark, detail: 1, matrix: place(at(x, y + 0.119, z, [-pi / 2, 0, 0], 0.046)) });
  }
  const v = V(0, 0, 0);
  const spoon = at(-2.145, 0.19, 2.856, [0, -0.23, 0]);
  kit.add(P.lathe([[0, -0.082], [0.223, -0.044], [0.321, 0.136], [0.305, 0.14], [0.189, 0], [0, -0.03]], 22, 0.025, 2), { ...M.steel, matrix: spoon.clone().multiply(at(0, 0, 0, [0, 0, -0.241], [1.34, 1, 1])) });
  rod(kit, V(0.385, 0.025, 0).applyMatrix4(spoon), V(1.829, -0.076, 0).applyMatrix4(spoon), 0.06, M.brass);
  kit.add(P.sphere(0.122, 14, 8), { ...M.red, matrix: spoon.clone().multiply(at(1.726, -0.066, 0, [0, 0, 0], [3.71, 0.591, 1])) });
  puffs(kit, -2.17, 0.281, 2.855, 0.1, 0.08, 2, 0.124);
  // An embroidered border conceals the seam between the rug bands.
  const cloth = { ...M.canvasCream, outline: 0, detail: 1 };
  for (const r of [6.923, 7.247, 9.891]) kit.add(P.torus(r, 0.047, 4, 94), { ...cloth, matrix: at(0, ground + 0.092, 1, facing) });
  const diamond = star(4, 0.368);
  for (let i = 0; i < 56; ++i) {
    const a = i * pi / 28;
    v.set(Math.sin(a) * 8.714, ground + 0.099, 1 + Math.cos(a) * 8.714);
    kit.add(diamond, { ...cloth, color: i % 2 ? '#e7a860' : '#ffe4b6', matrix: at(v.x, v.y, v.z, [-pi / 2, 0, a], [0.16, i % 2 ? 0.288 : 0.554, 0.021]) });
  }
  for (let i = 0; i < 32; ++i) {
    const a = i * pi / 16;
    const place = at(Math.sin(a) * 5.103, -0.412, Math.cos(a) * 5.103, [0, a, 0]);
    kit.add(P.torus(0.318, 0.037, 5, 16, pi), { ...(i % 2 ? M.canvasCream : M.canvasRed), outline: 0, matrix: place.clone().multiply(at(0, -0.01, 0.036, [0, 0, pi])) });
    kit.add(P.sphere(0.093, 10, 7), { ...gold, matrix: place.clone().multiply(at(0, -0.034, 0.068)) });
  }
}

export function lampshadeTrim(kit: Kit): void {
  for (const [r, y] of [[2.342, -7.845], [1.926, -7.509], [0.624, -6.665]] as const) kit.add(P.torus(r, 0.041, 7, 48), { ...gold, matrix: at(0, y, 0, facing) });
  kit.add(P.puck(0.471, 0.385, 0.456, 20, 0.072), { ...M.brass, pattern: Pattern.Knurl, matrix: at(0, -6.604, 0) });
  kit.add(P.puck(0.216, 0.185, 0.229, 16, 0.042), { ...M.navy, matrix: at(0, -6.188, 0) });
  const glint = star(4, 0.369);
  for (let i = 0; i < 28; ++i) {
    const a = i * pi / 14;
    const pivot = at(2.176 * Math.sin(a), -7.651, 2.176 * Math.cos(a), [0, a, 0]);
    kit.add(glint, { ...icing, emissive: 0.42, matrix: pivot.multiply(at(0, 0, 0, [0.974, 0, 0], 0.14)) });
  }
}

/** A small fairground hidden in the table pedestal. Each cup climbs a cam as it
 * revolves, and the crank stores an impulse from each pop. */
export function teaRide(pieces: SetPieces): { turn(strength: number): void; update(dt: number, ctx: SceneContext): void } {
  const platform = pieces.group();
  const base = new Kit();
  base.add(P.lathe([[0.725, -4.529], [2.98, -4.526], [3.29, -4.284], [3.247, -3.92], [3.154, -3.815], [0.69, -3.815]], 48, 0.092, 3), M.teal);
  for (const [r, y] of [[3.27, -4.274], [3.19, -3.857], [2.946, -3.802], [1.531, -3.802], [3.517, -0.625]] as const) base.add(P.torus(r, 0.051, 6, 48), { ...gold, matrix: at(0, y, 0, facing) });
  base.add(P.puck(3.501, 3.731, 0.37, 58, 0.071), { ...M.red, matrix: at(0, -0.731, 0) });
  for (let n = 0; n < 32; ++n) {
    const a = n * pi / 16;
    const point = (r: number, h: number) => at(r * Math.sin(a), h, r * Math.cos(a), [0, a, 0]);
    base.add(P.sphere(0.086, 8, 6), { ...M.glow, emissive: 0.375, matrix: point(3.26, -4.077) });
    if (n % 2) base.add(P.sphere(0.11, 8, 6), { ...M.glow, emissive: 0.56, matrix: point(3.551, -0.664) });
    base.add(P.puck(0.048, 0.076, 0.287, 6, 0.012), { ...gold, detail: 1, matrix: point(3.222, -4.53) });
  }
  // The twist on each spindle follows the actual rotation of the platform.
  const cups: THREE.Group[] = [];
  for (let i = 0; i < 5; ++i) {
    const a = i * pi * 0.4;
    const x = Math.sin(a) * 2.227;
    const z = Math.cos(a) * 2.227;
    base.add(P.puck(0.062, 0.062, 3.29, 12, 0.013), { ...gold, matrix: at(x, -3.88, z) });
    const turn = new Kit();
    const body = [M.red, M.butter, M.cream, M.teal, M.navy][i]!;
    turn.add(P.lathe([[0, 0], [0.476, 0], [0.523, 0.154], [0.739, 0.42], [0.78, 0.93], [0.637, 0.919], [0.551, 0.319], [0, 0.299]], 28, 0.055, 2), { ...body, pattern: Pattern.Glaze, gloss: 0.87 });
    turn.add(P.torus(0.29, 0.075, 7, 17), { ...body, matrix: at(0.796, 0.556, 0) });
    turn.add(P.torus(0.725, 0.056, 7, 24), { ...gold, matrix: at(0, 0.915, 0, facing) });
    turn.add(P.torus(0.469, 0.043, 5, 22), { ...gold, matrix: at(0, 0.053, 0, facing) });
    turn.add(P.puck(0.627, 0.661, 0.398, 20, 0.031), { ...cocoa, gloss: 0.91, matrix: at(0, 0.389, 0) });
    puffs(turn, 0, 0.834, 0, 0.391, 0.357, 6, 0.22, 153 + i);
    for (const s of [-1, 1]) {
      turn.add(star(5, 0.456), { ...(i === 2 ? M.red : icing), outline: 0, matrix: at(0, 0.568, s * 0.751, [0.08, s === 1 ? 0 : pi, 0], 0.23) });
    }
    const cup = pieces.part(turn.build(), platform);
    cup.position.set(x, -3.486, z);
    cup.rotation.y = a;
    cups.push(cup);
  }
  pieces.part(base.build(), platform);
  let torque = 0;
  return {
    turn(strength: number) { torque = Math.min(0.99, torque + 0.194 * Math.min(1.5, strength)); },
    update(dt, ctx) {
      torque *= Math.exp(-1.33 * dt);
      platform.rotation.y += dt * (0.264 + 0.146 * ctx.intensity + torque) * (ctx.director.calm ? 0.23 : 1);
      for (let i = 0; i < 5; ++i) {
        const a = i * pi * 0.4;
        const b = a + platform.rotation.y;
        cups[i]!.position.y = -3.126 + 0.48 * Math.sin(b * 2 + i * 0.19);
        cups[i]!.rotation.y = a + 0.51 * Math.sin(b * 3);
      }
    },
  };
}

/** A triptych on the wall: the cob, the cherry, the moon. */
export function kitchenPrints(kit: Kit): void {
  const paper = { ...M.canvasCream, pattern: Pattern.Paper, outline: 0, detail: 1 };
  const leaf = { ...paper, color: '#218662' };
  const brown = { ...paper, color: '#62402d' };
  const ink = (x: number, y: number, w: number, h: number, a: number, color: string, layer = 0) =>
    kit.add(P.sphere(1, 10, 6), { ...paper, color, matrix: at(x, y, -16.993 + layer * 0.013, [0, 0, a], [w, h, 0.012]) });
  ink(-13.4, 10.23, 0.525, 1.094, -0.228, '#ffca56');
  for (let i = 0; i < 4; ++i) {
    const y = 9.884 + 0.289 * i;
    for (const side of [-1, 0, 1]) ink(-13.4 + 0.232 * (y - 10.23) + side * 0.265, y, 0.096, 0.099, -0.242, '#fff1b0', 1);
  }
  ink(-13.916, 9.989, 0.231, 0.83, 0.548, '#358f59', 2);
  ink(-13.012, 9.66, 0.28, 0.832, -0.875, '#218662', 2);
  // Stems and a folded leaf above the cherry pair.
  ink(-9.51, 10.604, 0.437, 0.481, 0.33, '#ad2043');
  ink(-10.56, 10.486, 0.513, 0.527, -0.133, '#e83441');
  for (const s of [-1, 1]) {
    rod(kit, V(-10 + s * 0.492, 10.863, -16.963), V(-9.881, 11.557, -16.968), 0.037, brown, 5);
    ink(-10.143 + s * 0.481, 10.625 + s * 0.062, 0.077, 0.095, -0.432, '#ffe8b0', 1);
  }
  ink(-9.584, 11.486, 0.369, 0.151, -0.382, leaf.color);
  ink(-6.463, 9.98, 0.564, 0.574, 0, '#c9b6ff');
  for (const [x, y, r] of [[-6.57, 10.1, 0.223], [-5.941, 9.61, 0.126], [-7.149, 10.642, 0.136]] as const) {
    kit.add(star(5, 0.46), { ...paper, matrix: at(x, y, -16.959, [0, 0, 0.21], [r, r, 0.03]) });
  }

  // Labels, brass lids, and a row of mugs on the long shelf.
  for (const [x, r] of [[-10, 0.5], [-8.7, 0.68], [-7.3, 0.42], [-4.2, 0.6], [-2.9, 0.46]] as const) {
    const y = 5.18 + r * 1.853;
    kit.add(P.puck(0.731 * r, 0.752 * r, 0.155, 18, 0.032), { ...gold, matrix: at(x, y, -16.4) });
    kit.add(P.sphere(0.123, 10, 6), { ...cocoa, matrix: at(x, y + 0.166, -16.4) });
    kit.add(P.slab(1.117 * r, 0.754 * r, 0.035), { ...paper, matrix: at(x, 5.18 + 0.831 * r, -16.4 + r) });
    kit.add(star(4, 0.42), { ...M.red, outline: 0, matrix: at(x, 5.18 + 0.831 * r, -16.36 + r, [0, 0, 0], 0.272 * r) });
  }
  for (let i = 0; i < 3; ++i) {
    for (const h of [5.398, 6.256]) kit.add(P.slab(0.341, 0.066, 0.063), { ...gold, matrix: at(-6.25 + i * 0.46, h - i * 0.089, -15.891) });
  }

  // The hooks on the underside start level, with the individual loops swinging outwards.
  for (let i = 0; i < 5; ++i) {
    const x = -9.624 + i * 1.521;
    const mug = [M.red, M.cream, M.teal, M.butter, M.navy][i]!;
    const m = at(x, 4.296, -16.213, [0, i * 0.176, -0.244]);
    rod(kit, V(x - 0.437, 4.896, -16.229), V(x - 0.437, 4.314, -16.213), 0.042, gold);
    kit.add(P.torus(0.21, 0.051, 6, 15), { ...mug, matrix: m.clone().multiply(at(-0.39, -0.106, 0)) });
    kit.add(P.lathe([[0, -0.551], [0.319, -0.551], [0.397, 0.23], [0.342, 0.23], [0.281, -0.454], [0, -0.454]], 16, 0.042, 2), { ...mug, matrix: m });
    kit.add(P.torus(0.373, 0.028, 5, 16), { ...gold, matrix: m.clone().multiply(at(0, 0.223, 0, facing)) });
    kit.add(star(5, 0.5), { ...(i === 1 ? M.red : paper), outline: 0, matrix: m.clone().multiply(at(0, -0.179, 0.371, [0, 0, 0.21], 0.191)) });
  }

  // Roofline through the sill, behind the pleats. The setting sun sinks into the houses.
  for (let i = 0; i < 8; ++i) {
    const x = 6.344 + i * 1.044;
    const h = 0.636 + 0.223 * Math.sin(i * 2.618);
    const wall = { ...paper, color: i % 2 ? '#93617e' : '#825877' };
    kit.add(P.slab(1.01, h, 0.024), { ...wall, matrix: at(x, 3.352 + h / 2, -17.042) });
    kit.add(P.prism(0.035, 0.413, 1.045), { ...wall, matrix: at(x, 3.352 + h, -17.042, [0, pi / 2, 0]) });
    for (const s of [-1, 1]) kit.add(P.slab(0.19, 0.223, 0.016), { ...M.bulb, emissive: 0.46, detail: 1, matrix: at(x + 0.25 * s, 3.106 + h, -17.021) });
  }
}
