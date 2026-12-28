import { describe, expect, it } from 'vitest';
import { Group, Matrix4 } from 'three';
import { Spring } from '../../src/motion/ease.ts';
import { MILESTONES, PRODUCERS } from '../../src/content/producers.ts';
import { isMilestone } from '../../src/sim/economy.ts';
import { machineRank, UNIT_DEFS } from '../../src/render/units.ts';
import { Kit, P, M, type UnitState } from '../../src/render/machines/common.ts';
import { PartRig } from '../../src/render/geometry/rig.ts';
import type { Stage } from '../../src/render/core/stage.ts';

describe('machine workshop', () => {
  it('fits the new parts on the exact purchase that improves output, including repeat awards', () => {
    expect(Object.keys(UNIT_DEFS)).toHaveLength(PRODUCERS.length);
    for (let n = 1; n <= 301; n++) expect(machineRank(n) > machineRank(n - 1)).toBe(isMilestone(n));
    expect(MILESTONES.map((m) => machineRank(m.at))).toEqual([1, 2, 3, 4, 5]);
  });

  for (const [name, def] of Object.entries(UNIT_DEFS)) {
    it(`poses each part of ${name} once through arrival, wind-up, recoil and upgrades`, () => {
      if (def.release) {
        expect(def.release.length).toBeGreaterThan(0);
        for (const [n, beat] of def.release.entries()) {
          expect(beat.after).toBeGreaterThan(def.release[n - 1]?.after ?? -1);
          if (beat.part !== undefined) expect(def.parts[beat.part]).toBeDefined();
        }
      }
      for (const [rank, tier] of [0, 0, 1, 2, 2, 3].entries()) {
        for (const [age, kick, timer, index] of [[0.18, 0, 1, 0], [4, 0, 0.04, 1], [20, 1, 2, 0], [2000, 0.46, 1.4, 2]] as const) {
          const st: UnitState = {
            rank, age, enter: Math.min(1, age), beat: 1, enterX: 0, timer, period: 2, sinceShot: 2 - timer, hop: new Spring(0, 260, 11),
            shake: kick, kick, spin: age * 2.7, lidSpin: 4.5, sunk: 0, morph: 1, travel: age, poke: new Spring(0, 300, 9), hover: 0,
          };
          const written: number[] = [];
          def.pose(st, age, index, tier, new Matrix4(), (id, m) => {
            if (!m.elements.every(Number.isFinite)) throw new Error(`invalid transform for ${name} part ${id}`);
            written.push(id);
          });
          expect(written.sort((a, b) => a - b)).toEqual(def.parts.map((_, i) => i));
        }
      }
    });
  }

  it('skips inactive upgrade triangles without clipping the separate ink index', () => {
    const fakeStage = { shadow: { add() {} } } as unknown as Stage;
    const parts = [true, false, true].map((ink) => {
      const kit = new Kit();
      kit.add(P.slab(1, 1, 1), M.red);
      return { geometry: kit.build(), ink };
    });
    const rig = new PartRig(fakeStage, new Group(), parts, 1);
    for (const [last, body, ink] of [[0, 36, 36], [2, 108, 72], [1, 72, 36], [-1, 0, 0], [2, 108, 72]] as const) {
      rig.trimAfter(last);
      expect(rig.body.geometry.drawRange.count).toBe(body);
      expect(rig.ink!.geometry.drawRange.count).toBe(ink);
    }
  });
});
