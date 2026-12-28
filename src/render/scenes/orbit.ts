import * as THREE from 'three';
import { Kit, M, P, Pattern, V, at, rod } from '../machines/common.ts';
import { star } from '../geometry/insignia.ts';
import type { SetPieces } from './pieces.ts';

const pi = Math.PI;
const flat: [number, number, number] = [pi / 2, 0, 0];
const porcelain = { ...M.cream, color: '#e3edff' };
const rosy = { color: '#ff93a5', gloss: 0.3, outline: 0 };
const sky = new THREE.Color('#c6c6ed');

/** The cloud yawns just before raining popcorn. The blush and shaded lower lobes
 * remain readable even at noon, where plain white used to bloom into one patch. */
export function nimbus(pieces: SetPieces, cloud: THREE.Group): (time: number, rain: number) => void {
  const kit = new Kit();
  const puffs = [[0, 0.3, 0, 2.2], [-2.1, -0.2, 0.2, 1.6], [2.2, -0.1, -0.1, 1.7],
    [-1, 1.2, -0.3, 1.5], [1.1, 1.1, 0.3, 1.4], [0.2, -0.7, 0.8, 1.5]] as const;
  for (const [x, y, z, r] of puffs) kit.add(P.sphere(r, 18, 12), {
    color: '#fff1df', gloss: 0.12, soft: 0.87, outline: 0.27,
    colorFn: (p, n, out) => out.lerp(sky, Math.max(0, 0.436 - p.y * 0.182 - n.y * 0.16)),
    matrix: at(x, y, z, [0, 0, 0], [1, 0.826, 0.9]),
  });
  const eyes = new Kit();
  for (const side of [-1, 1]) {
    eyes.add(P.sphere(0.241, 11, 8), { ...M.dark, gloss: 0.669, matrix: at(0.859 * side, 0, 1.797, [0, side * 0.463, 0], [0.922, 1.354, 0.819]) });
    eyes.add(P.sphere(0.071, 7, 5), { ...M.bulb, matrix: at(0.862 * side - 0.033, 0.081, 1.972) });
    kit.add(P.sphere(0.322, 10, 7), { ...rosy, matrix: at(1.222 * side, -0.118, 1.557, [0, 0.511 * side, 0], [1.28, 0.548, 0.37]) });
  }
  kit.add(star(5, 0.48), { ...M.butter, emissive: 0.23, matrix: at(1.885, 1.722, 1.28, [-0.352, 0.31, 0.262], 0.525) });
  pieces.part(kit.build(), cloud);
  const eyelids = pieces.part(eyes.build(), cloud);
  eyelids.position.y = 0.406;
  const lip = new Kit();
  lip.add(P.sphere(0.241, 12, 8), { ...M.deepRed, color: '#602a4a' });
  lip.add(P.sphere(0.107, 8, 5), { ...rosy, matrix: at(0, -0.115, 0.154, [0, 0, 0], [1.39, 0.649, 0.73]) });
  const mouth = pieces.part(lip.build(), cloud);
  mouth.position.set(0, -0.102, 1.992);
  cloud.rotation.y = 0.195;
  return (t, rain) => {
    const yawn = Math.min(1, Math.max(0, 1 - Math.abs(rain - 0.8) / 0.8) * 4);
    const blink = Math.max(0, 1 - 9 * Math.abs(t % 4.316 - 3.831));
    eyelids.scale.y = 1 - 0.922 * Math.max(blink, yawn);
    mouth.scale.set(0.901 + 0.249 * yawn, 0.448 + 1.182 * yawn + Math.sin(t * 1.52) * 0.107, 1);
  };
}

const foil = { ...M.brass, color: '#e9ad42', metal: 0.59, pattern: Pattern.Brushed };
const cell = { color: '#344fbd', metal: 0.2, gloss: 0.8, coat: 0.6, outline: 0 };
const glass = { color: '#255ca6', gloss: 0.961, coat: 0.83, emissive: 0.171, outline: 0 };

/** A tiny instant camera disguised as a weather satellite. The wings pivot
 * around their shafts, and the objective telescopes out for the selfie. */
export function weatherStation(pieces: SetPieces, satellite: THREE.Group): (time: number, aim: number) => void {
  const kit = new Kit();
  kit.add(P.box(2.61, 2.148, 2.058, 0.348, 3), foil);
  kit.add(P.box(2.376, 1.871, 0.334, 0.161, 2), { ...M.navy, matrix: at(0, 0, 0.987) });
  kit.add(P.box(1.316, 0.296, 0.216, 0.103, 2), { ...M.dark, matrix: at(0, -0.738, 1.076) });
  for (const side of [-1, 1]) {
    kit.add(P.puck(0.216, 0.216, 0.773, 10, 0.066), { ...M.chrome, matrix: at(side * 1.119, 0, 0, [0, 0, -side * pi / 2]) });
    kit.add(P.box(0.389, 0.392, 0.083, 0.041, 1), { ...porcelain, matrix: at(side * 0.826, 0.589, 1.139) });
    kit.add(P.sphere(0.153, 9, 6), { ...(side > 0 ? M.coal : M.bulb), matrix: at(side * 0.821, 0.591, 1.175) });
    for (let i = 0; i < 3; ++i) kit.add(P.slab(0.156, 0.132, 0.143), { ...M.copper, matrix: at(1.255 * side, -0.54, 0.081 + i * 0.282) });
  }
  for (const side of [-1, 1]) kit.add(P.torus(0.536, 0.091, 7, 18), { ...M.iron, matrix: at(side * 0.562, 0.087, -0.982) });
  kit.add(P.puck(0.269, 0.129, 0.526, 10), { ...M.iron, matrix: at(0, 0.976, -0.177) });
  pieces.part(kit.build(), satellite);
  const panel = new Kit();
  panel.add(P.box(4.98, 0.167, 2.241, 0.071, 1), M.navy);
  for (let i = -1; i <= 1; ++i) {
    for (let j = -3; j <= 3; ++j) panel.add(P.slab(0.597, 0.213, 0.61), {
      ...cell, color: ['#3759c9', '#5474d9', '#233f87'][(i + 7 + j) % 3]!, matrix: at(j * 0.669, 0, i * 0.692),
    });
    panel.add(P.slab(4.998, 0.263, 0.076), { ...M.chrome, matrix: at(0, 0, i * 1.096) });
  }
  for (const n of [-1, 0, 1]) panel.add(P.slab(0.082, 0.27, 2.229), { ...foil, matrix: at(n * 2.45, 0, 0) });
  const array = panel.build();
  const wings = [-1, 1].map((side) => {
    const wing = pieces.part(array, satellite);
    wing.position.x = side * 4.316;
    return wing;
  });
  const dish = new Kit();
  dish.add(P.lathe([[0, 0], [0.488, 0.064], [1.037, 0.448], [1.043, 0.567], [0.46, 0.167], [0, 0.118]], 22, 0.041, 2), porcelain);
  dish.add(P.torus(1.053, 0.057, 7, 23), { ...M.red, matrix: at(0, 0.521, 0, flat) });
  rod(dish, V(0, 0, 0), V(0, 0.981, 0), 0.074, M.chrome);
  dish.add(P.sphere(0.171, 11, 8), { ...M.coal, matrix: at(0, 1, 0) });
  const receiver = pieces.part(dish.build(), satellite);
  receiver.position.set(0, 1.331, -0.177);
  const lens = new Kit();
  lens.add(P.puck(0.641, 0.612, 0.838, 22, 0.064), { ...M.iron, matrix: at(0, 0, -0.603, flat) });
  for (const z of [-0.207, 0.043, 0.243]) lens.add(P.torus(0.596, 0.063, 7, 24), { ...foil, matrix: at(0, 0, z) });
  lens.add(P.sphere(0.493, 16, 10), { ...glass, matrix: at(0, 0, 0.229, [0, 0, 0], [1, 1, 0.426]) });
  lens.add(P.sphere(0.126, 9, 6), { ...M.bulb, matrix: at(-0.211, 0.181, 0.396) });
  const objective = pieces.part(lens.build(), satellite);
  objective.position.y = 0.092;
  return (t, aim) => {
    objective.position.z = 1.253 + aim * 0.456;
    receiver.rotation.set(-0.466, 0, 0.471 * Math.sin(t * 1.573));
    for (let i = 0; i < wings.length; i++) wings[i]!.rotation.x = 0.597 + 0.243 * Math.sin(t * 0.648 + i * 0.336) + aim * 0.519;
  };
}
