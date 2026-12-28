import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { earthSpec } from '../../src/render/scenes/earth.ts';
import { PLANET_RADIUS } from '../../src/render/scenes/ending.ts';
import { machinePoint } from '../../src/render/units.ts';
import { townSpec } from '../../src/render/scenes/town.ts';

describe('machine foundations on the globe', () => {
  const center = new Vector3(0, -PLANET_RADIUS, 0);
  const lots = [...earthSpec.slots!.factory!, ...earthSpec.slots!.volcano!];
  it('keeps the eleven machine sites and the nested town separate', () => {
    const locations = lots.map((slot) => machinePoint(slot, 0, new Vector3()));
    locations.push(townSpec.nest!.position);
    expect(locations).toHaveLength(12);
    for (let i = 0; i < locations.length; ++i) {
      for (let j = 0; j < i; ++j) expect(locations[i]!.distanceTo(locations[j]!)).toBeGreaterThan(11.32);
    }
  });
  it('puts the pick centre and effects on a radial axis through each foundation', () => {
    for (const slot of lots) {
      const foot = machinePoint(slot, 0, new Vector3());
      const aim = machinePoint(slot, 2.67, new Vector3());
      expect(foot.distanceTo(center)).toBeCloseTo(PLANET_RADIUS - 0.531, 7);
      expect(aim.distanceTo(center)).toBeCloseTo(foot.distanceTo(center) + slot.scale! * 2.67, 7);
    }
  });
});
