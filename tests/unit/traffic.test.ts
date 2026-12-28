import { describe, expect, it } from 'vitest';
import { driveAngle, tangentYaw } from '../../src/render/scenes/traffic.ts';

describe('ring road', () => {
  it('cannot rewind during a jump in production, even in a very old scene', () => {
    let phase = driveAngle(0, 3600, 0.05);
    for (const level of [0.08, 0.16, 0.75, 0.84, 0.99]) {
      const next = driveAngle(phase, 1 / 30, level);
      expect(next).toBeGreaterThanOrEqual(phase);
      expect(next - phase).toBeLessThan(0.0044);
      phase = next;
    }
    expect(driveAngle(phase, 5, 1)).toBe(phase);
    expect(driveAngle(Math.PI * 2 - 0.000001, 1 / 30, 0)).toBeLessThan(0.005);
  });
  it('faces the direction of travel in each lane, on foot and on wheels', () => {
    for (const car of [false, true]) for (const dir of [1, -1]) for (let i = 0; i < 16; ++i) {
      const angle = i * Math.PI / 8;
      const yaw = tangentYaw(angle, dir, car);
      const x = car ? Math.cos(yaw) : Math.sin(yaw);
      const z = car ? -Math.sin(yaw) : Math.cos(yaw);
      expect(x).toBeCloseTo(-dir * Math.sin(angle));
      expect(z).toBeCloseTo(dir * Math.cos(angle));
    }
  });
});
