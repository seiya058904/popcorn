import { describe, expect, it } from 'vitest';
import { Programme } from '../../src/render/scenes/programme.ts';

describe('cinema projection', () => {
  it('runs one leader even if the player earns nothing after the reel change', () => {
    const film = new Programme();
    film.update(0.08, 0, true, false);
    expect(film.show).toBe(0);
    const digits = new Set<number>();
    for (let i = 0; i < 600; ++i) {
      film.update(0.31, 1 / 60, false, false);
      if (film.show === 1) digits.add(3 - Math.floor(film.seconds));
    }
    expect([...digits]).toEqual([3, 2, 1]);
    expect(film.show).toBe(2);
    expect(film.night).toBe(0);
    film.update(0.93, 1 / 60, false, false);
    expect(film.show).toBe(2);
    expect(film.night).toBe(1);
  });

  it('jumps to the feature on resume and in reduced motion, resetting for a fresh run', () => {
    for (const calm of [true, false]) {
      const film = new Programme();
      film.update(0.4, 0.01, !calm, calm);
      expect(film.show).toBe(2);
      film.update(0.1, 0, true, calm);
      expect(film.show).toBe(0);
    }
  });
});
