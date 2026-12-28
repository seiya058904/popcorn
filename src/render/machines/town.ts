import * as THREE from 'three';
import { star } from '../geometry/insignia.ts';
import { SIGN_TEXT } from '../../content/signs.ts';
import { at, cycleOf, glassCase, HIDDEN, Kit, M, P, paint, Pattern, puffs, putIf, putLocal, rod, smooth, V, windUp, type UnitDef } from './common.ts';
import { CINEMA_TOP } from './entrances.ts';

const TRUCK_WHEEL_RADIUS = 0.46;
const truckFrame = new THREE.Matrix4();

/** A tapered striped cup with separate panels, so the print stays sharp along the folds. */
function serving(kit: Kit, x: number, y: number, z: number): void {
  for (let j = 0; j < 12; j++) {
    const angle = j * Math.PI / 6;
    const panel = new THREE.LatheGeometry([new THREE.Vector2(0.119, 0), new THREE.Vector2(0.17, 0.31)], 2, angle, Math.PI / 6);
    kit.add(panel, { ...(j % 2 ? M.red : M.cream), pattern: Pattern.Paper, gloss: 0.28, outline: 0, matrix: at(x, y, z) });
  }
  kit.add(P.torus(0.167, 0.017, 5, 16), { ...M.cream, matrix: at(x, y + 0.31, z, [Math.PI / 2, 0, 0]) });
  kit.add(P.torus(0.122, 0.012, 5, 12), { ...M.brass, matrix: at(x, y + 0.02, z, [Math.PI / 2, 0, 0]) });
  puffs(kit, x, y + 0.286, z, 0.114, 0.11, 5, 0.072, 41);
}

// Cinema popcorn machine ---------------------------------------------------------

function cinemaBody(): THREE.BufferGeometry {
  const kit = new Kit();
  // Lacquered base with a brass kick plate, front cupboard doors and rear operator doors.
  kit.add(P.box(2.2, 1.1, 1.5, 0.08, 2), { ...M.red, matrix: at(0, 0.66, 0) });
  kit.add(P.box(2.26, 0.12, 1.56, 0.03, 1), { ...M.brass, matrix: at(0, 0.06, 0) });
  kit.add(P.box(2.3, 0.08, 1.6, 0.03, 1), { ...M.brass, matrix: at(0, 1.24, 0) });
  for (const side of [-1, 1]) {
    for (const x of [-0.53, 0.53]) {
      kit.add(P.slab(0.96, 0.8, 0.03), { ...M.deepRed, outline: 0, matrix: at(x, 0.66, side * 0.76) });
      kit.add(P.slab(0.8, 0.64, 0.02), { ...M.red, outline: 0, matrix: at(x, 0.66, side * 0.78) });
      kit.add(P.sphere(0.038, 8, 6), { ...M.brass, outline: 0, matrix: at(x + (x < 0 ? 0.36 : -0.36), 0.66, side * 0.81) });
      for (const e of [-1, 1]) {
        kit.add(P.slab(0.72, 0.018, 0.012), { ...M.brass, outline: 0, matrix: at(x, 0.66 + 0.269 * e, side * 0.797) });
        kit.add(P.slab(0.018, 0.54, 0.012), { ...M.brass, outline: 0, matrix: at(x + 0.35 * e, 0.66, side * 0.797) });
      }
      kit.add(star(8, 0.44), { ...M.brass, matrix: at(x, 0.66, side * 0.802, [0, side < 0 ? Math.PI : 0, 0], 0.214) });
      kit.add(P.sphere(0.057, 8, 5), { ...M.teal, matrix: at(x, 0.66, side * 0.858) });
      // Brass hinges along outer door edges on the rear operator side.
      if (side < 0) {
        for (const hy of [0.42, 0.9]) {
          kit.add(P.slab(0.04, 0.08, 0.024), { ...M.brass, outline: 0, detail: 1, matrix: at(x + (x < 0 ? -0.46 : 0.46), hy, -0.78) });
        }
      }
    }
  }
  // Heated glass cabinet, lit from inside, with overhead kettle hanger & stirrer motor box.
  glassCase(kit, 0, 1.28, 2.76, 0, 1.06, 0.7, M.brass, 0.07);
  kit.add(P.slab(2.04, 0.04, 1.34), { color: '#fff1c8', emissive: 0.55, outline: 0, fixedColor: true, matrix: at(0, 1.3, 0) });
  // Overhead brass hanger yoke & cylindrical stirrer motor anchored to the cabinet roof.
  kit.add(P.puck(0.16, 0.14, 0.14, 14, 0.015), { ...M.steel, outline: 0, matrix: at(0.1, 2.62, 0) });
  for (const z of [-0.36, 0.36]) rod(kit, V(0.1, 2.74, z), V(0.1, 2.32, z), 0.018, M.brass, 5);
  // Rear operator plexiglass-door hinges and chrome latches on the back of the glass case.
  for (const hy of [1.62, 2.42]) {
    for (const sx of [-1, 1]) kit.add(P.slab(0.05, 0.09, 0.03), { ...M.brass, outline: 0, detail: 1, matrix: at(sx * 0.98, hy, -0.71) });
  }
  kit.add(P.slab(0.03, 1.46, 0.02), { ...M.brass, outline: 0, detail: 1, matrix: at(0, 2.02, -0.708) });
  for (const sx of [-0.07, 0.07]) kit.add(P.slab(0.025, 0.14, 0.04), { ...M.chrome, outline: 0, detail: 1, matrix: at(sx, 2.02, -0.72) });
  // Rich sculpted popcorn pyramid inside the cabinet.
  puffs(kit, 0, 1.35, 0, 0.88, 0.54, 23, 0.132, 2);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = side * (0.78 + 0.083 * i);
      kit.add(P.slab(0.062, 0.34 + 0.117 * i, 0.039), { ...M.navy, matrix: at(x, 1.45 + 0.0585 * i, 0.724) });
      kit.add(P.sphere(0.035, 7, 4), { ...M.glow, matrix: at(x, 1.62 + 0.117 * i, 0.735) });
    }
  }
  // Sliding cup carriage runs out on two brass rails.
  for (const x of [-0.397, 0.397]) {
    rod(kit, V(x, 1.182, 0.765), V(x, 1.182, 1.07), 0.031, M.brass);
    rod(kit, V(x, 1.182, 1.069), V(x, 0.95, 0.766), 0.027, M.brass);
  }
  for (const x of [-0.8, 0, 0.8]) kit.add(P.capsule(0.03, 0.34, 3, 8), { ...M.glow, emissive: 1, matrix: at(x, 2.68, 0, [Math.PI / 2, 0, 0]) });
  kit.add(P.box(2.3, 0.09, 1.6, 0.03, 1), { ...M.brass, matrix: at(0, 2.8, 0) });
  // Ornate Art Deco stepped marquee light-box crown with flanking stepped shoulders.
  kit.add(P.box(2.48, 0.72, 0.24, 0.06, 2), { ...M.red, matrix: at(0, 3.22, 0.1) });
  kit.add(P.slab(2.2, 0.48, 0.03), { ...M.brass, outline: 0, matrix: at(0, 3.22, 0.225) });
  // Stepped Art Deco pediment crown & flanking brass wings.
  kit.add(P.box(1.5, 0.14, 0.22, 0.03, 1), { ...M.red, matrix: at(0, 3.63, 0.1) });
  kit.add(P.slab(1.56, 0.035, 0.25), { ...M.brass, outline: 0, matrix: at(0, 3.7, 0.1) });
  kit.add(P.box(0.86, 0.12, 0.2, 0.03, 1), { ...M.brass, matrix: at(0, 3.75, 0.1) });
  for (const side of [-1, 1]) {
    kit.add(P.slab(0.36, 0.07, 0.18), { ...M.brass, outline: 0.25, matrix: at(side * 1.05, 3.61, 0.1) });
    kit.add(P.sphere(0.055, 8, 6), { ...M.brass, matrix: at(side * 1.18, 3.66, 0.1) });
  }
  kit.add(P.lathe([[0, 0], [0.24, 0], [0.16, 0.14], [0.05, 0.22], [0, 0.32]], 12, 0.025, 1), { ...M.brass, matrix: at(0, 3.8, 0.1) });
  // Matching fins on the miniature palace and its counter machines.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; ++i) {
      const x = side * (1.194 + i * 0.088);
      kit.add(P.box(0.103, 1.03 - i * 0.18, 0.32, 0.042, 2), { ...M.navy, matrix: at(x, 3.221, 0.09) });
      kit.add(P.capsule(0.025, 0.82 - i * 0.18, 3, 7), { ...M.glow, matrix: at(x, 3.221, 0.246) });
    }
    kit.add(star(4, 0.44), { ...M.bulb, matrix: at(0.551 * side, 3.655, 0.229, [0, 0, 0], 0.117) });
  }
  // Striped paper bags hanging ready on a brass rail at the side.
  rod(kit, V(1.17, 1.16, -0.45), V(1.17, 1.16, 0.45), 0.014, M.brass, 5);
  for (const z of [-0.3, 0, 0.3]) {
    kit.add(P.box(0.1, 0.26, 0.18, 0.02, 1), { color: '#fff4dc', gloss: 0.12, pattern: Pattern.Paper, outline: 0.4, fixedColor: true, detail: 1, matrix: at(1.2, 0.98, z) });
    kit.add(P.slab(0.104, 0.26, 0.05), { ...M.red, outline: 0, detail: 2, matrix: at(1.2, 0.98, z) });
  }
  return kit.build();
}

function cinemaDrawer(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.box(1.08, 0.08, 0.48, 0.032, 1), { ...M.navy });
  kit.add(P.slab(1.04, 0.024, 0.014), { ...M.brass, outline: 0, matrix: at(0, 0, 0.24) });
  for (const s of [-1, 1]) serving(kit, s * 0.25, 0.042, 0);
  return kit.build();
}

function cinemaSpill(): THREE.BufferGeometry {
  const kit = new Kit();
  puffs(kit, 0, 0.07, 0, 0.249, 0.13, 5, 0.091, 15);
  puffs(kit, 0, -0.134, 0, 0.186, 0.134, 4, 0.108, 17);
  return kit.build();
}

/** The kettle on its arm, which tips the batch into the cabinet. */
function cinemaKettle(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.lathe([[0, -0.2], [0.3, -0.2], [0.38, -0.08], [0.39, 0.13], [0.44, 0.17], [0.34, 0.2], [0, 0.06]], 20, 0.03, 2), { ...M.copper, emissive: 0.1 });
  kit.add(P.torus(0.4, 0.016, 5, 20), { ...M.brass, outline: 0, matrix: at(0, 0.16, 0, [Math.PI / 2, 0, 0]) });
  rod(kit, V(-0.4, 0, 0), V(-0.82, 0.05, 0), 0.03, M.steel, 6);
  kit.add(P.sphere(0.055, 8, 6), { ...M.red, matrix: at(-0.84, 0.05, 0) });
  puffs(kit, 0, 0.13, 0, 0.26, 0.26, 4, 0.11, 7);
  return kit.build();
}

const bulbRow = (phase: number): (() => THREE.BufferGeometry) => () => {
  const kit = new Kit();
  for (let i = 0; i < 26; i += 1) {
    if (i % 2 !== phase) continue;
    const top = i < 13;
    const x = top ? -1.14 + (i / 12) * 2.28 : -1.14 + ((i - 13) / 12) * 2.28;
    kit.add(P.sphere(0.058, 8, 6), { ...M.bulb, matrix: at(x, top ? 3.54 : 2.91, 0.24) });
  }
  return kit.build();
};

// Delivery truck -----------------------------------------------------------------

const taxi = { ...M.butter, color: '#ffffff', fixedColor: false };

function truckBody(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.box(5.3, 0.2, 1.62, 0.05, 2), { ...M.darkIron, matrix: at(0.1, 0.62, 0) });
  kit.add(P.box(5.1, 0.1, 1.72, 0.03, 1), { ...M.steel, matrix: at(0.05, 0.74, 0) });
  // 1950s sculpted arched wheel-well fenders over front and rear wheels.
  for (const fx of [-1.5, 1.9]) {
    for (const side of [-1, 1]) {
      kit.add(P.torus(0.56, 0.085, 6, 18, Math.PI), { ...(fx > 0 ? taxi : M.red), outline: 0.35, matrix: at(fx, 0.52, side * 0.88) });
      kit.add(P.torus(0.57, 0.025, 4, 18, Math.PI), { ...M.chrome, outline: 0, detail: 1, matrix: at(fx, 0.52, side * 0.95) });
    }
  }
  // Cargo box: painted boards, roof rail and serving hatch on the near side.
  for (let i = 0; i < 9; i += 1) {
    kit.add(P.box(0.4, 1.76, 1.72, 0.02, 1), { ...(i % 2 ? M.cream : M.red), outline: i === 0 || i === 8 ? 1 : 0.2, matrix: at(-2.1 + i * 0.4, 1.66, 0) });
  }
  kit.add(P.box(3.76, 0.1, 1.86, 0.03, 1), { ...M.brass, matrix: at(-0.5, 2.58, 0) });
  kit.add(P.box(3.76, 0.08, 1.8, 0.025, 1), { ...M.brass, matrix: at(-0.5, 0.82, 0) });
  kit.add(P.slab(1.9, 0.86, 0.04), { ...M.dark, matrix: at(-0.45, 1.78, 0.865) });
  kit.add(P.slab(1.74, 0.72, 0.02), { color: '#524663', emissive: 0.13, outline: 0, fixedColor: true, matrix: at(-0.45, 1.78, 0.889) });
  for (const x of [-1.39, 0.49]) rod(kit, V(x, 1.44, 0.89), V(x, 2.375, 1.386), 0.022, M.brass, 6);
  for (let i = 0; i < 7; i++) {
    const x = -1.35 + 0.3 * i;
    kit.add(P.sphere(0.151, 8, 4), { ...(i % 2 ? M.canvasCream : M.canvasRed), matrix: at(x, 2.351, 1.397, [0, 0, 0], [1, 0.63, 0.154]) });
    kit.add(P.sphere(0.034, 6, 4), { ...M.glow, matrix: at(x, 2.259, 1.398) });
  }
  kit.add(P.box(2.06, 0.06, 0.26, 0.02, 1), { ...M.steel, matrix: at(-0.45, 1.34, 1) });
  // A tiny soda counter in the serving hatch. Keep the lip of each cup open.
  for (let n = 0; n < 3; ++n) {
    const x = -1.11 + n * 0.22;
    kit.add(P.lathe([[0, 0], [0.072, 0], [0.1, 0.276], [0.081, 0.276], [0.06, 0.052], [0, 0.05]], 12, 0.007, 1), {
      ...(n % 2 ? M.red : M.teal), matrix: at(x, 1.37, 1.018),
    });
    kit.add(P.torus(0.095, 0.014, 5, 12), { ...M.cream, matrix: at(x, 1.637, 1.018, [Math.PI / 2, 0, 0]) });
    rod(kit, V(x, 1.52, 1.018), V(x + 0.067, 1.805, 1.018), 0.014, M.cream, 5);
  }
  // Far side menu board in cream frame.
  kit.add(P.box(1.9, 0.9, 0.04, 0.03, 1), { ...M.cream, matrix: at(-0.5, 1.7, -0.875) });
  kit.add(P.slab(1.74, 0.74, 0.03), { color: '#2a1a22', gloss: 0.4, outline: 0, fixedColor: true, matrix: at(-0.5, 1.7, -0.89) });
  for (let line = 0; line < 4; line += 1) {
    kit.add(P.slab(0.9 - (line % 2) * 0.3, 0.06, 0.01), { color: line === 0 ? '#ffc63f' : '#fff2d8', emissive: 0.15, outline: 0, fixedColor: true, detail: 1, matrix: at(-0.82 + (line % 2) * 0.15, 1.92 - line * 0.15, -0.905) });
    kit.add(P.slab(0.22, 0.06, 0.01), { color: '#ff8a7a', outline: 0, fixedColor: true, detail: 1, matrix: at(0.06, 1.92 - line * 0.15, -0.905) });
  }
  for (const x of [-2.3, 1.3]) for (const z of [-0.87, 0.87]) kit.add(P.slab(0.08, 1.8, 0.08), { ...M.brass, outline: 0, matrix: at(x, 1.66, z) });
  // Rear double cargo doors with brass hinges, central latch bar, rear step bumper, and taillights.
  for (const side of [-1, 1]) {
    kit.add(P.slab(0.035, 1.52, 0.74), { ...M.deepRed, outline: 0.2, matrix: at(-2.31, 1.66, side * 0.4) });
    kit.add(P.slab(0.025, 1.32, 0.58), { ...M.red, outline: 0, matrix: at(-2.33, 1.66, side * 0.4) });
    for (const hy of [1.18, 2.12]) kit.add(P.slab(0.04, 0.09, 0.07), { ...M.brass, outline: 0, detail: 1, matrix: at(-2.33, hy, side * 0.77) });
    // Rear chrome & red taillights + amber turn signal lens.
    kit.add(P.box(0.06, 0.14, 0.16, 0.02, 1), { ...M.chrome, outline: 0.2, matrix: at(-2.34, 0.94, side * 0.66) });
    kit.add(P.slab(0.04, 0.09, 0.11), { color: '#ff3b30', emissive: 0.85, outline: 0, fixedColor: true, matrix: at(-2.37, 0.94, side * 0.66) });
  }
  kit.add(P.slab(0.04, 0.34, 0.05), { ...M.brass, outline: 0, matrix: at(-2.35, 1.62, 0.05) });
  kit.add(P.box(0.22, 0.14, 1.72, 0.04, 1), { ...M.chrome, matrix: at(-2.58, 0.66, 0) });
  // Striped drop-down awning over the hatch.
  for (let i = 0; i < 7; i += 1) kit.add(P.slab(0.3, 0.03, 0.542), { ...(i % 2 ? M.canvasCream : M.canvasRed), outline: 0.3, matrix: at(-1.35 + i * 0.3, 2.409, 1.136, [0.22, 0, 0]) });
  // Rounded 1950s cab with real windows, dual wipers, recessed grille, turn signals and hood emblem.
  kit.add(P.box(1.42, 0.86, 1.68, 0.14, 3), { ...taxi, matrix: at(2.06, 1.14, 0) });
  kit.add(P.box(1.1, 0.68, 1.56, 0.16, 3), { ...taxi, matrix: at(1.92, 1.82, 0) });
  kit.add(P.box(1.218, 0.122, 1.71, 0.059, 2), { ...M.cream, matrix: at(1.939, 2.177, 0) });
  kit.add(P.slab(0.052, 0.459, 0.03), { ...M.chrome, matrix: at(2.48, 1.85, 0) });
  for (const side of [-1, 1]) {
    kit.add(P.slab(1.01, 0.056, 0.034), { ...M.deepRed, matrix: at(1.92, 1.523, side * 0.833) });
    kit.add(P.slab(0.029, 0.438, 0.034), { ...M.chrome, matrix: at(2.13, 1.85, side * 0.804) });
    for (const x of [1.781, 1.87]) kit.add(P.slab(0.036, 0.334, 0.018), { ...M.glow, color: '#98d0f2', emissive: 0.2, matrix: at(x, 1.85, side * 0.805, [0, 0, -0.46]) });
    for (let i = 0; i < 9; i++) kit.add(P.slab(0.124, 0.12, 0.024), {
      ...(i % 2 ? M.navy : M.cream), outline: 0, matrix: at(0.79 + 0.124 * (i % 3), 1.32 + 0.12 * Math.floor(i / 3), side * 0.865),
    });
  }
  kit.add(P.slab(0.03, 0.46, 1.3), { ...M.windowPane, matrix: at(2.475, 1.84, 0) });
  kit.add(P.slab(0.022, 0.52, 1.38), { ...M.rubber, outline: 0, matrix: at(2.468, 1.84, 0) });
  // Dual windshield wipers + chrome hood crest.
  for (const wz of [-0.32, 0.28]) kit.add(P.slab(0.014, 0.28, 0.018), { ...M.darkIron, outline: 0, detail: 1, matrix: at(2.5, 1.72, wz, [0.45, 0, 0]) });
  kit.add(P.box(0.26, 0.06, 0.07, 0.02, 1), { ...M.chrome, outline: 0.2, matrix: at(2.58, 1.58, 0) });
  for (const z of [-0.79, 0.79]) {
    kit.add(P.slab(0.72, 0.42, 0.024), { ...M.windowPane, matrix: at(1.92, 1.85, z) });
    kit.add(P.slab(0.8, 0.5, 0.016), { ...M.rubber, outline: 0, matrix: at(1.92, 1.85, z * 0.994) });
    kit.add(P.slab(0.14, 0.04, 0.03), { ...M.chrome, outline: 0, matrix: at(1.62, 1.34, z * 1.075) });
  }
  // Recessed dark radiator backing + horizontal chrome grille bars + amber turn signals.
  kit.add(P.slab(0.04, 0.44, 0.92), { ...M.dark, outline: 0, matrix: at(2.76, 1.09, 0) });
  for (let i = 0; i < 6; i += 1) kit.add(P.slab(0.03, 0.042, 0.88), { ...M.chrome, outline: 0, detail: 1, matrix: at(2.785, 0.9 + i * 0.074, 0) });
  kit.add(P.box(0.16, 0.2, 1.76, 0.05, 2), { ...M.chrome, matrix: at(2.82, 0.66, 0) });
  for (const z of [-0.6, 0.6]) {
    kit.add(P.puck(0.13, 0.11, 0.06, 14, 0.01), { ...M.chrome, matrix: at(2.76, 1.22, z, [0, 0, -Math.PI / 2]) });
    kit.add(P.sphere(0.1, 10, 8), { ...M.bulb, matrix: at(2.8, 1.22, z, [0, 0, 0], [0.5, 1, 1]) });
    kit.add(P.sphere(0.055, 8, 6), { color: '#ffae2b', emissive: 0.7, outline: 0, fixedColor: true, matrix: at(2.79, 0.96, z, [0, 0, 0], [0.5, 1, 1]) });
    rod(kit, V(2.3, 1.72, z * 1.42), V(2.48, 1.84, z * 1.62), 0.014, M.iron, 5);
    kit.add(P.box(0.05, 0.2, 0.13, 0.02, 1), { ...M.chrome, matrix: at(2.5, 1.86, z * 1.65) });
  }
  // Giant striped roof popcorn bucket with rolled lip and sculpted overflowing popcorn.
  kit.add(P.torus(0.716, 0.052, 6, 27), { ...M.brass, matrix: at(-0.8, 3.599, 0, [Math.PI / 2, 0, 0]) });
  for (const x of [-2.01, 0.4]) {
    for (const s of [-1, 1]) {
      kit.add(P.slab(0.11, 0.207, 0.103), { ...M.brass, matrix: at(x, 2.7, s * 0.758) });
      rod(kit, V(x, 2.78, s * 0.758), V(x + (x < 0 ? 0.6 : -0.6), 2.78, s * 0.758), 0.032, M.cream);
    }
  }
  kit.add(P.lathe([[0, 0], [0.5, 0], [0.72, 0.95], [0.75, 0.97], [0.67, 0.97], [0, 0.22]], 24, 0.02, 1), { color: '#ffffff', gloss: 0.65, coat: 0.3, fixedColor: true, matrix: at(-0.8, 2.64, 0), colorFn: (p, _n, out) => { if (Math.cos(Math.atan2(p.z, p.x + 0.8) * 8) > 0) out.set('#d62f38'); } });
  puffs(kit, -0.8, 3.48, 0, 0.56, 0.56, 13, 0.21, 6);
  return kit.build();
}

/** The stall's tiny marmalade mouse. She ducks behind the counter, then sends out a cup. */
function truckVendor(): THREE.BufferGeometry {
  const kit = new Kit();
  const fur = { color: '#ba6037', soft: 0.62, sheen: 0.27, gloss: 0.12, fixedColor: true };
  kit.add(P.sphere(0.193, 12, 7), { ...M.teal, matrix: at(0, -0.184, 0, [0, 0, 0], [1.12, 1, 0.63]) });
  kit.add(P.sphere(0.226, 14, 9), { ...fur, matrix: at(0, 0, 0, [0, 0, 0], [1.05, 0.87, 0.76]) });
  for (const s of [-1, 1]) {
    kit.add(P.sphere(0.103, 9, 6), { ...fur, matrix: at(s * 0.184, 0.115, 0) });
    kit.add(P.sphere(0.071, 8, 5), { color: '#ff9d82', fixedColor: true, outline: 0, matrix: at(s * 0.192, 0.122, 0.064) });
    kit.add(P.sphere(0.062, 8, 6), { ...M.cream, outline: 0, matrix: at(s * 0.04, -0.05, 0.143) });
    kit.add(P.sphere(0.027, 7, 5), { ...M.dark, matrix: at(s * 0.093, 0.031, 0.157, [0, 0, 0], [1, 1.4, 1]) });
    kit.add(P.sphere(0.009, 5, 4), { ...M.bulb, matrix: at(s * 0.094 + 0.006, 0.044, 0.183) });
  }
  kit.add(P.sphere(0.036, 8, 5), { ...M.dark, matrix: at(0, -0.012, 0.195) });
  kit.add(P.lathe([[0, 0], [0.14, 0], [0.082, 0.111], [0, 0.113]], 12, 0.01, 1), { ...M.canvasRed, matrix: at(0, 0.136, 0.042, [0.03, 0, -0.184]) });
  kit.add(P.sphere(0.084, 9, 5), { ...M.cream, matrix: at(0.022, 0.25, 0.045, [0, 0, 0], [1.34, 0.5, 0.96]) });
  return kit.build();
}

function takeaway(): THREE.BufferGeometry {
  const kit = new Kit();
  serving(kit, 0, 0, 0);
  for (const s of [-1, 1]) kit.add(P.sphere(0.074, 8, 6), { ...M.cream, matrix: at(s * 0.149, 0.115, -0.015, [0.26, 0, 0], [0.92, 1.13, 1.7]) });
  return kit.build();
}

function truckAxle(): THREE.BufferGeometry {
  const kit = new Kit();
  const flat: [number, number, number] = [Math.PI / 2, 0, 0];
  rod(kit, V(0, 0, -0.84), V(0, 0, 0.84), 0.04, M.iron, 6);
  for (const side of [-1, 1]) {
    kit.add(P.puck(0.46, 0.46, 0.3, 22, 0.07), { ...M.rubber, matrix: at(0, 0, side * 0.84 - 0.15, flat) });
    kit.add(P.torus(0.351, 0.035, 5, 24), { ...M.cream, outline: 0, matrix: at(0, 0, side * 0.987) });
    kit.add(star(5, 0.535), { ...M.deepRed, matrix: at(0, 0, side * 1.026, [0, side > 0 ? 0 : Math.PI, 0], 0.124) });
    kit.add(P.puck(0.27, 0.25, 0.05, 16, 0.012), { ...M.chrome, outline: 0, matrix: at(0, 0, side * 0.84 + side * 0.15 - 0.025, flat) });
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2;
      kit.add(P.sphere(0.028, 6, 4), { ...M.darkIron, outline: 0, detail: 1, matrix: at(Math.cos(a) * 0.17, Math.sin(a) * 0.17, side * 1.0) });
    }
  }
  return kit.build();
}

function truckTrim(): THREE.BufferGeometry {
  const kit = new Kit();
  // Earned at 25: roof beacons and running lights.
  for (const x of [-2.2, 1.2]) kit.add(P.sphere(0.1, 10, 8), { color: '#ffb648', emissive: 1, outline: 0, fixedColor: true, matrix: at(x, 2.72, 0) });
  for (let i = 0; i < 8; i += 1) kit.add(P.sphere(0.03, 6, 4), { ...M.bulb, matrix: at(-2.2 + i * 0.5, 0.92, 0.88) });
  return kit.build();
}

// Caramel factory ----------------------------------------------------------------

function factoryBody(): THREE.BufferGeometry {
  const kit = new Kit();
  const brick = paint(M.brick, { pattern: 4.75 });
  kit.add(P.box(4.8, 0.14, 3, 0.04, 1), { ...M.concrete, matrix: at(0, 0.07, 0) });
  kit.add(P.box(4.6, 2.2, 2.8, 0.06, 2), { ...brick, ao: (p) => 0.68 + 0.32 * Math.min(1, p.y), matrix: at(0, 1.2, 0) });
  kit.add(P.box(4.68, 0.12, 2.88, 0.03, 1), { ...M.concrete, matrix: at(0, 2.34, 0) });
  // Brick buttress pilasters along front, back and side walls for 360° architectural relief.
  for (const x of [-2.26, -1.28, -0.42, 0.44, 2.26]) {
    for (const z of [-1.42, 1.42]) kit.add(P.slab(0.18, 2.18, 0.12), { ...brick, outline: 0.25, matrix: at(x, 1.2, z) });
  }
  for (const x of [-2.32, 2.32]) {
    for (const z of [-0.72, 0.72]) kit.add(P.slab(0.12, 2.18, 0.18), { ...brick, outline: 0.25, matrix: at(x, 1.2, z) });
  }
  // Saw-tooth roof with glazed north lights, steel trusses, and gable cheek framing.
  for (let i = 0; i < 4; i += 1) {
    const x = -1.72 + i * 1.15;
    kit.add(P.slab(1.28, 0.07, 2.88), { ...M.steel, gloss: 0.4, matrix: at(x, 2.78, 0, [0, 0, 0.72]) });
    kit.add(P.slab(0.04, 0.86, 2.76), { color: '#ffe0a0', emissive: 0.75, outline: 0, fixedColor: true, matrix: at(x + 0.46, 2.76, 0) });
    kit.add(P.slab(0.015, 0.84, 2.78), { ...M.glassWarm, matrix: at(x + 0.49, 2.76, 0) });
    // Top ridge cap & glazing bars dividing each north light into panes (lightweight P.slab).
    kit.add(P.slab(0.09, 0.06, 2.9), { ...M.iron, outline: 0.3, matrix: at(x + 0.47, 3.21, 0) });
    for (let bar = 0; bar < 7; bar += 1) kit.add(P.slab(0.025, 0.84, 0.03), { ...M.iron, outline: 0, matrix: at(x + 0.5, 2.76, -1.2 + bar * 0.4) });
    kit.add(P.slab(0.025, 0.03, 2.78), { ...M.iron, outline: 0, matrix: at(x + 0.5, 2.76, 0) });
    // End gable framing plates closing the sawtooth triangle ends.
    for (const z of [-1.41, 1.41]) {
      kit.add(P.slab(0.05, 0.86, 0.05), { ...M.iron, outline: 0, matrix: at(x + 0.47, 2.76, z) });
    }
  }
  // Rooftop safety railing along the front parapet behind the sign.
  for (const x of [-2.2, -1.1, 0, 1.1, 2.2]) rod(kit, V(x, 2.4, 1.38), V(x, 2.74, 1.38), 0.016, M.iron, 4);
  for (const ry of [2.56, 2.72]) rod(kit, V(-2.22, ry, 1.38), V(2.22, ry, 1.38), 0.014, M.iron, 4);
  // Arched glowing windows on BOTH front and rear facades, plus two tall side windows on +X.
  const win = (x: number, y: number, z: number, ry = 0): void => {
    const m = at(x, y, z, [0, ry, 0]);
    const local = (dx: number, dy: number, dz: number): THREE.Matrix4 => m.clone().multiply(at(dx, dy, dz));
    kit.add(P.slab(0.52, 0.72, 0.04), { color: '#ffd98a', emissive: 0.72, outline: 0, fixedColor: true, matrix: local(0, 0, 0) });
    kit.add(P.slab(0.54, 0.07, 0.05), { ...M.concrete, outline: 0.25, matrix: local(0, 0.39, 0.01) });
    kit.add(P.slab(0.03, 0.72, 0.03), { ...M.iron, outline: 0, matrix: local(0, 0, 0.02) });
    kit.add(P.slab(0.52, 0.03, 0.03), { ...M.iron, outline: 0, matrix: local(0, 0.04, 0.02) });
    kit.add(P.slab(0.62, 0.07, 0.14), { ...M.concrete, matrix: local(0, -0.4, 0.03) });
  };
  for (let i = 0; i < 4; i += 1) {
    win(-1.72 + i * 0.86, 1.38, 1.41, 0);
    win(-1.72 + i * 1.12, 1.38, -1.41, Math.PI);
  }
  for (const z of [-0.02]) win(2.31, 1.38, z, Math.PI / 2);
  // Deep loading bay. The shutter winds up under the awning, exposing the box behind it.
  kit.add(P.slab(0.98, 1.27, 0.04), { ...M.dark, matrix: at(1.62, 0.76, 1.418) });
  for (const s of [-1, 1]) {
    const x = 1.62 + s * 0.513;
    kit.add(P.slab(0.061, 1.28, 0.109), { ...M.iron, matrix: at(x, 0.77, 1.45) });
    for (let k = 0; k < 4; k++) kit.add(P.slab(0.08, 0.121, 0.022), {
      ...M.butter, outline: 0, matrix: at(x, 0.34 + k * 0.257, 1.507, [0, 0, s * -0.39]),
    });
    rod(kit, V(x, 1.082, 1.46), V(x, 1.475, 1.838), 0.033, M.brass, 6);
  }
  kit.add(P.box(1.26, 0.07, 0.56, 0.022, 1), { ...M.red, matrix: at(1.62, 1.52, 1.62, [0.2, 0, 0]) });
  kit.add(P.slab(0.74, 0.037, 0.062), { ...M.glow, matrix: at(1.62, 1.45, 1.692) });
  const fan = at(-0.08, 0.537, 1.458, [Math.PI / 2, 0, 0]);
  kit.add(P.lathe([[0, -0.07], [0.336, -0.07], [0.346, 0.02], [0.29, 0.02], [0, 0]], 18, 0.023, 1),
    { ...M.iron, matrix: fan });
  kit.add(P.torus(0.31, 0.023, 5, 20), { ...M.brass, matrix: at(-0.08, 0.537, 1.479) });
  // Copper caramel tank with sight-glass level gauge, pressure dial, and flanged feed pipes.
  kit.add(P.lathe([[0, 0], [0.42, 0], [0.46, 0.08], [0.46, 1.02], [0.34, 1.26], [0, 1.32]], 20, 0.05, 2), { ...M.copper, matrix: at(-2.72, 0.14, 0.72) });
  for (const y of [0.42, 0.82]) kit.add(P.torus(0.47, 0.018, 5, 20), { ...M.brass, outline: 0, matrix: at(-2.72, y, 0.72, [Math.PI / 2, 0, 0]) });
  // Sight-glass caramel level tube & brass gauge on front of tank.
  rod(kit, V(-2.72, 0.35, 1.22), V(-2.72, 0.96, 1.22), 0.024, { color: '#ffae3b', emissive: 0.5, gloss: 0.9, outline: 0, fixedColor: true }, 6);
  for (const gy of [0.35, 0.96]) kit.add(P.slab(0.08, 0.04, 0.1), { ...M.brass, outline: 0, matrix: at(-2.72, gy, 1.18) });
  kit.add(P.puck(0.1, 0.095, 0.04, 12, 0.01), { ...M.brass, matrix: at(-2.46, 0.88, 1.12, [Math.PI / 2, 0, 0.55]) });
  kit.add(P.puck(0.075, 0.075, 0.01, 12, 0.003), { color: '#fff4dc', emissive: 0.3, outline: 0, fixedColor: true, matrix: at(-2.44, 0.88, 1.15, [Math.PI / 2, 0, 0.55]) });
  kit.add(P.tube([V(-2.72, 1.42, 0.72), V(-2.72, 1.72, 0.72), V(-2.45, 1.92, 0.9), V(-2.3, 1.92, 1.2)], 0.05, 14, 7), M.copper);
  kit.add(P.torus(0.085, 0.022, 5, 12), { ...M.brass, outline: 0, matrix: at(-2.72, 1.46, 0.72, [Math.PI / 2, 0, 0]) });
  kit.add(P.tube([V(-2.3, 0.5, -0.8), V(-2.62, 0.5, -0.8), V(-2.82, 0.8, -0.8), V(-2.82, 1.7, -0.8), V(-2.3, 2.1, -0.8)], 0.06, 18, 7), M.steel);
  for (const py of [0.88, 1.62]) kit.add(P.torus(0.09, 0.022, 5, 12), { ...M.brass, outline: 0, detail: 1, matrix: at(-2.82, py, -0.8, [Math.PI / 2, 0, 0]) });
  // Main brick chimney with corbelled stepped brick crown and concrete tension rings.
  kit.add(P.lathe([[0, 0], [0.52, 0], [0.38, 3.05], [0.43, 3.16], [0.48, 3.28], [0.48, 3.48], [0.34, 3.48], [0.3, 3.18], [0, 3.08]], 18, 0.03, 1), { ...paint(M.brick, { pattern: 4.6 }), matrix: at(-1.6, 2.1, -0.7) });
  for (const [cy, cr] of [[4.2, 0.45], [4.95, 0.42], [5.38, 0.5]] as const) {
    kit.add(P.torus(cr, 0.036, 5, 18), { ...M.concrete, outline: 0, matrix: at(-1.6, cy, -0.7, [Math.PI / 2, 0, 0]) });
  }
  // The caramel works' service catwalk wraps the main stack, fed from the roof.
  kit.add(P.lathe([[0.43, 0], [0.73, 0], [0.73, 0.074], [0.43, 0.074]], 22, 0.012, 1), { ...M.iron, matrix: at(-1.6, 4.13, -0.7) });
  kit.add(P.torus(0.706, 0.033, 6, 24), { ...M.brass, matrix: at(-1.6, 4.538, -0.7, [Math.PI / 2, 0, 0]) });
  for (let i = 0; i < 10; i++) {
    const x = -1.6 + 0.7 * Math.sin(i * Math.PI / 5), z = -0.7 + 0.7 * Math.cos(i * Math.PI / 5);
    rod(kit, V(x, 4.16, z), V(x, 4.55, z), 0.021, M.brass, 5);
  }
  for (const x of [-1.75, -1.45]) rod(kit, V(x, 2.53, 0.017), V(x, 4.55, 0.017), 0.026, M.steel, 5);
  for (let i = 0; i < 8; ++i) rod(kit, V(-1.75, 2.66 + 0.23 * i, 0.017), V(-1.45, 2.66 + 0.23 * i, 0.017), 0.02, M.copper, 5);
  // Roller conveyor with a turned-down lip, guide rails and a return belt underneath.
  kit.add(P.box(0.91, 0.14, 0.94, 0.043, 1), { ...M.iron, matrix: at(1.62, 0.127, 1.862) });
  for (let i = 0; i < 7; i++) {
    const z = 1.474 + i * 0.131;
    rod(kit, V(1.24, 0.196, z), V(2, 0.196, z), 0.062, M.steel, 7);
  }
  for (const x of [1.198, 2.042]) kit.add(P.box(0.062, 0.19, 0.966, 0.022, 1), {
    ...M.teal, matrix: at(x, 0.196, 1.86),
  });
  kit.add(P.slab(0.34, 0.24, 0.015), { color: '#fff4dc', gloss: 0.12, pattern: Pattern.Paper, outline: 0.4, fixedColor: true, detail: 1, matrix: at(0.92, 1.05, 1.43) });
  for (let row = 0; row < 3; row += 1) kit.add(P.slab(0.24, 0.012, 0.004), { ...M.dark, outline: 0, detail: 2, matrix: at(0.92, 1.12 - row * 0.06, 1.44) });
  return kit.build();
}

/** The red valve wheel by the door, always being turned. */
function factoryValve(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.torus(0.17, 0.03, 6, 18), { ...M.red });
  for (let i = 0; i < 3; i += 1) kit.add(P.slab(0.33, 0.03, 0.03), { ...M.red, outline: 0, matrix: at(0, 0, 0, [0, 0, (i / 3) * Math.PI]) });
  return kit.build();
}

function factoryShutter(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.slab(0.966, 1.23, 0.06), { ...M.steel, matrix: at(0, -0.615, 0) });
  for (let i = 1; i <= 9; i++) kit.add(P.slab(0.946, 0.023, 0.025), {
    ...M.iron, outline: 0, matrix: at(0, -i * 0.133, 0.03),
  });
  kit.add(P.slab(0.967, 0.078, 0.103), { ...M.butter, matrix: at(0, -1.192, 0) });
  return kit.build();
}

function extractor(): THREE.BufferGeometry {
  const kit = new Kit();
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    kit.add(P.sphere(0.068, 6, 4), { ...M.copper, outline: 0, matrix: at(0, 0, 0, [0, 0, a])
      .multiply(at(0, 0.165, 0, [0, 0.3, -0.322], [1, 1.85, 0.26])) });
  }
  kit.add(P.sphere(0.079, 9, 6), { ...M.brass });
  return kit.build();
}

/** One real carton on the belt, with folded flaps and a caramel star seal. */
function factoryPackage(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.box(0.58, 0.485, 0.442, 0.021, 1), { ...M.wood, color: '#d69754', matrix: at(0, 0.245, 0) });
  kit.add(P.slab(0.591, 0.075, 0.451), { ...M.red, outline: 0, matrix: at(0, 0.307, 0) });
  kit.add(P.slab(0.108, 0.489, 0.452), { ...M.cream, outline: 0, matrix: at(0, 0.246, 0) });
  for (const side of [-1, 1]) kit.add(P.slab(0.551, 0.025, 0.117), {
    ...M.wood, color: '#dfaf6f', matrix: at(0, 0.501, side * 0.248, [side * -0.33, 0, 0]),
  });
  kit.add(star(5, 0.57), { ...M.red, matrix: at(0, 0.284, 0.236, [0, 0, 0], 0.126) });
  puffs(kit, 0, 0.473, 0, 0.208, 0.114, 6, 0.09, 31, { ...M.popcorn, color: '#f59844' });
  return kit.build();
}

function factoryTrim(): THREE.BufferGeometry {
  const kit = new Kit();
  // Earned at 25: a second corbelled brick chimney and an iron-hooped conical wooden water tower with braced trestle.
  kit.add(P.lathe([[0, 0], [0.4, 0], [0.3, 2.3], [0.35, 2.42], [0.4, 2.52], [0.4, 2.66], [0.26, 2.66], [0, 2.38]], 16, 0.03, 1), { ...paint(M.brick, { pattern: 4.6 }), matrix: at(0.1, 2.1, -0.8) });
  kit.add(P.torus(0.41, 0.03, 5, 16), { ...M.concrete, outline: 0, matrix: at(0.1, 4.62, -0.8, [Math.PI / 2, 0, 0]) });
  // Cross-braced steel water tower trestle.
  for (const [x, z] of [[1.4, -0.5], [2, -0.5], [1.4, -1.1], [2, -1.1]] as const) rod(kit, V(x, 2.4, z), V(x, 3.3, z), 0.03, M.iron, 5);
  rod(kit, V(1.4, 2.5, -0.5), V(2, 3.2, -0.5), 0.016, M.iron, 4);
  rod(kit, V(2, 2.5, -0.5), V(1.4, 3.2, -0.5), 0.016, M.iron, 4);
  kit.add(P.slab(0.76, 0.05, 0.76), { ...M.darkWood, outline: 0.25, matrix: at(1.7, 3.3, -0.8) });
  // Wooden stave barrel with iron tension hoops and conical shingled cap.
  kit.add(P.lathe([[0, 0], [0.44, 0], [0.46, 0.52], [0.52, 0.54], [0, 0.88]], 16, 0.03, 1), { ...M.wood, matrix: at(1.7, 3.32, -0.8) });
  for (const hy of [3.46, 3.62, 3.78]) kit.add(P.torus(0.468, 0.016, 4, 16), { ...M.darkIron, outline: 0, matrix: at(1.7, hy, -0.8, [Math.PI / 2, 0, 0]) });
  kit.add(P.sphere(0.05, 8, 6), { ...M.brass, matrix: at(1.7, 4.22, -0.8) });
  return kit.build();
}

export const TOWN_MACHINES: Record<'cinema' | 'truck' | 'factory', UnitDef> = {
  cinema: {
    parts: [cinemaBody, cinemaKettle, bulbRow(0), bulbRow(1), cinemaDrawer, cinemaSpill],
    shadowParts: 1,
    interval: [1.1, 2],
    muzzle: [0, 1.7, 1.3],
    release: [{ after: 0.271, part: 4, at: [-0.25, 0.47, 0] }, { after: 0.325, part: 4, at: [0.25, 0.47, 0] }],
    badge: { at: [0, 0.82, 0.83], size: 0.28 },
    signs: [{ text: SIGN_TEXT.cinema, style: { background: '#fff3cf', color: '#a31d28', aspect: 4.6, glow: 0.85 }, width: 2.1, height: 0.42, matrix: at(0, 3.22, 0.245) }],
    pose(st, time, index, tier, base, put) {
      put(0, base);
      const arriving = st.enter < 1;
      // It takes a bow at the top of the lift.
      const bow = arriving && st.age > CINEMA_TOP ? Math.sin(Math.min(1, (st.age - CINEMA_TOP) / 0.42) * Math.PI) * 0.8 : 0;
      const age = st.sinceShot;
      const tip = windUp(st) * -0.25 + smooth(0, 0.094, age) * (1 - smooth(0.15, 0.44, age)) * 1.92 + bow;
      putLocal(base, put, 1, 0.1, 2.3 - st.kick * 0.04, 0, 0, 0, tip);
      // The marquee chases faster on a machine with a following, and races on the way up.
      const chase = Math.floor(time * (arriving ? 16 : tier >= 1 ? 7 : 3.5) + index) % 2 === 0;
      const allLit = tier >= 2 || (arriving && st.age > CINEMA_TOP) || (age > 0.24 && age < 0.422);
      putIf(put, 2, chase || allLit, base);
      putIf(put, 3, !chase || allLit, base);
      const serve = smooth(0.122, 0.285, age) * (1 - smooth(0.38, 0.625, age));
      putLocal(base, put, 4, 0, 1.227, 0.962 + 0.293 * serve, -st.shake * 0.04);
      if (age > 0.061 && age < 0.306) {
        const fall = (age - 0.061) / 0.245;
        putLocal(base, put, 5, -0.213 - 0.235 * fall, 2.335 - 0.99 * fall * fall, 0.147, 0, fall * 2.8, fall * 3.3, Math.sin(fall * Math.PI) ** 0.6);
      } else put(5, HIDDEN);
    },
    fire(st, host, x, y, z) {
      st.kick = 1;
      if (host.rng.next() < 0.3) host.sound('work-cinema', x, y, z);
    },
  },
  truck: {
    parts: [truckBody, truckAxle, truckAxle, truckVendor, takeaway, truckTrim],
    tints: ['#ffc63f', '#65d8c9', '#f6756b', '#79acfa'],
    shadowParts: 1,
    interval: [1.5, 2.6],
    muzzle: [-0.1, 1.66, 1.4],
    release: [{ after: 0.258, part: 4, at: [0, 0.37, 0.08] }],
    badge: { at: [0.78, 1.06, 0.89], size: 0.32 },
    signs: [{ text: SIGN_TEXT.truck, style: { background: '#fff3d6', color: '#a31d28', border: '#d62f38', aspect: 5 }, width: 1.8, height: 0.36, matrix: at(-0.45, 1.06, 0.875) }],
    pose(st, time, index, tier, base, put) {
      // Backs up a little, then rolls forward to hand the batch over.
      const toss = smooth(0, 0.257, st.sinceShot) * (1 - smooth(0.345, 0.638, st.sinceShot));
      const roll = (1 - windUp(st, 0.67)) * smooth(0, 0.33, st.sinceShot) * 0.238;
      const idle = Math.sin(time * 9 + index) * 0.006 + toss * 0.033;
      const body = truckFrame.copy(putLocal(base, put, 0, roll, idle, 0, 0, 0, -toss * 0.02));
      // Wheels turn by the distance covered, so nothing skids on the way in.
      const turn = -(roll + st.enterX) / TRUCK_WHEEL_RADIUS;
      putLocal(base, put, 1, 1.9 + roll, 0.46, 0, 0, 0, turn);
      putLocal(base, put, 2, -1.5 + roll, 0.46, 0, 0, 0, turn);
      const duck = windUp(st, 0.79) + (1 - smooth(0, 0.155, st.sinceShot));
      putLocal(body, put, 3, -0.188 + Math.sin(time * 1.74 + index) * 0.075, 1.793 - 0.125 * duck + toss * 0.029,
        0.967 + toss * 0.088, 0.29 * duck, Math.sin(time * 1.4 + index) * 0.237, -0.1 * toss);
      putLocal(body, put, 4, 0.172 - 0.12 * toss, 1.376 + 0.103 * toss, 1.049 + 0.315 * toss, -0.078 * toss, 0, -0.135 * toss);
      put(5, tier >= 1 ? body : HIDDEN);
    },
    fire(st, host, x, y, z) {
      st.kick = 1;
      if (host.rng.next() < 0.3) host.sound('truck-horn', x, y, z);
    },
  },
  factory: {
    parts: [factoryBody, factoryValve, factoryShutter, extractor, factoryPackage, factoryTrim],
    shadowParts: 1,
    interval: [1.6, 2.8],
    muzzle: [-1.6, 5.7, -0.7],
    badge: { at: [0.44, 1.98, 1.492], size: 0.38 },
    signs: [{ text: SIGN_TEXT.caramel, style: { background: '#ffc63f', color: '#7a2a12', border: '#7a2a12', aspect: 4.2 }, width: 2.1, height: 0.5, matrix: at(0.1, 3.42, 1.32) }],
    pose(st, time, index, tier, base, put) {
      put(0, base);
      putLocal(base, put, 1, -2.32, 0.92, 1.42, 0, 0, st.spin * 1.5);
      const t = cycleOf(st);
      const open = smooth(0.05, 0.34, t) * (1 - smooth(0.59, 0.85, t));
      putLocal(base, put, 2, 1.62, 1.394, 1.489, 0, 0, 0, 1, 1 - 0.799 * open, 1);
      putLocal(base, put, 3, -0.08, 0.537, 1.507, 0, 0, -st.spin * 1.662);
      const pack = smooth(0.28, 0.424, t) * (1 - smooth(0.892, 1, t));
      if (pack > 0) {
        const travel = smooth(0.265, 0.892, t);
        const lift = smooth(0.879, 1, t);
        const bump = Math.abs(Math.sin(time * 19 + index)) * 0.017;
        putLocal(base, put, 4, 1.62, 0.256 + bump + lift * 0.49, 1.684 + travel * 0.476, -lift * 0.3, 0, lift * 0.42,
          Math.min(1, pack * 1.2), Math.min(1, pack * 1.5), pack);
      } else put(4, HIDDEN);
      putIf(put, 5, tier >= 1, base);
    },
    fire(st, host, x, y, z, s) {
      st.kick = 1;
      host.caramel(x, y, z, s);
      if (host.rng.next() < 0.35) host.sound('work-factory', x, y, z);
    },
  },
};
