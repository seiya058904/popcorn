import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GRAB_AT, GRIP, HAND_IN, PALM, PLANET_RADIUS, POP_AT, approach, endingCamera, fitEnding, flex, standOnMoon } from '../../src/render/scenes/ending.ts';

describe('closing shot', () => {
  it('keeps the lunar crew planted on the same footprints when the moon turns and squashes', () => {
    const moon = new THREE.Group(), actor = new THREE.Group();
    moon.position.set(-64, 40, -56);
    const normal = new THREE.Vector3(-0.38, 0.84, 0.39).normalize();
    for (const squeeze of [0, 0.04, 0.13, 0.16]) {
      moon.rotation.y += 0.12;
      moon.scale.set(1.42 / Math.sqrt(1 - squeeze), 1.42 * (1 - squeeze), 1.42 / Math.sqrt(1 - squeeze));
      standOnMoon(actor, moon, normal, 12.4, 0);
      const footprint = moon.localToWorld(normal.clone().multiplyScalar(12.4));
      expect(actor.position.distanceTo(footprint)).toBeLessThan(1e-8);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(actor.quaternion);
      const groundNormal = normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(moon.matrixWorld));
      expect(up.dot(groundNormal)).toBeCloseTo(1, 7);
      standOnMoon(actor, moon, normal, 12.4, 0.5);
      expect(actor.position.distanceTo(footprint.addScaledVector(up, 0.5))).toBeLessThan(1e-8);
    }
  });

  it('all fingers touch the sphere without passing through it, even on the way in', () => {
    const closest = new Float64Array(GRIP.length).fill(1000);
    for (let tick = 0; tick <= 216; ++tick) {
      const t = HAND_IN + (GRAB_AT - HAND_IN) * tick / 216;
      for (let i = 0; i < GRIP.length; ++i) {
        const { x, y, z, joints } = GRIP[i]!;
        const offset = approach(t);
        let bx = PALM + x + offset, by = y;
        let turn = 0;
        for (let j = 0; j < joints.length; ++j) {
          const { radius, length } = joints[j]!;
          turn += flex(t, i, j);
          const dx = -Math.sin(turn), dy = Math.cos(turn);
          const distance = Math.max(0, Math.min(length, -(bx * dx + by * dy)));
          const skin = Math.hypot(bx + dx * distance, by + dy * distance, z) - radius - PLANET_RADIUS;
          closest[i] = Math.min(closest[i]!, skin);
          if (tick === 216) expect(Math.abs(skin)).toBeLessThan(0.48);
          bx += dx * length;
          by += dy * length;
        }
      }
    }
    expect(Math.min(...closest)).toBeGreaterThan(-0.48);
  });

  it('keeps the moon and the expanded kernel inside the view during the pop', () => {
    for (const calm of [false, true]) {
      for (const aspect of [16 / 9, 1, 9 / 19.5]) {
        const fov = fitEnding(27, aspect);
        const camera = new THREE.PerspectiveCamera(fov, aspect, 1, 1400);
        for (const time of [3.5, 7.7, POP_AT, POP_AT + 0.16, POP_AT + 0.54, 10.4, 12, GRAB_AT, 17.9]) {
          const { position, target } = endingCamera(time, calm);
          camera.position.copy(position);
          camera.lookAt(target);
          camera.updateMatrixWorld();
          const r = time < POP_AT ? 18 : 22;
          for (const offset of [[r, 0], [-r, 0], [0, r], [0, -r]] as const) {
            const p = new THREE.Vector3(-64 + offset[0], 40 + offset[1], -56).project(camera);
            expect(Math.max(Math.abs(p.x), Math.abs(p.y)), 't=' + time + ' aspect=' + aspect).toBeLessThan(0.988);
          }
        }
      }
    }
  });
});
