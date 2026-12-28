import * as THREE from 'three';
import type { Spring } from '../../motion/ease.ts';
import type { Rng } from '../../motion/rng.ts';
import { at, Kit, P, Pattern, type Paint } from '../geometry/kit.ts';
import { star } from '../geometry/insignia.ts';
import { createFlakeGeometry } from '../geometry/popcorn.ts';
import type { SignStyle } from '../materials/sign.ts';

export { at, Kit, P, Pattern };
export type { Paint };

export interface UnitHost {
  rng: Rng;
  /** Launches a popcorn piece from a machine; the world limits how many fly at once. */
  launch(x: number, y: number, z: number): void;
  /** Height of the popcorn surface, so machines can sink into a rising heap. */
  heightAt(x: number, z: number): number;
  flash(x: number, y: number, z: number, size: number): void;
  smoke(x: number, y: number, z: number, size: number): void;
  caramel(x: number, y: number, z: number, size: number): void;
  ember(x: number, y: number, z: number, size: number): void;
  /** A ring of dust thrown out along the ground. */
  dust(x: number, y: number, z: number, size: number): void;
  sparkle(x: number, y: number, z: number, size: number): void;
  /** Something heavy landed: the camera feels it. */
  thump(): void;
  onCannonFired(x: number, y: number, z: number): void;
  /** A machine's own working noise; the world keeps these from piling up. */
  sound(name: string, x: number, y: number, z: number): void;
  /** True when the player asked for reduced motion. */
  readonly calm: boolean;
}

export interface UnitState {
  /** Seconds since this machine started arriving; negative while it waits its turn. */
  age: number;
  /** Progress through the entrance, 1 once it is finished. */
  enter: number;
  /** How many of the entrance's timed events have happened. */
  beat: number;
  /** How far from its spot the entrance has it, along its own length. */
  enterX: number;
  /** Seconds until the next work cycle fires, out of `period`. */
  timer: number;
  period: number;
  /** Real seconds since the last shot, for the delayed spill at the end of a motion. */
  sinceShot: number;
  hop: Spring;
  /** 1 at the moment of firing, fading quickly. */
  shake: number;
  /** 1 at the moment of firing, fading slowly: doors, lids and other follow-through. */
  kick: number;
  spin: number;
  lidSpin: number;
  /** 0 standing clear, 1 swallowed by the heap; negative until first placed. */
  sunk: number;
  /** Number of production milestones reached, including the repeat awards after 100. */
  rank: number;
  /** Progress through an upgrade; negative while it waits, 1 when done. */
  morph: number;
  /** How far a machine on a path has rolled, in its own units, for turning its wheels. */
  travel: number;
  /** Squash and stretch after the player pokes it: dips below 0, overshoots, settles. */
  poke: Spring;
  /** 0 to 1 while the pointer rests on it. */
  hover: number;
}

export type PutPart = (part: number, matrix: THREE.Matrix4) => void;

export interface MachineSign {
  text: string;
  style: SignStyle;
  width: number;
  height: number;
  matrix: THREE.Matrix4;
  /** The moving part the sign rides on. */
  part?: number;
}

export interface UnitDef {
  parts: Array<() => THREE.BufferGeometry>;
  /** Small inner parts skip the shadow pass; nobody can see their shadows. */
  shadowParts?: number;
  /** How many leading parts get an outline; small moving parts look better, and cost less, without. */
  inkParts?: number;
  /** Set when articulated equipment reaches past the main shell. */
  reach?: number;
  /** Seconds between work cycles. */
  interval: [number, number];
  tints?: string[];
  muzzle: [number, number, number];
  /** A train's following cars spill from the load, away from the engine's stack. */
  wagonMuzzle?: [number, number, number];
  /** Batch delivery beats after the sound and recoil. Coordinates follow that frame's
   * machine or the given moving part. By default a single flake leaves the muzzle at once. */
  release?: readonly { after: number; at: [number, number, number]; part?: number }[];
  signs?: MachineSign[];
  /** Mount for the bronze pin, silver rosette and gold star. Faces +Z after `ry`. */
  badge?: { at: [number, number, number]; size: number; ry?: number; rx?: number };
  /** For machines on a path: the track, in pieces laid one after another when the first arrives. */
  track?(path: import('../scenes/types.ts').UnitPath): THREE.BufferGeometry[];
  /** Chunked generator form of `track`, yielding periodically so background builds never stall. */
  trackSteps?(path: import('../scenes/types.ts').UnitPath): Generator<void, THREE.BufferGeometry[], void>;
  pose(st: UnitState, time: number, index: number, tier: number, base: THREE.Matrix4, put: PutPart): void;
  fire?(st: UnitState, host: UnitHost, x: number, y: number, z: number, scale: number, index: number): void;
}

/** A small copper button with the silhouette of a corn cob, awarded to the first ten. */
export function cornPin(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.puck(0.375, 0.326, 0.075, 16, 0.014), { ...M.copper, matrix: at(0, 0, 0, [Math.PI / 2, 0, 0]) });
  kit.add(P.puck(0.285, 0.276, 0.026, 16, 0.01), { ...M.deepRed, outline: 0, matrix: at(0, 0, 0.07, [Math.PI / 2, 0, 0]) });
  kit.add(P.sphere(0.115, 7, 5), { ...M.butter, outline: 0, matrix: at(0, 0.04, 0.099, [0, 0, -0.22], [1, 1.54, 0.4]) });
  for (const s of [-1, 1]) kit.add(P.sphere(0.055, 6, 4), { ...M.cream, outline: 0, matrix: at(s * 0.08, -0.091, 0.132, [0, 0, -s * 0.82], [1, 2.6, 0.4]) });
  return kit.build();
}

/** At 75 a pair of pinions unfolds around the silver or gold star. */
export function pinions(): THREE.BufferGeometry {
  const kit = new Kit();
  for (const s of [-1, 1]) {
    for (let j = 0; j < 3; ++j) {
      kit.add(P.box(0.51 - j * 0.093, 0.081, 0.045, 0.021, 1), {
        ...M.brass, emissive: 0.16, outline: 0, matrix: at(s * (0.53 - j * 0.047), 0.13 - j * 0.108, 0.055, [0, 0, s * 0.24]),
      });
    }
  }
  return kit.build();
}

/** The milestone rosette: a pressed medal with a star, a pleated ring and two ribbon tails. */
export function rosette(gold: boolean): THREE.BufferGeometry {
  const kit = new Kit();
  const metal = gold ? paint(M.brass, { color: '#f2c14e', gloss: 0.95 }) : paint(M.chrome, { color: '#e4e9f0' });
  const ribbon = gold ? { ...M.canvasRed, color: '#d8313a' } : { ...M.canvasRed, color: '#3d6fd6' };
  // Ribbon tails hang below and behind the medal.
  for (const side of [-1, 1]) kit.add(P.box(0.26, 0.62, 0.02, 0.01, 1), { ...ribbon, matrix: at(side * 0.13, -0.32, -0.03, [0, 0, side * 0.32]) });
  // One alternating fold per pleat. All folds meet at the metal bezel.
  const folds: number[] = [];
  const pleat = (i: number, inner: boolean) => {
    const a = i * Math.PI / 16;
    const r = inner ? 0.23 : i % 2 ? 0.392 : 0.46;
    return [Math.cos(a) * r, Math.sin(a) * r, i % 2 ? -0.02 : 0.04];
  };
  for (let i = 0; i < 32; ++i) {
    const a = pleat(i, false), b = pleat(i + 1, false);
    const c = pleat(i, true), d = pleat(i + 1, true);
    folds.push(...a, ...b, ...c, ...c, ...b, ...d);
  }
  const fabric = new THREE.BufferGeometry();
  fabric.setAttribute('position', new THREE.Float32BufferAttribute(folds, 3));
  fabric.computeVertexNormals();
  kit.add(fabric, { ...ribbon, sheen: 0.7, outline: 0 });
  kit.add(P.puck(0.305, 0.285, 0.075, 24, 0.02), { ...metal, matrix: at(0, 0, 0, [Math.PI / 2, 0, 0]) });
  kit.add(P.torus(0.267, 0.025, 6, 24), { ...metal, outline: 0, matrix: at(0, 0, 0.072) });
  kit.add(P.sphere(0.245, 16, 6), { ...M.navy, outline: 0, matrix: at(0, 0, 0.072, [0, 0, 0], [1, 1, 0.15]) });
  kit.add(star(5, 0.52), { ...metal, emissive: 0.21, outline: 0, matrix: at(0, 0, 0.115, [0, 0, 0], 0.231) });
  return kit.build();
}

export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How far through its work cycle a machine is, 0 just after firing to 1 about to fire. */
export const cycleOf = (st: UnitState): number => Math.min(1, Math.max(0, 1 - st.timer / st.period));

/** Wind-up in the last part of the cycle. */
export const windUp = (st: UnitState, from = 0.72): number => smooth(from, 1, cycleOf(st));

export const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const child = new THREE.Matrix4();
const local = new THREE.Matrix4();
const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler();
const size = new THREE.Vector3();

/** Places a part relative to the machine. Returned scratch matrix lives until the next call. */
export function putLocal(base: THREE.Matrix4, put: PutPart, part: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 {
  euler.set(rx, ry, rz);
  quat.setFromEuler(euler);
  local.compose(pos.set(x, y, z), quat, size.set(sx, sy, sz));
  child.multiplyMatrices(base, local);
  put(part, child);
  return child;
}

export const putIf = (put: PutPart, part: number, shown: boolean, base: THREE.Matrix4): void => put(part, shown ? base : HIDDEN);

export const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The workshop's material shelf. */
export const M = {
  chrome: { color: '#d3dce6', gloss: 0.92, metal: 1, pattern: Pattern.Brushed, wear: 0.2, smudge: 0.55, fixedColor: true },
  steel: { color: '#98a4b2', gloss: 0.68, metal: 1, pattern: Pattern.Brushed, wear: 0.45, smudge: 0.35, fixedColor: true },
  iron: { color: '#35333e', gloss: 0.5, metal: 0.8, wear: 0.75, fixedColor: true },
  darkIron: { color: '#24232b', gloss: 0.42, metal: 0.7, wear: 0.6, fixedColor: true },
  brass: { color: '#e4b252', gloss: 0.84, metal: 1, wear: 0.3, smudge: 0.4, fixedColor: true },
  copper: { color: '#dc8750', gloss: 0.82, metal: 1, wear: 0.35, smudge: 0.4, fixedColor: true },
  red: { color: '#d62f38', gloss: 0.86, coat: 0.5, pattern: Pattern.Enamel, wear: 0.3, smudge: 0.2, fixedColor: true },
  deepRed: { color: '#9c1f2a', gloss: 0.7, coat: 0.3, pattern: Pattern.Enamel, wear: 0.3, smudge: 0.2, fixedColor: true },
  cream: { color: '#f6e7cb', gloss: 0.72, coat: 0.3, pattern: Pattern.Enamel, wear: 0.25, smudge: 0.2, fixedColor: true },
  butter: { color: '#ffc63f', gloss: 0.8, coat: 0.4, pattern: Pattern.Enamel, wear: 0.3, smudge: 0.2, fixedColor: true },
  teal: { color: '#2b9c93', gloss: 0.78, coat: 0.35, pattern: Pattern.Enamel, wear: 0.3, smudge: 0.2, fixedColor: true },
  navy: { color: '#27305e', gloss: 0.72, coat: 0.3, pattern: Pattern.Enamel, wear: 0.3, smudge: 0.2, fixedColor: true },
  wood: { color: '#ad6f3e', gloss: 0.32, pattern: Pattern.Wood, wear: 0.4, fixedColor: true },
  darkWood: { color: '#6d3f24', gloss: 0.3, pattern: Pattern.Wood, wear: 0.4, fixedColor: true },
  rubber: { color: '#25242b', gloss: 0.18, pattern: Pattern.Rubber, fixedColor: true },
  canvasRed: { color: '#d8313a', gloss: 0.12, pattern: Pattern.Fabric, fixedColor: true },
  canvasCream: { color: '#fff0d4', gloss: 0.12, pattern: Pattern.Fabric, fixedColor: true },
  brick: { color: '#bd5f43', gloss: 0.12, pattern: Pattern.Brick, fixedColor: true },
  concrete: { color: '#b7ad9f', gloss: 0.1, pattern: Pattern.Plaster, fixedColor: true },
  windowPane: { color: '#2b3d58', gloss: 0.95, coat: 0.9, metal: 0.25, outline: 0, fixedColor: true },
  glass: { color: '#c6ecf6', glass: true, thickness: 0.07 },
  glassWarm: { color: '#ffe3b4', glass: true, thickness: 0.07 },
  // No ink: a dark line round every little puff turned whole piles grey.
  popcorn: { color: '#ffefc2', gloss: 0.08, emissive: 0.56, soft: 0.55, outline: 0, fixedColor: true },
  bulb: { color: '#fff0c2', emissive: 1, outline: 0, fixedColor: true },
  glow: { color: '#ffd691', emissive: 0.75, outline: 0, fixedColor: true },
  coal: { color: '#ff7a2a', emissive: 0.95, outline: 0, fixedColor: true },
  dark: { color: '#1d1a22', gloss: 0.2, outline: 0, fixedColor: true },
} satisfies Record<string, Paint>;

export const paint = (base: Paint, extra: Partial<Paint>): Paint => ({ ...base, ...extra });

/** An enamel dial. Zero is at the top, operating range ±120 degrees.
 * Origin lies on the face, with a separate red hand driven by the machine. */
export function dial(kit: Kit, frame: THREE.Matrix4, housing: Paint = M.brass): void {
  const place = (local: THREE.Matrix4) => frame.clone().multiply(local);
  kit.add(P.lathe([[0, -0.33], [0.94, -0.33], [1, -0.24], [1, 0.02], [0.88, 0.08], [0.81, 0], [0, 0]], 20, 0, 1),
    { ...housing, matrix: place(at(0, 0, 0, [Math.PI / 2, 0, 0])) });
  kit.add(P.sphere(0.86, 18, 5), { ...M.cream, emissive: 0.32, outline: 0, matrix: place(at(0, 0, 0.003, [0, 0, 0], [1, 1, 0.05])) });
  for (let i = -6; i <= 6; i++) {
    const angle = -i * Math.PI / 9;
    kit.add(P.slab(0.062, i % 3 ? 0.12 : 0.21, 0.032), {
      ...(i >= 4 ? M.red : M.navy), outline: 0, matrix: place(at(-0.68 * Math.sin(angle), 0.68 * Math.cos(angle), 0.054, [0, 0, angle])),
    });
  }
  kit.add(P.slab(0.39, 0.09, 0.03), { ...M.teal, outline: 0, matrix: place(at(0, -0.44, 0.05)) });
}

export function needle(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.slab(0.086, 0.91, 0.051), { ...M.red, outline: 0, matrix: at(0, 0.245, 0.105) });
  kit.add(P.sphere(0.134, 9, 5), { ...M.navy, outline: 0, matrix: at(0, 0, 0.133) });
  return kit.build();
}

/** Needle winds clockwise over the batch, quivers near pressure and bounces back at release. */
export function pressure(st: UnitState): number {
  return (0.5 - cycleOf(st)) * 4.08 + windUp(st, 0.81) * Math.sin(st.spin * 14) * 0.084 -
    st.shake * Math.sin((1 - st.shake) * 10) * 0.34;
}

/** A straight rod between two points. */
export function rod(kit: Kit, a: THREE.Vector3, b: THREE.Vector3, radius: number, material: Paint, radial = 8): void {
  kit.add(P.tube([a, b], radius, 1, radial), material);
}

/** Three miniature sculpted popcorn prototypes (2 butterfly + 1 mushroom, 180 tris each). */
const MINI_FLAKE_SHAPES = [0, 1, 3] as const;
const miniFlakeCache: Array<{ geometry: THREE.BufferGeometry; shade: Float32Array }> = [];

function miniFlake(variant: number): { geometry: THREE.BufferGeometry; shade: Float32Array } {
  const idx = ((variant % MINI_FLAKE_SHAPES.length) + MINI_FLAKE_SHAPES.length) % MINI_FLAKE_SHAPES.length;
  let cached = miniFlakeCache[idx];
  if (!cached) {
    const geometry = createFlakeGeometry(MINI_FLAKE_SHAPES[idx]!, 2);
    const shade = (geometry.getAttribute('aShade') as THREE.BufferAttribute).array as Float32Array;
    cached = { geometry, shade };
    miniFlakeCache[idx] = cached;
  }
  return cached;
}

const puffCreamHi = new THREE.Color('#fff9e4');
const puffButter = new THREE.Color('#f7cc76');
const puffCrease = new THREE.Color('#df902a');
const puffHull = new THREE.Color('#9e5420');

/** Scattered sculpted popcorn pieces with baked crease warmth, toasted hull spots and crevice AO. */
export function puffs(kit: Kit, x: number, y: number, z: number, spreadX: number, spreadZ: number, count: number, size: number, seed = 1, material: Paint = M.popcorn): void {
  let s = seed * 9301 + 49297;
  const next = (): number => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  for (let i = 0; i < count; i += 1) {
    const a = next() * Math.PI * 2;
    const r = Math.sqrt(next());
    const cx = x + Math.cos(a) * r * spreadX;
    const cz = z + Math.sin(a) * r * spreadZ;
    const cy = y + (1 - r) * size * 2.1 + next() * size * 0.45;
    const proto = miniFlake(i + seed);
    const shadeArr = proto.shade;
    const scale = size * (0.94 + next() * 0.34);
    const rx = next() * Math.PI * 2;
    const ry = next() * Math.PI * 2;
    const rz = next() * Math.PI * 2;
    const sx = scale * (0.92 + next() * 0.16);
    const sy = scale * (0.86 + next() * 0.22);
    const sz = scale * (0.92 + next() * 0.16);
    const warmth = (next() - 0.38) * 0.24;
    const pieceAo = count <= 2 ? 0.98 : 0.9 + 0.1 * (1 - r * 0.5);
    let ci = 0;
    let ai = 0;
    kit.add(proto.geometry, {
      ...material,
      outline: material.outline ?? 0,
      matrix: at(cx, cy, cz, [rx, ry, rz], [sx, sy, sz]),
      colorFn: (_p, n, out) => {
        const o = ci * 4;
        ci += 1;
        const crease = shadeArr[o]!;
        const core = shadeArr[o + 1]!;
        if (warmth > 0) out.lerp(puffButter, warmth);
        else out.lerp(puffCreamHi, -warmth * 0.7);
        const top = smooth(-0.45, 0.75, n.y);
        out.lerp(puffButter, (1 - top) * 0.26);
        out.lerp(puffCrease, Math.pow(crease, 1.25) * 0.5);
        out.lerp(puffHull, smooth(0.42, 0.88, core) * 0.58);
      },
      ao: (_p, n) => {
        const o = ai * 4;
        ai += 1;
        const crease = shadeArr[o]!;
        const topAo = 0.91 + 0.09 * smooth(-0.5, 0.6, n.y);
        return pieceAo * topAo * (1 - crease * 0.14);
      },
    });
  }
}

/** A spoked wheel in the XY plane, facing along Z. */
export function spokedWheel(kit: Kit, x: number, y: number, z: number, radius: number, rim: Paint, spokes = 10): void {
  kit.add(P.torus(radius, radius * 0.075, 8, 32), { ...M.rubber, matrix: at(x, y, z) });
  kit.add(P.torus(radius * 0.88, radius * 0.05, 6, 32), { ...rim, outline: 0.4, matrix: at(x, y, z) });
  for (let i = 0; i < spokes; i += 1) {
    kit.add(P.box(radius * 1.72, radius * 0.05, radius * 0.05, radius * 0.015, 1), { ...rim, outline: 0, matrix: at(x, y, z, [0, 0, (i / spokes) * Math.PI]) });
  }
  kit.add(P.puck(radius * 0.17, radius * 0.13, radius * 0.24, 12, 0.01), { ...M.brass, matrix: at(x, y, z - radius * 0.12, [Math.PI / 2, 0, 0]) });
}

/** Four panes and their corner posts: a display case. */
export function glassCase(kit: Kit, cx: number, y0: number, y1: number, cz: number, halfX: number, halfZ: number, post: Paint, postSize = 0.05): void {
  const h = y1 - y0;
  const midY = (y0 + y1) / 2;
  kit.add(P.box(halfX * 2 - postSize, h, 0.012, 0.004, 1), { ...M.glass, matrix: at(cx, midY, cz + halfZ) });
  kit.add(P.box(halfX * 2 - postSize, h, 0.012, 0.004, 1), { ...M.glass, matrix: at(cx, midY, cz - halfZ) });
  kit.add(P.box(0.012, h, halfZ * 2 - postSize, 0.004, 1), { ...M.glass, matrix: at(cx + halfX, midY, cz) });
  kit.add(P.box(0.012, h, halfZ * 2 - postSize, 0.004, 1), { ...M.glass, matrix: at(cx - halfX, midY, cz) });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) kit.add(P.box(postSize, h, postSize, postSize * 0.3, 1), { ...post, matrix: at(cx + sx * halfX, midY, cz + sz * halfZ) });
  }
}

/** Small round studs along a line. */
export function rivets(kit: Kit, from: THREE.Vector3, to: THREE.Vector3, count: number, radius: number, material: Paint = M.brass): void {
  for (let i = 0; i < count; i += 1) {
    const p = from.clone().lerp(to, count > 1 ? i / (count - 1) : 0.5);
    kit.add(P.sphere(radius, 6, 4), { ...material, outline: 0, detail: 2, matrix: at(p.x, p.y, p.z) });
  }
}
