import * as THREE from 'three';
import { Kit, M, P, Pattern, at, V } from '../machines/common.ts';
import { star } from '../geometry/insignia.ts';
import type { SceneContext } from './types.ts';
import type { SetPieces } from './pieces.ts';

const tau = Math.PI * 2;
const flat: [number, number, number] = [Math.PI / 2, 0, 0];
const gilt = { ...M.brass, color: '#ffbe49', emissive: 0.096, outline: 0 };
const blue = { color: '#1e7292', pattern: Pattern.Glaze, gloss: 0.782, outline: 0 };
const stream = { color: '#5edcea', emissive: 0.25, gloss: 1, coat: 0.74, pattern: Pattern.Water, outline: 0 };
const glitter = { ...stream, color: '#c9f7ff', emissive: 0.68 };
const jets = 8;
const launch = 1.106;
const offset = 4.475;
const span = 1.758;
const angle = (i: number) => (i + 0.5) * tau / jets;

/** Jets are separate from the purchased light show. Each little brass fish is
 * a nozzle. The water can disappear independently when popcorn covers it. */
export function fountainTrim(kit: Kit): void {
  for (const [radius, y, tube] of [[5.788, 2.117, 0.071], [5.718, 2.428, 0.043], [5.155, 2.36, 0.047], [2.141, 3.544, 0.073], [0.427, 4.293, 0.05]] as const) {
    kit.add(P.torus(radius, tube, 6, radius > 3 ? 72 : 32), { ...gilt, matrix: at(0, y, 0, flat) });
  }
  kit.add(P.puck(2.006, 2.024, 0.052, 30), { ...stream, matrix: at(0, 3.594, 0) });
  kit.add(P.puck(0.571, 0.382, 0.717, 20, 0.044), { ...blue, matrix: at(0, 3.617, 0) });
  for (let i = 0; i < 8; ++i) {
    const a = tau * i / 8;
    const dx = Math.cos(a), dz = Math.sin(a);
    kit.add(P.sphere(0.35, 9, 6), { ...gilt, matrix: at(dx * 0.471, 4.762, dz * 0.471, [0, -a, -0.559], [0.424, 1.549, 0.66]) });
  }
  for (let i = 0; i < jets; ++i) {
    const a = angle(i);
    const m = at(offset * Math.sin(a), 0, offset * Math.cos(a), [0, a, 0]);
    const local = (x: number, y: number, z: number) => m.clone().multiply(at(x, y, z));
    kit.add(P.puck(0.447, 0.333, 0.26, 11, 0.061), { ...blue, matrix: local(0, 0.573, 0) });
    kit.add(P.sphere(0.327, 12, 8), { ...gilt, matrix: local(0, 0.91, 0.143) });
    kit.add(P.torus(0.108, 0.044, 6, 13), { ...gilt, matrix: local(0, launch, -0.096).multiply(at(0, 0, 0, [0.918, 0, 0])) });
    for (const s of [-1, 1]) {
      kit.add(P.sphere(0.077, 7, 5), { ...M.navy, detail: 1, matrix: local(s * 0.246, 1.054, 0.011) });
      kit.add(P.sphere(0.119, 7, 5), { ...gilt, matrix: local(s * 0.171, 0.954, 0.425).multiply(at(0, 0, 0, [0, 0, -s * 0.649], [1, 2, 1])) });
    }
  }
  // A compass rose in the cobbles. The two star sizes alternate between the flower beds.
  const tile = star(4, 0.393);
  for (const r of [7.222, 8.908]) {
    kit.add(P.torus(r, 0.067, 5, 84), { ...blue, color: '#be7545', matrix: at(0, 0.13, 0, flat) });
  }
  for (let i = 0; i < 36; ++i) {
    const a = tau * i / 36;
    const stamp = at(8.026 * Math.sin(a), 0.158, 8.026 * Math.cos(a), [0, a, 0]);
    kit.add(tile, { ...blue, color: i % 3 === 0 ? '#257590' : '#ce8146', matrix: stamp.multiply(at(0, 0, 0, flat, [0.427, i % 3 === 0 ? 0.706 : 0.38, 0.062])) });
  }
}

// The arc and its travelling highlights use the same parabola. The last few
// centimetres sit below the water even when the pump is running at its slowest.
const arc = (t: number) => 4 * t * (1 - t) * 2.294 - 1.01 * t;
export function waterDance(pieces: SetPieces, bowl: THREE.Group): { wish(): void; update(dt: number, ctx: SceneContext): void } {
  const kit = new Kit();
  const path = Array.from({ length: 17 }, (_, i) => V(0, arc(i / 16), -0.096 - span * i / 16));
  kit.add(P.tube(path, 0.058, 21, 6), stream);
  kit.add(P.tube(path, 0.015, 21, 4), { ...glitter, matrix: at(0.046, 0.024, 0) });
  const spout = kit.build();
  const droplet = new Kit();
  droplet.add(P.sphere(0.103, 7, 5), glitter);
  droplet.add(P.sphere(0.041, 6, 4), { ...glitter, matrix: at(0.143, 0.106, 0.096) });
  const highlight = droplet.build();
  const bare = { ink: false, shadow: false };
  const arcs = Array.from({ length: jets }, (_, i) => {
    const a = angle(i);
    const x = offset * Math.sin(a), z = offset * Math.cos(a);
    const pipe = pieces.group(bowl, x, launch, z);
    pipe.rotation.y = a;
    const jet = pieces.part(spout, pipe, bare);
    const bead = pieces.part(highlight, pipe, bare);
    return { x, z, pipe, jet, bead };
  });
  let wish = 0;
  let time = 0;
  let phase = 0;
  return {
    wish() { wish = 1.65; },
    update(dt, ctx) {
      const amp = ctx.director.calm ? 0.26 : 1;
      time += dt * (0.55 + amp * 0.45);
      wish = Math.max(0, wish - dt);
      const boost = Math.min(0.223, ctx.director.comboCount * 0.012) + 0.783 * Math.sin(wish * Math.PI / 1.65);
      phase = (phase + dt * (0.6 + 0.86 * amp + boost * 0.19)) % 1;
      for (let i = 0; i < jets; ++i) {
        const { x, z, pipe, jet, bead } = arcs[i]!;
        pipe.visible = ctx.ground(x, z) < launch + 0.32;
        if (!pipe.visible) continue;
        const h = 1.035 + amp * (Math.sin(time * 2.164 - i * tau / jets) * 0.272 + boost);
        jet.scale.y = h;
        const t = (phase + i * 0.398) % 1;
        bead.position.set(0, h * arc(t), -0.096 - span * t);
      }
    },
  };
}
