import { Kit, M, P, Pattern, at } from '../machines/common.ts';
import type { HouseFrame } from './dress.ts';

const pi = Math.PI;
const bone = { ...M.cream, outline: 0, gloss: 0.283 };
const paving = { ...M.concrete, color: '#e4c693', outline: 0 };

/** A painted sidewalk, curb cuts and a crossing before each intersection. */
export function crossings(kit: Kit, ring: number, board: number): void {
  const edge = ring + 3.5;
  const start = Math.asin(3.125 / edge);
  const seg = P.torus(edge, 0.32, 6, 24, pi / 2 - start * 2);
  for (let spoke = 0; spoke < 4; ++spoke) {
    const a = (spoke + 0.5) * pi / 2;
    const frame = at(0, 0, 0, [0, -a, 0]);
    kit.add(seg, { ...M.concrete, outline: 0.3, matrix: at(0, 0.144, 0, [0, -a - start, 0]).multiply(at(0, 0, 0, [pi / 2, 0, 0])) });
    const on = (d: number, y: number, side: number) => frame.clone().multiply(at(d, y, side));
    for (const side of [-1, 1]) {
      kit.add(P.slab(board - edge - 1.02, 0.107, 1.06), { ...paving, matrix: on((board + edge - 1.02) / 2, 0.079, side * 3.33) });
      kit.add(P.slab(board - edge - 1.026, 0.147, 0.22), { ...bone, matrix: on((board + edge - 1.026) / 2, 0.112, side * 2.832) });
    }
    for (let i = -3; i <= 3; ++i) kit.add(P.slab(1.624, 0.033, 0.45), { ...bone, matrix: on(edge + 1.923, 0.085, 0.721 * i) });
    for (let d = edge + 5.45; d < board - 2; d += 4.26) {
      kit.add(P.slab(2.288, 0.044, 0.291), { ...bone, color: '#ffe9af', matrix: on(d, 0.085, 0) });
    }
  }
  for (let i = 0; i < 11; ++i) {
    kit.add(P.box(3.5, 0.179, 0.97, 0.085, 1), { ...paving, color: i % 3 ? '#f5d6a4' : '#ebc790', matrix: at(-5.7, 0.081, 31.216 + i * 1.085) });
  }
  for (let s = -1; s <= 1; s += 2) {
    for (let i = 0; i < 8; ++i) {
      kit.add(P.sphere(0.879, 8, 6), { color: i % 2 ? '#42a563' : '#62ba61', gloss: 0.142, matrix: at(-5.7 + s * 2.655, 0.739, 32.513 + i * 1.341, [0, 0, 0], [0.859, 1, 1.118]) });
      if (i % 2 === 0) kit.add(P.sphere(0.239, 7, 4), { ...M.butter, color: i % 4 ? '#ff948b' : '#ffa93d', matrix: at(-5.7 + s * 2.655, 1.461, 32.732 + i * 1.341) });
    }
  }
}

/** Keep the gable, shop, garden and rear view consistent in photo mode. The
 * far rows only need the contrasting eaves and yard to break up their colours. */
export function garden(kit: Kit, house: HouseFrame, roof: string, gable: boolean): void {
  const { x, z, w, d, h, place } = house;
  const dist = Math.hypot(x, z);
  const row = Math.floor(Math.abs(x * 1.76 + z * 4.38)) % 7;
  const paint = { color: roof, pattern: Pattern.Wood, outline: 0, gloss: 0.29 };
  kit.add(P.slab(w + 1.496, 0.127, d + 2.603), { ...paving, color: row % 2 ? '#e0c6a2' : '#eece8a', matrix: place(0, 0.069, 0.33) });
  kit.add(P.slab(w + 0.327, 0.167, d + 0.359), { ...bone, matrix: place(0, h - 0.422, 0) });
  if (gable) {
    const rise = Math.min(4.2, d * 0.6);
    // A little attic, with its own gable turned across the main ridge.
    const s = z > 0 ? -1 : 1;
    const dx = w * (row % 2 ? -0.148 : 0.11);
    const front = d * 0.426;
    kit.add(P.slab(1.954, 1.86, 1.928), { ...bone, matrix: place(dx, h + 1.211, (front - 0.88) * s) });
    kit.add(P.prism(2.348, rise * 0.228, 2.422), { ...paint, matrix: place(dx, h + 2.109, (front - 0.877) * s, [0, pi / 2, 0]) });
    kit.add(P.slab(1.206, 0.919, 0.091), { ...M.windowPane, matrix: place(dx, h + 1.503, s * (front + 0.109)) });
    kit.add(P.slab(0.131, 1.219, 0.095), { ...bone, matrix: place(dx, h + 1.507, s * (front + 0.152)) });
  }
  if (dist > 66) return;
  for (const s of [-1, 1]) {
    for (const f of [-1, 1]) {
      kit.add(P.slab(0.247, h - 0.703, 0.246), { ...bone, matrix: place((w / 2 - 0.065) * s, h / 2, (d / 2 - 0.064) * f) });
    }
    const back = -d / 2;
    const lx = w * 0.24 * s;
    const shelf = row % 2 && h > 5.61 ? 4.6 : 1.7;
    const shutter = P.slab(0.431, 1.619, 0.104);
    for (const side of [-1, 1]) kit.add(shutter, { ...paint, matrix: place(lx + 0.909 * side, shelf, back - 0.092) });
    kit.add(P.slab(1.661, 0.331, 0.643), { ...M.brick, matrix: place(lx, shelf - 0.845, back - 0.316) });
    kit.add(P.slab(1.721, 0.145, 0.69), { ...bone, matrix: place(lx, shelf - 0.677, back - 0.316) });
    for (let bud = 0; bud < 4; ++bud) {
      const by = shelf - 0.569;
      const bx = lx + (bud - 1.5) * 0.371;
      kit.add(P.sphere(0.268, 7, 4), { color: '#3f995e', outline: 0, matrix: place(bx, by, back - 0.341) });
      kit.add(P.sphere(0.155, 6, 4), { color: ['#ff6c7e', '#ffbb2e', '#ffebca'][(bud + row) % 3]!, emissive: 0.188, detail: 1, outline: 0, matrix: place(bx, by + 0.237, back - 0.482) });
    }
  }
  if (row % 3 === 1 && h > 6.12) {
    // An iron balcony with a timber rail.
    const ww = w * 0.78;
    const y = 3.145;
    kit.add(P.slab(ww + 0.451, 0.258, 1.192), { ...bone, matrix: place(0, y, d / 2 + 0.49) });
    kit.add(P.slab(ww + 0.396, 0.152, 0.216), { ...paint, matrix: place(0, y + 0.992, d / 2 + 1.031) });
    for (let i = 0; i <= 8; ++i) kit.add(P.slab(0.084, 0.947, 0.09), { ...M.navy, outline: 0, matrix: place(ww * (i / 8 - 0.5), y + 0.54, d / 2 + 1.023) });
  } else {
    const dw = 0.083 * w;
    for (let i = -4; i < 5; ++i) {
      const cloth = i % 2 ? bone : paint;
      const roofAt = place(i * dw, 2.887, -d / 2 - 0.607);
      kit.add(P.slab(dw, 0.106, 1.442), { ...cloth, matrix: roofAt.multiply(at(0, 0, 0, [-0.348, 0, 0])) });
      kit.add(P.slab(dw, 0.349, 0.124), { ...cloth, matrix: place(i * dw, 2.508, -d / 2 - 1.241) });
    }
  }
}
