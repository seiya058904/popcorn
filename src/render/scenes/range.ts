import * as THREE from 'three';
import { at, Kit, M, P, Pattern, V, rod, type Paint } from '../machines/common.ts';
import { star } from '../geometry/insignia.ts';

// A repeating four-petal mark ties the range, the backsplash and the pot together.
const pi = Math.PI;
const gold = { ...M.brass, color: '#ffc861', outline: 0, emissive: 0.075 };
const enamel = { ...M.cream, pattern: Pattern.Glaze, gloss: 0.66, outline: 0 };
const fine = { ...gold, detail: 1 };
const facing: [number, number, number] = [pi / 2, 0, 0];

function petalMark(kit: Kit, base: THREE.Matrix4, paint: Paint): void {
  for (let i = 0; i < 4; ++i) {
    const a = i * pi * 0.5;
    kit.add(P.sphere(0.1, 8, 5), { ...paint, matrix: base.clone().multiply(at(Math.sin(a) * 0.156, Math.cos(a) * 0.156, 0, [0, 0, -a], [0.61, 1.1, 0.21])) });
  }
  kit.add(P.sphere(0.048, 8, 5), { ...fine, matrix: base });
}

/** Interrupted brass flame spreaders, porcelain igniters and inlaid scale on the steel grate. */
export function burnerInlay(kit: Kit, x: number, z: number): void {
  if (x === 0 && z === 0) {
    for (const r of [1.33, 1.367]) kit.add(P.torus(r, 0.008, 5, 72), { ...enamel, color: '#93d2bc', matrix: at(0, 0.004, 0, facing) });
    return;
  }
  const ring = (r: number, y: number, wire: number, paint: Paint) =>
    kit.add(P.torus(r, wire, 6, 48), { ...paint, outline: 0, matrix: at(x, y, z, facing) });
  ring(0.764, 0.037, 0.019, M.steel);
  ring(0.56, 0.044, 0.025, M.iron);
  ring(0.892, 0.006, 0.009, { ...enamel, color: '#9cdbc8' });
  ring(0.74, 0.279, 0.019, { ...M.steel, wear: 0.75 });
  ring(0.379, 0.101, 0.026, M.copper);
  ring(0.26, 0.133, 0.022, gold);
  kit.add(P.puck(0.253, 0.31, 0.038, 28, 0.013), { ...M.iron, pattern: Pattern.Perforated, color: '#424150', matrix: at(x, 0.11, z) });
  kit.add(P.puck(0.158, 0.163, 0.028, 24, 0.009), { ...M.steel, color: '#68718a', matrix: at(x, 0.148, z) });
  petalMark(kit, at(x, 0.175, z, [-pi / 2, 0, pi / 4], 0.46), fine);
  for (let i = 0; i < 24; ++i) {
    const a = i * pi / 12;
    const atR = (r: number, y: number) => at(x + Math.sin(a) * r, y, z + Math.cos(a) * r, [0, a, 0]);
    kit.add(P.box(0.046, 0.038, 0.08, 0.008, 1), { ...(i % 3 ? M.copper : gold), outline: 0, matrix: atR(0.35, 0.124) });
    if (i % 6 === 3) {
      kit.add(P.puck(0.036, 0.036, 0.021, 10, 0.005), { ...fine, matrix: atR(0.73, 0.281) });
      kit.add(P.slab(0.054, 0.012, 0.009), { ...M.iron, outline: 0, detail: 2, matrix: atR(0.73, 0.3) });
    }
    if (i <= 6 || i >= 18) kit.add(P.slab(i % 3 ? 0.018 : 0.036, 0.007, i % 3 ? 0.057 : 0.088), {
      ...enamel, color: i % 3 ? '#89b7ab' : '#ffd18a', detail: 1, matrix: atR(0.977, 0.004),
    });
  }
  kit.add(P.puck(0.04, 0.043, 0.136, 10, 0.007), { ...enamel, matrix: at(x - 0.479, 0.027, z) });
  rod(kit, V(x - 0.48, 0.131, z), V(x - 0.422, 0.179, z), 0.013, M.chrome, 5);
}

export function potInlay(kit: Kit): void {
  // Slope the dots to follow the tapered pot wall, away from the existing speed lines.
  for (const [r, y] of [[1.229, 1.278], [1.206, 0.603]] as const) {
    kit.add(P.torus(r + 0.014, 0.009, 6, 80), { ...fine, matrix: at(0, y, 0, facing) });
  }
  for (const s of [-1, 1]) {
    const angle = 0.94 * s;
    const pivot = at(1.224 * Math.sin(angle), 0.821, 1.224 * Math.cos(angle), [0, angle, 0], 0.59);
    kit.add(star(4, 0.31), { ...gold, matrix: pivot.clone().multiply(at(0, 0, 0, [0, 0, 0], [0.17, 0.225, 0.12])) });
    for (const f of [-1, 1]) {
      kit.add(P.sphere(0.023, 8, 5), { ...gold, matrix: pivot.clone().multiply(at(0.23 * f, 0, -0.006, [0, 0, 0], 1.3)) });
    }
    for (let i = -2; i <= 2; ++i) {
      kit.add(P.torus(0.091, 0.0065, 5, 14), { ...fine, matrix: at(1.636 * s, 1.27, 0.053 * i) });
    }
  }
}

export function lidInlay(kit: Kit): void {
  for (const [r, y] of [[1.091, 0.175], [0.88, 0.294], [0.309, 0.421]] as const) {
    kit.add(P.torus(r, 0.016, 6, 62), { ...gold, matrix: at(0, y, 0, facing) });
  }
  for (let i = 1; i < 16; ++i) {
    const a = i * pi / 8;
    const pivot = at(0.663 * Math.cos(a), 0.355, -0.663 * Math.sin(a), [0, a, 0]).multiply(at(0, 0, 0, [-pi / 2, 0.19, 0]));
    if (i % 4 === 0) petalMark(kit, pivot.multiply(at(0, 0, 0, [0, 0, pi / 4], 0.633)), gold);
    else kit.add(P.sphere(0.033, 9, 6), { ...fine, matrix: pivot.multiply(at(0, 0, 0, [0, 0, 0], [1.58, 0.78, 0.49])) });
  }
  kit.add(P.puck(0.08, 0.085, 0.019, 16, 0.008), { ...gold, matrix: at(0, 0.75, 0) });
  kit.add(P.sphere(0.04, 10, 6), { ...M.red, outline: 0, matrix: at(0, 0.761, 0, [0, 0, 0], [1, 0.5, 1]) });
}

/** Cloth follows the curve of the worktop, with a turned hem and a woven gingham check.
 * The colour is baked into one grid, including the shadow in each fold. */
function towel(kit: Kit): void {
  const nx = 72;
  const ny = 62;
  const cloth = new THREE.PlaneGeometry(1.47, 1.35, nx, ny);
  const positions = cloth.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  const linen = new THREE.Color('#fff1d3');
  const tomato = new THREE.Color('#d73331');
  const temp = new THREE.Color();
  for (let i = 0; i < positions.count; ++i) {
    const u = (i % (nx + 1)) / nx;
    const v = Math.floor(i / (nx + 1)) / ny;
    const x = -3.12 + (u - 0.5) * 1.48;
    const d = v * 1.44 - 0.808 + 0.08 * (u - 0.5);
    const a = Math.min(pi / 2, Math.max(0, d / 0.175));
    const over = Math.max(0, d - a * 0.175);
    const pleat = 0.016 * Math.sin(29 * u + 1.2 * v) + 0.009 * Math.cos(13 * u - v);
    const radius = 0.185 + pleat * (1 + 2 * over) + (v > 0.965 ? 0.012 : 0);
    positions.setXYZ(i, x + 0.08 * v, -0.14 + radius * Math.cos(a) - over, 2.812 + Math.min(0, d) + radius * Math.sin(a) + over * 0.32);
    const col = Math.floor((u * 18 + 0.5)) % 2;
    const row = Math.floor((v * 16 + 0.5)) % 2;
    const piping = Math.min(u, 1 - u, v, 1 - v);
    temp.copy(linen).lerp(tomato, piping < 0.02 || (piping > 0.05 && piping < 0.074) ? 1 : (col + row) * 0.36);
    temp.multiplyScalar(0.9 + pleat * 4);
    temp.toArray(colors, i * 3);
  }
  cloth.computeVertexNormals();
  kit.add(cloth, {
    ...M.canvasCream, detail: 1, sheen: 0.55, outline: 0, colorFn: (_p, _n, out, i) => out.fromArray(colors, i * 3),
  });
}

export function ingredients(kit: Kit): void {
  towel(kit);
  const board = at(3.089, 0.005, 2.402, [0, 0.18, 0]);
  const place = (m: THREE.Matrix4) => board.clone().multiply(m);
  kit.add(P.box(1.392, 0.087, 0.748, 0.04, 3), { ...M.wood, color: '#d3975f', matrix: place(at(0, 0.045, 0)) });
  kit.add(P.box(0.489, 0.069, 0.29, 0.03, 2), { ...M.wood, color: '#c18049', matrix: place(at(0.855, 0.044, 0)) });
  kit.add(P.torus(0.062, 0.014, 5, 14), { ...gold, matrix: place(at(0.971, 0.076, 0, facing)) });
  kit.add(P.box(1.071, 0.013, 0.542, 0.006, 1), { ...M.cream, pattern: Pattern.Paper, matrix: place(at(-0.053, 0.098, -0.044, [0, -0.101, 0])) });
  const food = { color: '#ffe587', gloss: 0.34, soft: 0.86, outline: 0.21 };
  kit.add(P.box(0.574, 0.305, 0.365, 0.041, 3), { ...food, matrix: place(at(0.094, 0.258, -0.044)) });
  for (let i = 0; i < 3; ++i) {
    kit.add(P.box(0.061, 0.292, 0.352, 0.018, 2), { ...food, matrix: place(at(-0.241 - i * 0.097, 0.242, -0.044 + i * 0.017, [-0.01, 0, 0.122 * i])) });
  }
  // Soft curls left by the butter knife.
  for (const x of [-0.14, 0.065, 0.19]) {
    kit.add(P.torus(0.048, 0.021, 5, 12, 5.1), { ...food, detail: 1, matrix: place(at(x, 0.449, -0.077, [0.3, 0.45 + x, 0], [1, 1, 1.85])) });
  }
  kit.add(P.box(0.544, 0.03, 0.106, 0.014, 2), { ...M.cream, matrix: place(at(0.361, 0.122, 0.274, [0, -0.081, 0])) });
  kit.add(P.box(0.535, 0.017, 0.093, 0.008, 2), { ...M.steel, matrix: place(at(-0.134, 0.124, 0.235, [0, -0.081, 0])) });
  for (const x of [0.21, 0.516]) kit.add(P.sphere(0.02, 8, 6), { ...gold, matrix: place(at(x, 0.132, 0.25 + x * 0.084)) });

  // A silver scoop on the towel with a trail of spilled kernels.
  const spoon = at(-3.355, 0.149, 2.39, [0, 0.24, 0]);
  kit.add(P.lathe([[0, -0.076], [0.14, -0.06], [0.189, 0.012], [0.2, 0.091], [0.172, 0.09], [0.142, -0.026], [0, -0.051]], 24, 0.012, 2), { ...M.steel, detail: 1, matrix: spoon });
  rod(kit, V(-3.198, 0.149, 2.348), V(-2.824, 0.146, 2.25), 0.023, { ...M.brass, detail: 1 });
  kit.add(P.capsule(0.042, 0.373, 3, 12), { ...M.darkWood, detail: 1, matrix: at(-2.765, 0.137, 2.242, [0, 0.24, pi / 2]) });
  for (let i = 0; i < 12; ++i) {
    const a = i * 2.4;
    const r = 0.142 * Math.sqrt(i / 12);
    kit.add(P.sphere(0.051, 9, 6), { ...M.butter, detail: 1, outline: 0, matrix: at(-3.355 + r * Math.sin(a), 0.284 - 0.58 * r, 2.39 + r * Math.cos(a), [a, 0.5, a], [1, 1.12, 0.78]) });
  }
  for (const [x, z, a] of [[-2.14, 2.13, 2], [-1.91, 2.11, 0.6], [-2.052, 2.283, 4], [-1.62, 2.446, 5], [2.22, 1.28, 1.3], [2.36, 1.14, 1], [2.061, 1.042, 0.05], [1.69, -1.032, 0.87]] as const) {
    kit.add(P.sphere(0.055, 10, 7), { ...M.butter, outline: 0.35, matrix: at(x, 0.044, z, [0, a, 0], [1.09, 0.84, 1.42]) });
    kit.add(P.sphere(0.026, 7, 5), { ...M.cream, outline: 0, detail: 1, matrix: at(x + Math.sin(a) * 0.059, 0.053, z + Math.cos(a) * 0.059) });
  }
}

export function pantry(kit: Kit): void {
  // Continuous countertop past either edge of the cooker, also visible in the wide camera.
  for (const side of [-1, 1]) {
    kit.add(P.box(4.3, 0.34, 6.46, 0.061, 2), { ...M.wood, matrix: at(side * 9.359, -0.43, -0.31) });
    kit.add(P.box(4.21, 4.61, 6, 0.08, 2), { ...M.cream, matrix: at(side * 9.36, -2.878, -0.404) });
    for (let i = 0; i < 3; ++i) {
      const x = side * (7.86 + 0.825 * i);
      const h = 0.809 + i * 0.264;
      kit.add(P.puck(0.377, 0.38, h, 18, 0.073), { ...[M.red, M.cream, M.teal][i]!, matrix: at(x, -0.252, 0.33 - i * 1.11) });
      kit.add(P.puck(0.38, 0.32, 0.102, 18, 0.023), { ...M.wood, matrix: at(x, h - 0.26, 0.33 - i * 1.11) });
      kit.add(P.sphere(0.111, 12, 8), { ...M.brass, matrix: at(x, h - 0.167, 0.33 - i * 1.11) });
    }
  }
  // A narrow butcher-block ledge above the lid. The toasters face the camera here;
  // their trays pop out in front of the high shelf, in clear view of the player.
  kit.add(P.box(3.69, 0.106, 1.17, 0.046, 3), { ...M.wood, color: '#b9774b', matrix: at(2.628, 2.354, -2.946) });
  kit.add(P.box(3.65, 0.023, 0.018, 0.008, 1), { ...gold, matrix: at(2.628, 2.366, -2.365) });
  for (const x of [0.981, 4.311]) {
    kit.add(P.box(0.089, 0.48, 0.076, 0.023, 2), { ...M.navy, matrix: at(x, 2.08, -3.478) });
    rod(kit, V(x, 1.877, -3.492), V(x, 2.304, -2.436), 0.032, gold);
    kit.add(P.sphere(0.042, 9, 5), { ...gold, matrix: at(x, 2.354, -2.36) });
  }
  for (let col = -11; col <= 11; ++col) {
    const x = col * 0.795;
    if (col >= -7 && col <= -3) continue;
    for (const row of [2, 4, 6]) {
      if ((col + row / 2) % 2 !== 0 || (row === 4 && col < 1 && col > -3)) continue;
      const y = 0.45 + row * 0.795;
      petalMark(kit, at(x, y, -3.519, [0, 0, pi / 4], 0.79), { ...enamel, color: '#649c99', detail: 1 });
    }
    for (const y of [1.386, 1.461]) kit.add(P.slab(0.715, 0.022, 0.012), { ...enamel, color: '#96bfad', detail: 1, matrix: at(x, y, -3.535) });
  }
  // Copper rail with the oven mitt, a ladle and slotted spatula. Silhouettes read from
  // the wide camera, with stitching and punched openings saved for the close view.
  rod(kit, V(-1.997, 2.443, -3.249), V(0.441, 2.443, -3.249), 0.027, M.copper);
  for (const x of [-1.988, 0.427]) {
    kit.add(P.sphere(0.056, 10, 6), { ...gold, matrix: at(x, 2.443, -3.249) });
    rod(kit, V(x, 2.443, -3.256), V(x, 2.443, -3.567), 0.03, M.brass);
  }
  for (const x of [-1.646, -1.041, -0.608]) {
    kit.add(P.torus(0.093, 0.017, 5, 14), { ...gold, matrix: at(x, 2.393, -3.258, [0, 1.47, 0]) });
  }
  const mitt = at(-1.646, 2.069, -3.231, [0.048, 0.145, -0.189]);
  kit.add(P.box(0.359, 0.475, 0.15, 0.071, 3), { ...M.canvasRed, pattern: Pattern.Tread, sheen: 0.8, matrix: mitt });
  kit.add(P.sphere(0.174, 14, 8), { ...M.canvasRed, sheen: 0.8, outline: 0, matrix: mitt.clone().multiply(at(0, -0.161, 0, [0, 0, 0], [1, 0.88, 0.439])) });
  kit.add(P.capsule(0.071, 0.169, 4, 9), { ...M.canvasRed, matrix: mitt.clone().multiply(at(0.189, -0.066, -0.01, [0, 0, 0.391])) });
  kit.add(P.box(0.395, 0.104, 0.186, 0.04, 2), { ...M.canvasCream, matrix: mitt.clone().multiply(at(0, 0.208, 0)) });
  petalMark(kit, mitt.clone().multiply(at(0, -0.016, 0.079, [0, 0, pi / 4], 0.421)), { ...M.canvasCream, outline: 0 });
  for (const x of [-1.041, -0.608]) {
    kit.add(P.capsule(0.043, 0.223, 3, 10), { ...M.wood, matrix: at(x, 2.194, -3.203) });
    rod(kit, V(x, 2.075, -3.203), V(x, 1.782, -3.203), 0.018, M.steel);
    kit.add(P.puck(0.046, 0.045, 0.053, 12, 0.009), { ...gold, matrix: at(x, 2.036, -3.203) });
  }
  kit.add(P.sphere(0.14, 15, 9), { ...M.copper, matrix: at(-1.041, 1.651, -3.203, [0.45, 0, 0], [1, 1.043, 0.6]) });
  kit.add(P.torus(0.135, 0.012, 5, 16), { ...gold, matrix: at(-1.041, 1.651, -3.195, [0.45, 0, 0]) });
  kit.add(P.box(0.211, 0.29, 0.032, 0.015, 2), { ...M.chrome, matrix: at(-0.608, 1.683, -3.184, [-0.16, 0, 0]) });
  for (const x of [-0.656, -0.608, -0.56]) kit.add(P.box(0.023, 0.168, 0.01, 0.004, 1), { ...M.iron, outline: 0, matrix: at(x, 1.675, -3.166, [-0.16, 0, 0]) });

  // A real row of silhouettes through the window, low enough to keep the moon in view.
  for (let i = 0; i < 9; ++i) {
    const x = -5.37 + 0.355 * i;
    const h = 0.507 + 0.14 * Math.cos(i * 2.7);
    const brick = { ...M.navy, gloss: 0.13, coat: 0, color: i % 2 ? '#503364' : '#684073', outline: 0, detail: 1 };
    kit.add(P.slab(0.355, h, 0.024), { ...brick, matrix: at(x, 2.24 + h / 2, -3.45) });
    kit.add(P.slab(0.246, 0.245, 0.023), { ...brick, matrix: at(x, 2.24 + h, -3.442, [0, 0, pi / 4]) });
    for (const s of [-1, 1]) kit.add(P.slab(0.061, 0.112, 0.017), { ...M.glow, detail: 1, matrix: at(x + 0.077 * s, 2.114 + h, -3.43) });
  }
}
