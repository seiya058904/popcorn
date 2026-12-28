import * as THREE from 'three';
import { Kit, M, P, Pattern, at, V } from '../machines/common.ts';
import { crest } from '../geometry/insignia.ts';
import { SetPieces } from './pieces.ts';
import type { Stage } from '../core/stage.ts';
import { GRAB_AT, GRIP, HAND_IN, HAND_OUT, PALM, PLANET_RADIUS, approach, flex, progress } from './ending.ts';

const cream = { ...M.canvasCream, color: '#ffecba', soft: 0.65, sheen: 0.78, outline: 0.5 };
const piping = { ...M.canvasRed, color: '#c73230', soft: 0.49, sheen: 0.81 };
const palm = { color: '#e49b49', gloss: 0.28, pattern: Pattern.Leather, outline: 0.38 };
const thread = { ...palm, color: '#d88741', outline: 0 };
const suede = new THREE.Color(palm.color);
const pi = Math.PI;
const flat: [number, number, number] = [pi / 2, 0, 0];

function seam(kit: Kit, x: number, y: number, z: number, size: number): void {
  kit.add(P.capsule(0.122, size, 2, 5), { ...cream, outline: 0, detail: 1, matrix: at(x, y, z) });
}

function segment(length: number, radius: number, last: boolean): THREE.BufferGeometry {
  const kit = new Kit();
  const r = radius;
  const e = last ? 0.882 * r : 0.963 * r;
  kit.add(P.lathe([
    [0, -r * 0.996], [r * 0.559, -r * 0.841], [r * 0.862, -r * 0.534], [r, 0],
    [r * 0.981, length * 0.186], [r * 1.008, length * 0.463],
    [r * 0.971, length * 0.77], [e, length], [e * 0.894, length + e * 0.48],
    [e * 0.535, length + e * 0.866], [0, length + e],
  ], 22, r * 0.363, 2), {
    ...cream,
    ao: (p) => 0.72 + progress(-r * 0.47, r * 0.8, p.y) * 0.28,
    colorFn: (p, n, out) => {
      out.lerp(suede, progress(0.24, 0.58, -n.x) * 0.81);
      // A recessed join between the padded panels, with a warmer leather fingertip.
      const edge = last ? progress(length * 0.615, length * 0.956, p.y) : 0;
      out.lerp(suede, edge * 0.63).multiplyScalar(0.843 + 0.157 * progress(0.28, 0.89, Math.abs(n.x)));
    },
  });
  // The quilting wraps around each joint, so it bends cleanly when the fingers curl.
  for (const side of [-1, 1]) {
    const seamLine = Array.from({ length: 12 }, (_, n) => {
      const t = n / 11;
      const a = (t - 0.5) * 2.22 * side;
      const y = (0.208 + t * 0.528) * length;
      const rho = r * (0.971 + 0.034 * Math.sin(Math.PI * t));
      return V(rho * Math.cos(a), y, rho * Math.sin(a));
    });
    kit.add(P.tube(seamLine, 0.122, 11, 5), { ...thread, color: '#dfa15a', detail: 1 });
  }
  for (const side of [-1, 1]) {
    kit.add(P.tube([V(0, -r * 0.224, side * r * 0.95), V(0, length * 0.39, side * r * 0.995), V(0, length, side * e)], 0.168, 8, 5), thread);
  }
  if (last) {
    const edge = Array.from({ length: 9 }, (_, n) => V(0, length + Math.sin(pi * n / 8) * e, Math.cos(pi * n / 8) * e));
    kit.add(P.tube(edge, 0.167, 11, 5), thread);
    kit.add(P.torus(e * 1.055, 0.191, 5, 22), { ...thread, matrix: at(0, length * 0.814, 0, flat) });
  } else {
    for (const y of [length - 1.612, length - 0.783]) {
      const fold = Array.from({ length: 7 }, (_, n) => {
        const a = (n - 3) * 0.347;
        return V((e + 0.032) * Math.cos(a), y + 0.427 * Math.cos(a), (e + 0.032) * Math.sin(a));
      });
      kit.add(P.tube(fold, 0.183, 10, 5), { ...thread, color: '#ebba76' });
    }
  }
  return kit.build();
}

function mitten(): THREE.BufferGeometry {
  const kit = new Kit();
  const sleeve = { ...M.canvasRed, color: '#bd242d', sheen: 0.8 };
  // Bend at the elbow. A straight tube pointing into the distance put the
  // end of the sleeve inside the picture on wide screens.
  const frame = (y: number) => {
    const arc = Math.max(0, -y - 48);
    const angle = Math.min(1.174, arc / 71);
    const extra = arc - angle * 71;
    return at(71 * (1 - Math.cos(angle)) + extra * Math.sin(angle), Math.max(-48, y) - 71 * Math.sin(angle) - extra * Math.cos(angle), 0, [0, 0, angle]);
  };
  const tube = P.lathe([[0, -546], [27, -546], [25, -162], [24, -130], [23, -117], [21, -96], [20, -81], [22.3, -62], [20.8, -52], [16.2, -46], [16.2, -38], [0, -37]], 32, 3.31, 3).clone();
  const pos = tube.getAttribute('position');
  const v = V(0, 0, 0);
  for (let i = 0; i < pos.count; ++i) {
    v.set(pos.getX(i), 0, pos.getZ(i)).applyMatrix4(frame(pos.getY(i)));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  tube.computeVertexNormals();
  kit.add(tube, sleeve);
  for (const [y, radius] of [[-62, 22.1], [-81, 20.33], [-100, 21.533], [-119, 23.331], [-138, 24.38], [-157, 24.93], [-176, 25.143]] as const) {
    kit.add(P.torus(radius, 1.287, 6, 34), { ...cream, matrix: frame(y).multiply(at(0, 0, 0, flat)) });
  }
  kit.add(P.lathe([[0, -39], [11, -38], [10.4, -26], [11.42, -18], [11.21, -1], [11.783, 14], [9.39, 19], [6.879, 21.335], [0, 21.964]], 28, 2.022, 3), {
    ...cream, matrix: at(0, 0, 0, [0, 0, 0], [1, 1, 1.947]),
  });
  kit.add(P.sphere(10.57, 20, 12), { ...palm, matrix: at(-5.381, -10, -8.261, [0.349, 0, 0], [0.595, 1.241, 1.068]) });
  for (let i = 0; i < 4; ++i) {
    const { y, z } = GRIP[i]!;
    kit.add(P.sphere(6.308, 16, 10), { ...cream, matrix: at(-2.447, y - 0.815, z, [0, 0, 0.41], [1.519, 1.09, 0.947]) });
  }
  for (let j = -4; j <= 4; ++j) {
    for (const direction of [-1, 1]) {
      const path: THREE.Vector3[] = [];
      for (let n = -8; n <= 8; ++n) {
        const z = n * 2.252;
        const y = 0.865 * z * direction + j * 8.226;
        if (y < -21.163 || y > 14) continue;
        const h = 11.194 + Math.max(0, y) * 0.041;
        path.push(V(Math.sqrt(h * h - (z / 1.947) ** 2), y, z));
      }
      if (path.length > 1) kit.add(P.tube(path, 0.198, 12, 5), { ...thread, color: '#e4a75c' });
    }
  }
  // The same crest as the stove, embroidered into a folded red cuff.
  kit.add(P.puck(17.52, 15.26, 15.7, 31, 1.6), { ...piping, matrix: at(0, -43, 0, [0, 0, 0], [1, 1, 1.257]) });
  for (const [y, r, l] of [[-43, 17.25, 1.871], [-39.68, 17.218, 0.713], [-28, 15.25, 0.81], [-26.53, 15.26, 1.51]] as const) {
    kit.add(P.torus(r, l, 8, 32), { ...(l > 1 ? piping : cream), matrix: at(0, y, 0, flat, [1, 1.277, 1]) });
  }
  for (let i = 0; i < 38; ++i) {
    const a = i * pi / 19;
    seam(kit, Math.sin(a) * 16.486, -34.827, Math.cos(a) * 20.771, 2.33);
  }
  crest(kit, at(-0.682, -34.658, -20.5, [0, pi, 0], 6.57));
  crest(kit, at(0.682, -34.658, 20.5, [0, 0, 0], 6.57));
  crest(kit, at(11.357, -4.418, 0, [0, pi / 2, -pi / 2], 6.393));
  return kit.build();
}

export function* ovenGlove(stage: Stage, sky: THREE.Group): Generator<void, { move(t: number, shift: THREE.Vector3): void; hide(): void }, void> {
  const hand = new THREE.Group();
  hand.visible = false;
  sky.add(hand);
  const rig = new SetPieces(hand);
  rig.part(mitten());
  yield;
  const fingers: THREE.Group[][] = [];
  for (const finger of GRIP) {
    const pivots: THREE.Group[] = [];
    for (let i = 0; i < finger.joints.length; ++i) {
      const { length, radius } = finger.joints[i]!;
      const joint = rig.part(segment(length, radius, i === finger.joints.length - 1), pivots[i - 1] ?? hand);
      if (i === 0) joint.position.set(finger.x, finger.y, finger.z);
      else joint.position.y = finger.joints[i - 1]!.length;
      pivots.push(joint);
    }
    fingers.push(pivots);
    yield;
  }
  yield* rig.build(stage);

  const normal = V(0, 0, 0), long = V(0, 0, 0), across = V(0, 0, 0);
  const basis = new THREE.Matrix4();
  const center = V(0, -PLANET_RADIUS, 0);
  return {
    hide() { hand.visible = false; },
    move(t, shift) {
      hand.visible = true;
      const u = progress(HAND_IN, GRAB_AT, t);
      const carry = progress(GRAB_AT + 0.192, HAND_OUT, t);
      const out = progress(HAND_OUT, 19.572, t);
      // Hinge the wrist about the centre of the sphere. Only ease the hand
      // towards the planet until contact. They share a translation thereafter.
      const yaw = 0.532 + (1 - u) * 0.184 + carry * 0.035;
      const tilt = 0.326 + (1 - u) * 0.167 + carry * 0.072;
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      normal.set(ct * Math.cos(yaw), st * Math.cos(yaw), Math.sin(yaw));
      long.set(-ct * Math.sin(yaw), -st * Math.sin(yaw), Math.cos(yaw));
      across.crossVectors(normal, long);
      hand.quaternion.setFromRotationMatrix(basis.makeBasis(normal, long, across));
      shift.set(out * 327, carry * 9.32 + out * 99, -out * 20);
      hand.position.copy(center).addScaledVector(normal, PALM + approach(t)).add(shift);
      for (let i = 0; i < fingers.length; ++i) {
        const chain = fingers[i]!;
        for (let j = 0; j < chain.length; ++j) chain[j]!.rotation.z = flex(t, i, j);
      }
    },
  };
}
