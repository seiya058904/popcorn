import * as THREE from 'three';
import { clamp01, lerp } from '../../motion/ease.ts';
import type { LightRig } from '../core/globals.ts';
import { mixRig, type MoodScratch } from './story.ts';

export const HEAT_START = 3;
export const POP_AT = 8.3;
export const HAND_IN = 12;
export const GRAB_AT = 15.6;
export const HAND_OUT = 17;
export const FINALE_END = 20.4;
export const PLANET_RADIUS = 34;
export const PALM = 46;
const pi = Math.PI;
const up = new THREE.Vector3(0, 1, 0);
const lunarNormal = new THREE.Vector3();
const faceCamera = new THREE.Quaternion().setFromAxisAngle(up, 0.55);

/** The crew shares the moon's moving surface but keeps rigid proportions as
 * the moon flattens. Offsets follow scale, surface normals follow its inverse. */
export function standOnMoon(actor: THREE.Object3D, moon: THREE.Object3D, site: THREE.Vector3, radius: number, hop: number): void {
  lunarNormal.copy(site).divide(moon.scale).normalize();
  actor.position.copy(site).multiplyScalar(radius).multiply(moon.scale).addScaledVector(lunarNormal, hop)
    .applyQuaternion(moon.quaternion).add(moon.position);
  actor.quaternion.setFromUnitVectors(up, lunarNormal).multiply(faceCamera).premultiply(moon.quaternion);
  actor.scale.setScalar(2.5 * moon.scale.x);
}

type Joint = { length: number; radius: number; angle: number };
export type Grip = { x: number; y: number; z: number; joints: Joint[] };

/** Lay each padded finger on the sphere in its own section. Every link is
 * tangent to a circle inset by the small amount the quilting compresses.
 * Positive Y runs along the fingers. The two-jointed thumb opposes them. */
function finger(x: number, y: number, z: number, length: number, radius: number): Grip {
  const joints: Joint[] = [];
  let dx = x + PALM, dy = Math.abs(y), previous = 0;
  const lengths = y > 0 ? [length, length * 0.78, length * 0.609] : [length, length * 0.87];
  for (const l of lengths) {
    const section = Math.sqrt((PLANET_RADIUS + radius * 0.943) ** 2 - z * z);
    const turn = Math.atan2(dy, dx) + Math.acos(Math.min(1, section / Math.hypot(dx, dy)));
    const world = y > 0 ? turn : pi - turn;
    joints.push({ length: l, radius, angle: world - previous });
    previous = world;
    dx -= l * Math.sin(turn);
    dy += l * Math.cos(turn);
    radius *= 0.929;
  }
  return { x, y, z, joints };
}

export const GRIP = [
  finger(-8, 15, -15, 19, 4.843),
  finger(-7, 18, -5.12, 22.5, 5.219),
  finger(-7, 18, 5.12, 23, 5.318),
  finger(-8.5, 15, 15, 21, 5.12),
  finger(-7, -15, -11, 23, 6.894),
];

export function progress(a: number, b: number, t: number): number {
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
}

// The burst becomes a broad key from the moon's side of the frame. The new
// direction also keeps the long sleeve from casting a black bar across the hand.
const moonlight: LightRig = {
  sunDir: [-0.46, 0.74, 0.46], sunColor: '#fff1de', sunIntensity: 1.14, shadeTint: '#604275',
  sky: '#9896ca', skyIntensity: 0.27, ground: '#b46867', groundIntensity: 0.15,
  rim: '#ebd6ff', rimIntensity: 0.74, rimDir: [0.65, 0.22, -0.69],
  fog: '#0a0828', fogRange: [400, 900], pool: [0, 0, 0, 400], poolFloor: 1,
};

/** Called after storyMood has prepared the ordinary light for this frame. */
export function gradeEnding(t: number, mood: MoodScratch): void {
  const close = progress(HEAT_START, 6.67, t);
  const turn = progress(POP_AT - 0.03, POP_AT + 2.37, t);
  mixRig(mood.rig, moonlight, turn, mood.rig);
  mood.grade.exposure = lerp(mood.grade.exposure, 0.94, close);
  mood.grade.bloom = lerp(mood.grade.bloom, 0.65, close);
  mood.grade.contrast = lerp(mood.grade.contrast, 1.06, close);
}

export const approach = (t: number): number => 217 * (1 - progress(HAND_IN, GRAB_AT, t)) ** 1.5;
export const fitEnding = (fov: number, aspect: number): number =>
  2 * Math.atan(Math.tan(fov * Math.PI / 360) * Math.max(1, 1.482 / aspect)) * 180 / Math.PI;

/** Stagger the close from the little finger, then settle the thumb. Every
 * fingertip makes contact before the planet starts moving. */
export function flex(t: number, i: number, j: number): number {
  const finger = GRIP[i]!;
  const curl = progress(HAND_IN + 0.97 + i * 0.093 + j * 0.081, GRAB_AT - 0.43 + i * 0.088 + j * 0.026, t);
  const loose = Math.sin(t * 2.53 + i * 1.142) * 0.036;
  const rest = finger.y > 0 ? (j === 0 ? 0.132 : 0.075) + loose : (j === 0 ? pi - 0.175 : -0.062) - loose;
  return lerp(rest, finger.joints[j]!.angle, curl);
}

// Key poses, in seconds. First wait for the moon to arrive, then get close
// enough to see the little explorer wave. Hold on the silence and ease back
// for the giant hand. Return to the moon for the credits, even if skipped.
type Shot = [number, THREE.Vector3Tuple, THREE.Vector3Tuple];
const wide: Shot = [2.74, [-11, 28, 239], [-21, 2, -18]];
const grip: Shot = [11.536, [6, 11, 291], [-9, -6, 0]];
const end: Shot = [FINALE_END, [-49, 45, 80], [-62, 40, -56]];
const shots: Shot[] = [
  [0, [10.4, 44.1, 163], [0, -7.4, 0]], wide,
  [6.88, [-53, 48, 77], [-57, 41, -53]],
  [7.88, [-53, 48, 77], [-57, 41, -53]],
  grip, [15.37, [8, 9, 279], [14, -6, 1]],
  [16.936, [7, 11, 273], [16, -4, 1]],
  [17.943, [15, 14, 269], [24, -1, 0]], end,
];
const quiet: Shot[] = [shots[0]!, wide, grip, [17.91, grip[1], grip[2]], end];

export function endingCamera(
  t: number,
  calm: boolean,
  out?: { position: THREE.Vector3; target: THREE.Vector3 },
): { position: THREE.Vector3; target: THREE.Vector3 } {
  const keys = calm ? quiet : shots;
  let i = 1;
  while (i < keys.length - 1 && t > keys[i]![0]) ++i;
  const a = keys[i - 1]!, b = keys[i]!;
  const u = progress(a[0], b[0], t);
  const pos = out?.position ?? new THREE.Vector3();
  const tgt = out?.target ?? new THREE.Vector3();
  pos.set(lerp(a[1][0], b[1][0], u), lerp(a[1][1], b[1][1], u), lerp(a[1][2], b[1][2], u));
  tgt.set(lerp(a[2][0], b[2][0], u), lerp(a[2][1], b[2][1], u), lerp(a[2][2], b[2][2], u));
  return out ?? { position: pos, target: tgt };
}
