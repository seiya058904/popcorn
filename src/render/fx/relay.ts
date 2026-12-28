import * as THREE from 'three';
import type { SceneRuntime } from '../scene-runtime.ts';
import { SpriteKind } from './sprites.ts';

const honey = new THREE.Color(2.6, 1.69, 0.28);
const light = new THREE.Color(3.2, 2.91, 1.54);
const accents = ['#ff683f', '#64edca', '#f08dbc', '#80adff'].map(c => new THREE.Color(c).multiplyScalar(1.7));
const { smoothstep, clamp } = THREE.MathUtils;

/** Only the last miniature is laid on a curved surface. Keep the departing
 * horizon intact at blast, then recover the vertical of the enclosing world. */
export function carryHorizon(up: THREE.Vector3, turn: THREE.Quaternion, progress: number): THREE.Vector3 {
  return up.set(0, 1, 0).applyQuaternion(turn).lerp(vertical, smoothstep(progress, 0, 0.93)).normalize();
}

const vertical = new THREE.Vector3(0, 1, 0);

/** A single unpopped kernel escapes the old room and lands in the next vessel.
 * The focus pull changes scale by up to an order of magnitude. Stage the middle
 * of the arc on the travelling focal plane and pin its ends in the two real sets. */
export function flightPosition(
  out: THREE.Vector3, camera: THREE.PerspectiveCamera, focus: number,
  origin: THREE.Vector3, landing: THREE.Vector3, u: number, side: number,
): number {
  const apex = 4 * u * (1 - u);
  const depth = focus * (1 - 0.226 * apex);
  const half = depth * Math.tan(camera.fov * Math.PI / 360);
  const radius = half * Math.min(1, camera.aspect);
  const x = radius * side * Math.sin(2 * Math.PI * u) * 0.334;
  // High enough to clear the lip, low enough to read the silhouette under the counter.
  const y = half * (apex * 0.424 + 0.041 * Math.sin(3 * Math.PI * u));
  out.set(x, y, -depth).applyMatrix4(camera.matrixWorld);
  out.lerp(origin, 1 - smoothstep(u, 0, 0.235));
  out.lerp(landing, smoothstep(u, 0.77, 1));
  return radius * (0.06 + 0.113 * apex);
}

export class KernelFlight {
  private readonly origin = new THREE.Vector3();
  private readonly position = new THREE.Vector3();
  private readonly landing = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly matrix = new THREE.Matrix4();
  private readonly euler = new THREE.Euler();
  private readonly side: number;
  private readonly accent: THREE.Color;
  private readonly shape: number;
  private last = -1;
  private emitted = 0;

  /** Construct only when the old set is already a child of the new one. */
  constructor(from: SceneRuntime) {
    const { centerX: x, centerZ: z, k } = from.pile.shape;
    this.origin.set(x, from.pile.heightAt(x, z) + 0.23 * k, z);
    from.root.localToWorld(this.origin);
    this.side = from.spec.id % 2 === 0 ? -1 : 1;
    this.accent = accents[from.spec.id]!;
    this.shape = 1 + from.spec.id * 2;
  }

  /** Called after the director fills its instance buffer, before Three uploads it.
   * One more piece and its crumbs use the existing draws. */
  draw(to: SceneRuntime, camera: THREE.PerspectiveCamera, focus: number, progress: number): boolean {
    if (this.last >= 1 || progress < 0 || !to.batches) return false;
    const u = clamp(progress, 0, 1);
    const { centerX: x, centerZ: z, k } = to.pile.shape;
    this.landing.set(x, to.pile.heightAt(x, z) + 0.151 * k, z);
    const p = this.position;
    let r = flightPosition(p, camera, focus, this.origin, this.landing, u, this.side);
    const pop = smoothstep(u, 0.366, 0.451);
    const beat = Math.max(0, u - 0.426);
    const bounce = 0.34 * Math.sin(beat * 43) * Math.exp(-beat * 12);
    r *= smoothstep(u, 0, 0.095) * (1 - 0.82 * smoothstep(u, 0.795, 1));
    const t = this.side * u;
    const burst = this.last < 0.397 && u >= 0.397;
    this.last = u;
    if (u === 1) {
      this.land(to);
      return burst;
    }
    this.scale.set(r * (1 - 0.54 * bounce), r * (1 + bounce), r);
    this.rotation.setFromEuler(this.euler.set(0.4 + t * 5.9, u * 8, t * 5.1));
    this.matrix.compose(p, this.rotation, this.scale);
    to.batches.push(this.shape, this.matrix, pop + 0.19 * bounce, 0.17, 2);
    to.batches.end();
    const sprites = to.sprites;
    if (burst) {
      sprites.spawn({ x: p.x, y: p.y, z: p.z, sizeStart: r, sizeEnd: r * 4.52, life: 0.27, color: honey, alpha: 0.34, additive: 1, kind: SpriteKind.Ring });
    }
    // Space the trail by progress so high refresh displays do not produce brighter plumes.
    const goal = Math.floor(u * 98);
    this.emitted = Math.max(this.emitted, goal - 4);
    while (this.emitted < goal) {
      const i = this.emitted++;
      const a = i * 2.4;
      const sparkle = i % 5 === 0;
      sprites.spawn({
        x: p.x + r * 0.49 * Math.cos(a), y: p.y + r * 0.67 * Math.sin(a), z: p.z,
        vx: r * Math.cos(a), vy: r * Math.sin(a) * 2, drag: 1.53, gravity: r * 2,
        sizeStart: (sparkle ? 0.68 : 0.227) * r, sizeEnd: r * 0.03, life: 0.401,
        color: sparkle ? light : i % 2 ? this.accent : honey,
        alpha: 0.86, additive: sparkle ? 1 : 0.29, kind: sparkle ? SpriteKind.Star : SpriteKind.Drop, spin: this.side * 2.6,
      });
    }
    sprites.flush();
    return burst;
  }

  private land(to: SceneRuntime): void {
    const { x, y, z } = this.landing;
    const k = to.pile.shape.k;
    to.parts.kick?.(0.91);
    to.pile.impact(x, z, -0.194 * k, k * 1.54);
    for (let j = 0; j < 9; j++) {
      const a = j * 2.4;
      to.director?.launch(x + k * 0.2 * Math.sin(a), y + 0.28 * k, z + k * 0.24 * Math.cos(a), {
        scale: 0.25 + 0.08 * (j % 3), silent: true, azimuth: a, flight: 0.48 + j * 0.052, reach: 1.06,
      });
    }
    to.sprites.spawn({ x, y: Math.max(y, to.spec.steamY), z, life: 0.41, sizeStart: k * 0.94, sizeEnd: k * 3.3, color: light, alpha: 0.34, additive: 1, kind: SpriteKind.Ring });
    to.sprites.flush();
  }
}
