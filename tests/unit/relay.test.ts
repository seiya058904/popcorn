import * as THREE from 'three';
import { describe, it, expect } from 'vitest';
import { carryHorizon, flightPosition } from '../../src/render/fx/relay.ts';

describe('crossing between scales', () => {
  it('keeps a projected detail fixed when the town first settles onto a tilted globe', () => {
    const view = new THREE.PerspectiveCamera(27, 16 / 9, 0.1, 1400);
    const ground = new THREE.Vector3(14.5, -5.55, 11.5);
    const turn = new THREE.Quaternion().setFromUnitVectors(view.up, new THREE.Vector3(14.5, 28.45, 11.5).normalize());
    const nest = (v: THREE.Vector3) => v.clone().multiplyScalar(0.058).applyQuaternion(turn).add(ground);
    view.position.set(2, 54, 138);
    const target = new THREE.Vector3(0, 4, 0);
    view.lookAt(target);
    view.updateMatrixWorld();
    const tower = new THREE.Vector3(36, 31, -29);
    const old = tower.clone().project(view);
    view.position.copy(nest(view.position));
    carryHorizon(view.up, turn, 0);
    view.lookAt(nest(target));
    view.updateMatrixWorld();
    const next = nest(tower).project(view);
    expect(next.x).toBeCloseTo(old.x, 9);
    expect(next.y).toBeCloseTo(old.y, 9);
    expect(carryHorizon(view.up, turn, 1).toArray()).toEqual([0, 1, 0]);
  });

  it('launches and lands in world space and clears the frame on neither side during flight', () => {
    for (const aspect of [320 / 890, 390 / 844, 1, 16 / 9, 21 / 9]) {
      const camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 1400);
      camera.position.set(0, 10, 20);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      const p = new THREE.Vector3();
      const start = new THREE.Vector3(-1, 2, 0);
      const end = new THREE.Vector3(1, 1, -1);
      for (const side of [1, -1]) for (let i = 0; i <= 120; i++) {
        const size = flightPosition(p, camera, 21, start, end, i / 120, side);
        if (i === 0) expect(p.distanceTo(start)).toBeCloseTo(0);
        if (i === 120) expect(p.distanceTo(end)).toBeCloseTo(0);
        const r = p.clone().add(new THREE.Vector3(size, 0, 0)).project(camera);
        p.project(camera);
        expect(Math.abs(p.x) + r.distanceTo(p)).toBeLessThan(0.88);
        expect(Math.abs(p.y) + r.distanceTo(p) * aspect).toBeLessThan(0.86);
      }
    }
  });
});
