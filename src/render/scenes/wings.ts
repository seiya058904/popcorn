import * as THREE from 'three';
import type { Stage } from '../core/stage.ts';
import { crest, star } from '../geometry/insignia.ts';
import { addToy, at, Kit, P, Pattern } from '../geometry/kit.ts';

const gold = { color: '#e7ac4b', gloss: 0.69, metal: 0.62 };
const cream = { color: '#ffedc8', gloss: 0.42, pattern: Pattern.Wood };

// Beyond the cut edges of the three indoor sets, visible in tall shots and in photo mode.
// Each is one mesh. It stays behind when the set becomes a miniature inside its neighbour.
export function wings(stage: Stage, parent: THREE.Group, id: number): THREE.Group | null {
  if (id > 2) return null;
  const kit = new Kit();
  const scale = [1, 4, 9][id]!;
  // An inward-facing sweep keeps even a steep reverse angle inside the same colours.
  const low = new THREE.Color(['#225c5d', '#4c2936', '#321427'][id]!);
  const high = new THREE.Color(['#317b84', '#63888b', '#381833'][id]!);
  kit.add(P.lathe([[0, 18], [14, 18], [17, 12], [17, 0], [12, -6], [0, -6]], 24, 0), {
    color: low, gloss: 0, emissive: 0.2,
    colorFn: (p, _n, out) => out.copy(low).lerp(high, THREE.MathUtils.clamp(p.y / (13 * scale), 0, 1)),
    matrix: at(0, 0, 0, [0, 0, 0], scale),
  });
  if (id === 0) {
    // Above the backsplash, double cupboard doors and old brass drawer pulls.
    kit.add(P.slab(23, 8, 1.4), { color: '#19545e', matrix: at(0, 12.81, -3.37) });
    kit.add(P.box(22.8, 0.28, 1.57, 0.06, 1), { ...cream, matrix: at(0, 8.89, -3.37) });
    kit.add(P.slab(22.7, 0.09, 0.08), { ...gold, matrix: at(0, 8.98, -2.55) });
    kit.add(P.slab(21, 0.09, 0.2), { color: '#ffde92', emissive: 1.36, matrix: at(0, 8.74, -3) });
    for (let i = -3; i < 3; i++) {
      const x = (i + 0.5) * 3.54;
      kit.add(P.box(3.49, 6.8, 0.14, 0.065, 1), { color: '#67bdb3', gloss: 0.35, pattern: Pattern.Enamel, matrix: at(x, 12.49, -2.66) });
      kit.add(P.box(3.05, 6.39, 0.1, 0.05, 1), { color: '#3a9a95', matrix: at(x, 12.49, -2.6) });
      kit.add(P.box(2.93, 6.28, 0.08, 0.04, 1), { color: '#60b5ac', matrix: at(x, 12.49, -2.56) });
      kit.add(P.box(0.18, 0.84, 0.28, 0.09, 1), { ...gold, matrix: at(x + (i & 1 ? -1.09 : 1.09), 10.04, -2.42) });
    }
    kit.add(P.slab(26, 0.15, 19), { color: '#164550', matrix: at(0, -5.18, 3.85) });
  } else if (id === 1) {
    // The kitchen has a high pitched ceiling with beams and a string of paper pennants.
    kit.add(P.slab(84, 36, 1.4), { color: '#7da8ab', pattern: Pattern.Plaster, matrix: at(0, 36, -18.25) });
    for (const y of [18.4, 30.4, 42.4]) {
      kit.add(P.slab(81, 1.8, 1.86), { color: '#955135', pattern: Pattern.Wood, matrix: at(0, y + 0.59, -16.8) });
      kit.add(P.slab(81, 0.56, 2.1), { ...cream, matrix: at(0, y, -16.8) });
    }
    for (let i = -4; i <= 4; i++) {
      kit.add(P.slab(1.28, 35, 1.75), { color: '#c8925d', pattern: Pattern.Wood, matrix: at(i * 8.8, 36, -17) });
    }
    const cord = (x: number) => 18.8 + 0.011 * x * x;
    for (let i = -12; i <= 12; i++) {
      const x = 2.5 * i;
      const tilt = Math.atan(0.022 * x);
      kit.add(P.slab(2.63 / Math.cos(tilt), 0.16, 0.13), { ...cream, matrix: at(x, cord(x), -15.21, [0, 0, tilt]) });
      kit.add(P.prism(0.1, 2.59, 2.22), {
        color: ['#ec6050', '#fcb840', '#60cebd', '#fff1c0'][(i + 12) % 4]!, pattern: Pattern.Paper,
        matrix: at(x, cord(x), -15.2, [0, 0, Math.PI + tilt]).multiply(at(0, 0, 0, [0, Math.PI / 2, 0])),
      });
    }
    kit.add(P.slab(100, 0.4, 31), { color: '#4d2634', matrix: at(0, -6.01, 42) });
    for (const x of [-7.1, -6.55, 6.55, 7.1]) kit.add(P.slab(0.22, 0.16, 29), { ...gold, matrix: at(x, -5.81, 41.35) });
  } else {
    // A sunburst above the theatre's proscenium, inlaid with the same three kernels as the stage.
    kit.add(P.slab(155, 63, 2), { color: '#4a152a', pattern: Pattern.Fabric, sheen: 0.62, matrix: at(0, 80, -46.6) });
    for (const y of [48.8, 51.1, 82.2]) kit.add(P.slab(132, 0.8, 3), { ...gold, matrix: at(0, y, -44.9) });
    const gem = star(4, 0.26);
    for (let i = -10; i <= 10; i++) {
      const a = i * 0.143;
      const r = i & 1 ? 13.6 : 17.4;
      kit.add(gem, { ...gold, emissive: 0.4, matrix: at(Math.sin(a) * r, 50 + Math.cos(a) * r, -43.4, [0, 0, -a], [1.25, r * 0.74, 2.25]) });
      kit.add(gem, { color: '#ffdfa0', emissive: 1.66, matrix: at(Math.sin(a) * 34, 50 + Math.cos(a) * 34, -43.5, [0, 0, -a], [0.8, 1.28, 0.85]) });
    }
    crest(kit, at(0, 53, -41.8, [0, 0, 0], 7.2));
  }
  return addToy(stage, parent, kit.build({ frozen: true }), { outline: false, shadow: false });
}
