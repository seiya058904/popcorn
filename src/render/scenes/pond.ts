import * as THREE from 'three';
import { Kit, M, P, Pattern, at, rod, V } from '../machines/common.ts';
import type { SetPieces } from './pieces.ts';
import type { SceneContext } from './types.ts';

const pi = Math.PI;
const Z = 51.7;
const WATER = 0.236;
const BRIDGE = -5.7;
const white = { ...M.cream, gloss: 0.42, outline: 0 };
const froth = { color: '#ccf8ff', emissive: 0.27, outline: 0, gloss: 0.88 };
const arc = (d: number) => 0.273 + (1 - d * d / 81) * 2.341;
export const inPark = (x: number, z: number) => (x / 27) ** 2 + ((z - Z) / 11.5) ** 2 < 1.095;

/** The water sits on top of a stepped oval cut from the play board. A low
 * wooden bridge leaves the centre of the town visible from street level. */
export function* boatingLake(kit: Kit, light: number): Generator<void, void, void> {
  kit.add(P.puck(1, 0.964, 0.146, 72), { ...M.concrete, color: '#eccf95', matrix: at(0, 0.029, Z, [0, 0, 0], [24.5, 1, 8.46]) });
  kit.add(P.puck(1, 1, WATER - 0.12, 72), {
    color: '#38aed3', gloss: 0.94, coat: 0.5, pattern: Pattern.Water, outline: 0,
    matrix: at(0, 0.12, Z, [0, 0, 0], [22.95, 1, 7.18]),
  });
  for (let i = 0; i < 84; ++i) {
    const a = pi * i / 42;
    const x = 23.21 * Math.cos(a), z = 7.272 * Math.sin(a);
    const tx = -23.21 * Math.sin(a), tz = 7.272 * Math.cos(a);
    const scale = Math.hypot(tx, tz) * pi / 42;
    if (Math.abs(x - BRIDGE) < 2.32) continue;
    kit.add(P.box(1, 0.539, 0.781, 0.171, 1), {
      ...M.concrete, color: i % 4 === 0 ? '#d2b58d' : '#efdbb9', outline: 0.379,
      matrix: at(x, 0.294, z + Z, [0, -Math.atan2(tz, tx), 0], [scale, 1, 1]),
    });
  }
  for (let i = 0; i < 24; ++i) {
    const d = (i - 11.5) * 0.75;
    const dy = -4.682 * d / 81;
    kit.add(P.box(3.765, 0.357, Math.hypot(1, dy) * 0.75 - 0.039, 0.058, 1), {
      ...M.wood, color: i % 3 === 0 ? '#d89455' : '#bb733e', matrix: at(BRIDGE, arc(d), d + Z, [-Math.atan(dy), 0, 0]),
    });
  }
  for (const s of [-1, 1]) {
    const x = BRIDGE + s * 1.681;
    for (const d of [-9, -6, -3, 0, 3, 6, 9]) {
      kit.add(P.puck(0.178, 0.158, arc(d) + 1.895, 9, 0.049), { ...M.red, matrix: at(x, 0, Z + d) });
      kit.add(P.sphere(0.225, 10, 6), { ...M.brass, matrix: at(x, arc(d) + 1.934, Z + d) });
      if (Math.abs(d) === 9) {
        kit.add(P.puck(0.093, 0.095, 1.181, 6), { ...M.brass, matrix: at(x, arc(d) + 1.816, Z + d) });
        kit.add(P.sphere(0.397, 9, 7), { ...M.glow, light, matrix: at(x, arc(d) + 3.029, Z + d) });
      }
    }
    for (const h of [-0.28, 0.824, 1.717]) {
      const curve = [-9, -6, -3, 0, 3, 6, 9].map((d) => V(x, arc(d) + h, Z + d));
      kit.add(P.tube(curve, h < 0 ? 0.274 : 0.124, 16, 6), h < 0 ? M.darkWood : M.red);
    }
  }
  yield;
  // Water lilies, tufted reeds and a little patch of light on the leeward bank.
  for (const a of [-2.87, -2.63, -0.354, 0.083, 0.276, 1.579, 2.361]) {
    const x = Math.cos(a), z = Math.sin(a);
    for (let j = 0; j < 5; ++j) {
      const px = 23.902 * x - (j - 2) * z * 0.58;
      const pz = 7.869 * z + (j - 2) * x * 0.429 + Z;
      const dx = Math.cos(a * 16 + j) * 0.349;
      const dz = Math.sin(j * 4.11) * 0.311;
      const top = 1.152 + j % 3 * 0.434;
      rod(kit, V(px, 0.183, pz), V(px + dx, top, pz + dz), 0.104, { color: '#5d9739', sway: 0.314 }, 5);
      kit.add(P.capsule(0.157, 0.54, 2, 6), { ...M.darkWood, sway: 0.354, matrix: at(px + dx, top, pz + dz, [dz, 0, -dx]) });
    }
    for (let k = 0; k < 3; ++k) {
      const px = 20.941 * x - z * Math.sin(2.098 * k) * 1.412;
      const pz = 5.914 * z + x * Math.sin(2.098 * k) + Z + 0.417 * (k % 2);
      kit.add(P.puck(0.647, 0.751, 0.09, 11), { color: '#48ad64', gloss: 0.55, matrix: at(px, WATER - 0.049, pz) });
      if (k > 0) continue;
      for (let n = 0; n < 5; ++n) {
        const p = 2 * pi * n / 5;
        kit.add(P.sphere(0.233, 7, 5), { ...white, color: n % 2 === 0 ? '#ffd0e5' : '#f68fa6', matrix: at(px + Math.cos(p) * 0.193, WATER + 0.217, pz + Math.sin(p) * 0.193, [0, -p, -0.751], [0.739, 1.306, 0.616]) });
      }
      kit.add(P.sphere(0.163, 7, 5), { ...M.butter, matrix: at(px, WATER + 0.273, pz) });
    }
  }
}

function duck(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.sphere(0.917, 14, 10), { ...M.butter, matrix: at(0, 0.471, 0, [0, 0, 0], [0.846, 0.819, 1.274]) });
  kit.add(P.sphere(0.73, 14, 10), { ...M.butter, matrix: at(0, 1.361, 0.536) });
  kit.add(P.sphere(0.41, 10, 7), { ...M.red, color: '#ff691e', matrix: at(0, 1.214, 1.21, [0, 0, 0], [1.118, 0.394, 0.986]) });
  kit.add(P.sphere(0.466, 9, 6), { ...M.butter, matrix: at(0, 0.8, -0.872, [-0.77, 0, 0], [0.651, 1.296, 0.769]) });
  for (const s of [-1, 1]) {
    kit.add(P.sphere(0.117, 8, 6), { ...M.dark, gloss: 0.68, matrix: at(s * 0.416, 1.492, 1.113) });
    kit.add(P.sphere(0.558, 10, 7), { ...M.butter, color: '#ffe16b', matrix: at(s * 0.628, 0.649, -0.101, [0.47, 0, 0], [0.398, 0.73, 1.232]) });
  }
  return kit.build();
}

function dinghy(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.lathe([[0, -0.363], [0.871, -0.363], [1.274, 0.842], [1.152, 0.853], [0.863, 0.199], [0, 0.183]], 18, 0.067, 2), { ...M.red, matrix: at(0, 0, 0, [0, 0, 0], [1, 1, 2.108]) });
  kit.add(P.torus(1.234, 0.101, 6, 22), { ...white, matrix: at(0, 0.883, 0, [pi / 2, 0, 0], [1, 2.086, 1]) });
  kit.add(P.puck(0.122, 0.089, 4.981, 8), { ...M.darkWood, matrix: at(0, 0.169, 0.381) });
  kit.add(P.sphere(0.213, 9, 6), { ...M.brass, matrix: at(0, 5.16, 0.381) });
  const sail = (z: number, tip: number, y: number, h: number, color: string) => {
    const cloth = new THREE.Shape([new THREE.Vector2(z, y), new THREE.Vector2(tip, y + h), new THREE.Vector2(tip, y)]);
    const shape = new THREE.ExtrudeGeometry(cloth, { depth: 0.053, bevelEnabled: false });
    shape.rotateY(-pi / 2);
    kit.add(shape, { ...M.canvasCream, color, sway: h < 1 ? 0.47 : 0.106 });
  };
  sail(-1.976, 0.284, 1.239, 3.324, '#ffefcb');
  sail(2.283, 0.451, 1.239, 2.417, '#fffcd6');
  sail(-0.976, 0.335, 4.379, 0.611, '#ff363e');
  rod(kit, V(0, 1.239, -2.157), V(0, 1.239, 2.288), 0.076, M.brass);
  for (const s of [-1, 1]) {
    kit.add(P.torus(0.427, 0.14, 7, 18), { ...white, matrix: at(s * 1.229, 0.422, -0.352, [0, pi / 2, 0]) });
    kit.add(P.sphere(0.286, 8, 6), { ...M.butter, matrix: at(s * 0.041, 2.014, -0.366, [0, 0, 0], [0.149, 1, 1]) });
  }
  return kit.build();
}

export function flotilla(pieces: SetPieces): (dt: number, ctx: SceneContext) => void {
  const wave = new Kit();
  for (const side of [-1, 1]) {
    wave.add(P.tube([V(0.503 * side, 0, 0.691), V(0.966 * side, 0, -0.438), V(1.267 * side, 0, -1.728)], 0.053, 7, 4), froth);
  }
  const wake = wave.build();
  const toy = duck();
  const fleet = Array.from({ length: 4 }, (_, i) => {
    const holder = pieces.group();
    const model = pieces.part(i === 0 ? dinghy() : toy, holder);
    const foam = pieces.part(wake, holder, { shadow: false, ink: false });
    if (i === 0) foam.scale.set(1.499, 1, 1.949);
    holder.scale.setScalar(i < 2 ? 1 : 0.722 - i * 0.051);
    return { holder, model };
  });
  let t = 0;
  return (dt, ctx) => {
    t += dt * (ctx.director.calm ? 0.43 : 1);
    for (let i = 0; i < fleet.length; ++i) {
      const { holder, model } = fleet[i]!;
      const a = i === 0 ? 2.247 + t * 0.294 : 1.835 - t * 0.427 + (i - 1) * 0.813;
      const w = i === 0 ? 8.952 : 4.215;
      const d = i === 0 ? 3.249 : 2.432;
      holder.position.set((i === 0 ? 7.438 : -14.245) + Math.cos(a) * w, WATER + 0.026, Z + Math.sin(a) * d);
      holder.rotation.y = Math.atan2(-w * Math.sin(a), d * Math.cos(a)) + (i === 0 ? 0 : pi);
      model.position.y = 0.044 * Math.sin(2.961 * t + i * 1.193);
      model.rotation.z = (i === 0 ? 0.076 : 0.13) * Math.sin(t * 2.223 + i);
      model.rotation.x = (i === 0 ? 0.052 : 0.11) * Math.sin(t * 3.838 - i);
    }
  };
}
