import * as THREE from 'three';
import { at, Kit, M, P, Pattern, V, rod } from '../machines/common.ts';
import { star } from '../geometry/insignia.ts';
import type { SceneContext } from './types.ts';
import type { SetPieces } from './pieces.ts';

const pi = Math.PI;
const flat: [number, number, number] = [pi / 2, 0, 0];
const gold = { ...M.brass, color: '#f2b951', emissive: 0.157, outline: 0 };
const dark = { ...M.iron, color: '#17162a', outline: 0 };
const white = { ...M.cream, color: '#fff5db', outline: 0 };
const black = { ...M.rubber, color: '#181529', outline: 0 };
const pin = { ...gold, detail: 1 };

/** Spliced brass and mahogany inlay. The tiny successive frames tell the story of a seed. */
export function stageFloor(kit: Kit): void {
  const wheel = (r: number, w: number, y: number, paint: typeof gold | typeof white | typeof black) =>
    kit.add(P.torus(r, w, 5, 82), { ...paint, matrix: at(0, y, 0, flat) });
  wheel(3.355, 0.063, 0.042, gold);
  wheel(3.529, 0.022, 0.034, gold);
  wheel(6.529, 0.028, 0.039, gold);
  wheel(6.674, 0.038, 0.034, gold);
  wheel(9.566, 0.031, 0.034, gold);
  wheel(11.47, 0.047, 0.035, gold);
  wheel(12.599, 0.052, 0.043, gold);
  // Warm faceted sunburst. Keep all y values above the varnished wood top at 0.02.
  const burst = star(22, 0.55);
  kit.add(burst, { ...gold, color: '#c98130', emissive: 0.055, matrix: at(0, 0.053, 0, [-pi / 2, 0, 0], [6.4, 6.4, 0.06]) });
  kit.add(star(22, 0.55), { ...M.deepRed, outline: 0, matrix: at(0, 0.078, 0, [-pi / 2, 0, 0], [5.807, 5.807, 0.033]) });
  const film = new THREE.RingGeometry(9.565, 11.47, 96);
  kit.add(film, { ...black, gloss: 0.52, matrix: at(0, 0.045, 0, [-pi / 2, 0, 0]) });
  const gleam = star(4, 0.349);
  for (let i = 0; i < 40; ++i) {
    const a = i * pi / 20;
    const place = at(10.517 * Math.sin(a), 0.056, 10.517 * Math.cos(a), [0, a, 0]);
    const local = (m: THREE.Matrix4) => place.clone().multiply(m);
    kit.add(P.slab(1.459, 0.012, 1.203), { ...M.deepRed, outline: 0, color: i % 2 ? '#692130' : '#813127', matrix: place });
    if (i % 2 === 0) kit.add(gleam, { ...gold, matrix: local(at(0, 0.017, 0, [-pi / 2, 0, 0], [0.442, 0.527, 0.022])) });
    else if (i % 4 === 1) {
      kit.add(P.sphere(0.253, 9, 6), { ...M.butter, outline: 0, matrix: local(at(0, 0.017, 0, [0, 0.65, 0], [1.09, 0.08, 1.411])) });
    } else {
      for (const s of [-1, 0, 1]) kit.add(P.sphere(0.241, 8, 5), { ...white, matrix: local(at(s * 0.235, 0.017, s === 0 ? -0.125 : 0.119, [0, s * 0.624, 0], [1, 0.097, 1.24])) });
    }
    for (const s of [-1, 1]) {
      kit.add(P.slab(0.256, 0.012, 0.159), { ...pin, matrix: local(at(-0.343 * s, 0.002, -0.759)) });
      kit.add(P.slab(0.256, 0.012, 0.159), { ...pin, matrix: local(at(0.396 * s, 0.002, 0.766)) });
    }
  }
  // Thick metal light fittings instead of bare globes.
  for (let i = 0; i < 28; ++i) {
    const a = i * pi / 14;
    kit.add(P.puck(0.494, 0.445, 0.185, 16, 0.035), { ...M.brass, matrix: at(Math.cos(a) * 13.25, 0.023, Math.sin(a) * 13.25) });
  }
}

export function bucketTrim(kit: Kit): void {
  for (const [r, y] of [[2.819, 0.263], [2.894, 0.521], [3.716, 4.024], [3.772, 4.312]] as const) {
    kit.add(P.torus(r, 0.044, 7, 62), { ...gold, matrix: at(0, y, 0, flat) });
  }
  for (let i = 0; i < 18; ++i) {
    const a = (i + 0.5) * pi / 9;
    const pivot = at(3.392 * Math.sin(a), 2.52, 3.392 * Math.cos(a), [0, a, 0]);
    if (i > 0 && i < 17) {
      kit.add(star(4, 0.248), { ...gold, matrix: pivot.multiply(at(0, 0, 0, [0.236, 0, 0], [0.364, 0.698, 0.191])) });
    }
    for (const end of [-1, 1]) {
      const r = end === 1 ? 3.771 : 2.864;
      kit.add(P.sphere(0.088, 8, 6), { ...pin, matrix: at(Math.sin(a) * r, end === 1 ? 4.163 : 0.399, Math.cos(a) * r) });
    }
  }
}

/** Real rotating reels and a lens, so even a still photograph has a clue to the rewind gag. */
function spool(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.puck(0.671, 0.701, 0.289, 24, 0.033), { ...M.darkIron, matrix: at(0, 0, -0.141, flat) });
  for (const s of [-1, 1]) {
    kit.add(P.puck(0.817, 0.812, 0.082, 28, 0.012), { ...M.brass, matrix: at(0, 0, 0.138 * s, [s * pi / 2, 0, 0]) });
    kit.add(P.torus(0.747, 0.022, 6, 28), { ...M.chrome, outline: 0, matrix: at(0, 0, 0.218 * s) });
    for (let i = 0; i < 6; ++i) {
      const a = i * pi / 3;
      kit.add(P.puck(0.166, 0.166, 0.054, 12, 0.014), { ...dark, matrix: at(Math.sin(a) * 0.474, Math.cos(a) * 0.474, 0.181 * s, [s * pi / 2, 0, 0]) });
    }
  }
  kit.add(P.puck(0.221, 0.188, 0.159, 16, 0.022), { ...M.red, matrix: at(0, 0, 0.159, flat) });
  kit.add(P.puck(0.094, 0.083, 0.071, 6, 0.008), { ...M.chrome, matrix: at(0, 0, 0.296, flat) });
  return kit.build();
}

function lantern(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.box(2.436, 1.62, 1.204, 0.197, 3), { ...M.navy, color: '#23283d', matrix: at(0, 0.82, 0) });
  kit.add(P.box(2.163, 1.343, 0.072, 0.032, 2), { ...M.red, color: '#aa2426', matrix: at(0, 0.818, 0.609) });
  kit.add(P.box(1.965, 1.141, 0.065, 0.032, 2), { ...M.navy, color: '#303145', pattern: Pattern.Leather, matrix: at(0, 0.815, 0.643) });
  for (let i = 0; i < 6; ++i) kit.add(P.slab(0.068, 0.581, 0.039), { ...black, matrix: at(-0.792 + i * 0.137, 0.799, 0.67) });
  kit.add(P.puck(0.17, 0.189, 0.149, 14, 0.029), { ...gold, matrix: at(0.421, 0.812, 0.631, flat) });
  kit.add(P.sphere(0.111, 9, 7), { ...M.coal, matrix: at(0.428, 0.823, 0.764) });
  kit.add(P.puck(0.397, 0.51, 0.983, 24, 0.051), { ...M.brass, pattern: Pattern.Knurl, matrix: at(0.904, 0.944, 0, [0, 0, -pi / 2]) });
  kit.add(P.puck(0.531, 0.544, 0.151, 24, 0.037), { ...M.iron, matrix: at(1.754, 0.944, 0, [0, 0, -pi / 2]) });
  kit.add(P.sphere(0.424, 17, 12), { ...M.glow, matrix: at(1.886, 0.944, 0, [0, 0, 0], [0.387, 1, 1]) });
  for (const s of [-1, 1]) rod(kit, V(0, 1.24, 0), V(s * 0.926, 2.233, 0), 0.159, M.iron);
  return kit.build();
}

function tripod(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.puck(0.484, 0.508, 0.179, 16, 0.028), { ...M.brass, matrix: at(0, 1.857, 0) });
  for (let i = 0; i < 3; ++i) {
    const a = i * pi * 2 / 3;
    const p = (r: number, y: number) => V(r * Math.sin(a), y, r * Math.cos(a));
    rod(kit, p(0.23, 1.92), p(0.879, 0.16), 0.097, M.wood);
    rod(kit, p(0.78, 0.44), p(0.903, 0.115), 0.119, gold);
    rod(kit, p(0.587, 0.94), V(0, 0.676, 0), 0.042, M.iron);
    kit.add(P.sphere(0.151, 9, 6), { ...black, matrix: at(...p(0.904, 0.147).toArray()) });
  }
  return kit.build();
}

export function projectorToy(pieces: SetPieces): { position: THREE.Vector3; update(ctx: SceneContext, t: number, rewind: number): void } {
  const stand = pieces.group(undefined, -7.151, 0.081, 2.779);
  stand.rotation.y = -0.476;
  stand.scale.setScalar(1.086);
  pieces.part(tripod(), stand);
  const box = pieces.group(stand, 0, 2.036, 0);
  pieces.part(lantern(), box);
  const disc = spool();
  const a = pieces.part(disc, box);
  const b = pieces.part(disc, box);
  a.position.set(-0.926, 2.233, 0);
  b.position.set(0.926, 2.233, 0);
  const focus = V(stand.position.x, 3.659, stand.position.z);
  return {
    position: focus,
    update(ctx, t, rewind) {
      stand.position.y = Math.max(0.081, ctx.ground(stand.position.x, stand.position.z));
      focus.y = stand.position.y + 3.578;
      a.rotation.z = -t * 3.477;
      b.rotation.z = -t * 2.196;
      box.rotation.z = 0.065 + 0.028 * Math.sin(1.422 * t) + (ctx.director.calm ? 0 : rewind * 0.236);
    },
  };
}

export function slate(pieces: SetPieces): (time: number, shutter: number, calm: boolean) => void {
  const card = new Kit();
  const top = new Kit();
  const base = pieces.group(undefined, 7.347, 0.086, 2.417);
  base.rotation.set(-0.273, -0.384, -0.012);
  card.add(P.box(3.272, 2.201, 0.144, 0.057, 2), { ...black, matrix: at(0, 1.113, 0) });
  const striped = (kit: Kit, y: number, s: number) => {
    kit.add(P.box(3.323, 0.361, 0.209, 0.054, 2), { ...dark, matrix: at(0, y, 0) });
    for (let i = -3; i <= 3; ++i) kit.add(P.slab(0.219, 0.391, 0.022), { ...white, matrix: at(i * 0.456, y, 0.105, [0, 0, -s * 0.549]) });
  };
  striped(card, 2.072, 1);
  striped(top, 0.196, -1);
  for (const y of [0.445, 1.174]) card.add(P.slab(3.104, 0.041, 0.027), { ...white, matrix: at(0, y, 0.083) });
  for (const x of [-0.657, 0.622]) card.add(P.slab(0.041, 0.717, 0.029), { ...white, matrix: at(x, 0.825, 0.084) });
  for (let i = 0; i < 3; ++i) card.add(star(5, 0.488), { ...gold, matrix: at(i * 0.527 - 0.529, 1.541, 0.096, [0, 0, 0], i === 1 ? 0.292 : 0.191) });
  for (let i = 0; i < 3; ++i) for (let j = 0; j <= i; ++j) {
    card.add(P.slab(0.069, 0.382, 0.044), { ...white, matrix: at((i - 1) * 1.035 + (j - i / 2) * 0.198, 0.823, 0.084, [0, 0, -0.24]) });
  }
  card.add(P.box(0.462, 0.732, 0.154, 0.067, 2), { ...M.iron, matrix: at(-1.429, 2.323, 0.107) });
  card.add(P.sphere(0.117, 10, 8), { ...gold, matrix: at(-1.429, 2.342, 0.177) });
  card.add(P.box(0.551, 0.264, 1.176, 0.068, 2), { ...M.wood, matrix: at(0, 0.22, -0.486) });
  const hinge = pieces.group(base, -1.454, 2.267);
  const upper = pieces.part(top.build(), hinge);
  upper.position.x = 1.454;
  pieces.part(card.build(), base);
  return (time, shutter, calm) => {
    const phase = time % 7.33;
    hinge.rotation.z = calm ? 0.19 : 0.223 + 0.101 * Math.sin(time * 1.345) + (phase > 6.8 ? (phase - 6.8) * 0.693 : 0);
    if (!calm && (phase < 0.61 || shutter > 0.1)) hinge.rotation.z *= Math.min(1, phase * 1.836) * (1 - shutter);
  };
}

/** A physical tin biplane travels between curtain and projection. The pilot's scarf
 * and propeller have separate pivots, all in the scene's existing instanced rig. */
export function skyMail(pieces: SetPieces): (time: number, reel: number, torn: boolean) => void {
  const plane = pieces.group();
  const body = new Kit();
  const red = { ...M.red, emissive: 0.279 };
  const cream = { ...white, emissive: 0.389 };
  const yellow = { ...M.butter, emissive: 0.323 };
  body.add(P.lathe([[0, -3.814], [0.264, -3.661], [0.561, -1.7], [0.842, 0.06], [0.861, 1.439], [0.72, 2.526], [0, 2.61]], 24, 0.198, 3), { ...red, matrix: at(0, 0, 0, [0, 0, -pi / 2]) });
  body.add(P.puck(0.841, 0.823, 0.402, 24, 0.08), { ...white, matrix: at(1.94, 0, 0, [0, 0, -pi / 2]) });
  body.add(P.sphere(0.753, 17, 11), { ...M.navy, matrix: at(2.259, 0, 0, [0, 0, 0], [0.73, 1, 1]) });
  body.add(P.sphere(1.369, 16, 8), { ...red, matrix: at(-3, 0.686, 0, [0, 0, 0.319], [0.543, 0.876, 0.143]) });
  body.add(star(5, 0.489), { ...cream, matrix: at(-3.071, 1.061, 0.184, [0, 0, 0.167], 0.361) });
  body.add(P.sphere(1.769, 16, 8), { ...yellow, matrix: at(-2.852, 0.148, 0, [0, 0, 0], [0.581, 0.086, 1]) });
  for (const s of [-1, 1]) {
    const dx = s * 0.676;
    body.add(P.sphere(2.548, 22, 10), { ...yellow, matrix: at(0.961, 0.544 + s * 1.076, 0, [0, 0.032, 0], [0.5, 0.098, 1]) });
    for (const z of [-1, 1]) rod(body, V(0.956 + dx, -0.555, z * 1.575), V(0.941 - dx, 1.573, z * 1.578), 0.055, dark);
    rod(body, V(0.502, -0.451, 0.282 * s), V(1.11, -1.589, 0.912 * s), 0.093, dark);
    body.add(P.puck(0.526, 0.526, 0.21, 18, 0.046), { ...black, matrix: at(1.103, -1.681, 0.879 * s, [s * pi / 2, 0, 0]) });
    body.add(P.puck(0.304, 0.304, 0.093, 18, 0.025), { ...cream, matrix: at(1.103, -1.681, 1.072 * s, [s * pi / 2, 0, 0]) });
    body.add(P.sphere(0.219, 12, 8), { ...M.copper, matrix: at(1.103, -1.681, 1.151 * s) });
  }
  // Tiny aviator. His goggles, kerchief and beak stay a few pixels wide on a phone.
  body.add(P.puck(0.59, 0.661, 0.313, 16, 0.061), { ...M.navy, matrix: at(-0.957, 0.421, 0) });
  body.add(P.sphere(0.841, 18, 11), { ...yellow, matrix: at(-1.005, 1.415, 0, [0, 0, 0], [1.06, 1, 1]) });
  body.add(P.sphere(0.872, 18, 11), { ...M.navy, matrix: at(-1.155, 1.856, -0.081, [0, 0, -0.107], [1, 0.663, 1.01]) });
  body.add(P.sphere(0.383, 12, 7), { ...M.coal, matrix: at(-0.18, 1.276, 0.101, [0, 0, 0], [1, 0.461, 0.737]) });
  for (const s of [-1, 1]) {
    body.add(P.sphere(0.28, 12, 8), { ...dark, matrix: at(-0.653, 1.653, 0.719 * s) });
    body.add(P.torus(0.277, 0.055, 6, 16), { ...gold, matrix: at(-0.653, 1.653, 0.829 * s, [0, s * 0.266, 0]) });
    body.add(P.sphere(0.071, 8, 6), { ...M.bulb, matrix: at(-0.591, 1.731, 0.991 * s) });
  }
  body.add(P.torus(0.657, 0.116, 6, 16), { ...red, matrix: at(-1.012, 0.881, 0, flat) });
  pieces.part(body.build(), plane, { shadow: false });

  const blade = new Kit();
  for (const s of [-1, 1]) blade.add(P.sphere(0.96, 12, 7), { ...cream, matrix: at(0, 0.94 * s, 0, [0, s * 0.236, 0], [0.087, 1, 0.21]) });
  blade.add(P.sphere(0.356, 13, 9), red);
  const propeller = pieces.part(blade.build(), plane, { shadow: false });
  propeller.position.set(2.871, 0, 0);
  const silk = new Kit();
  silk.add(P.tube([V(0, 0, 0), V(-0.917, 0.497, 0.247), V(-1.826, 0.227, 0.361), V(-2.69, 0.764, 0.372)], 0.174, 19, 7), { ...red, pattern: Pattern.Fabric });
  const scarf = pieces.part(silk.build(), plane, { shadow: false });
  scarf.position.set(-1.472, 0.891, 0.614);
  return (time, reel, torn) => {
    const leg = ((time + 6) / 14.66 % 2 + 2) % 2;
    const s = leg < 1 ? 1 : -1;
    const u = leg % 1;
    plane.visible = !torn && reel > 1.85 && u < 0.935;
    if (!plane.visible) return;
    const x = s * (u * 82 - 38);
    const h = 21.2 + 3.02 * Math.sin(2 * pi * u) + 1.249 * Math.cos(time * 0.947);
    plane.position.set(x, h, -40.968);
    plane.rotation.set(0.211 * Math.sin(time * 1.4), s > 0 ? -0.232 : pi + 0.232, s * 0.189 * Math.cos(2 * pi * u));
    plane.scale.setScalar(1.393 * Math.max(0.001, Math.min(1, (reel - 1.85) / 0.15)));
    propeller.rotation.x = time * 27;
    scarf.rotation.z = Math.sin(7.2 * time) * 0.146;
  };
}
