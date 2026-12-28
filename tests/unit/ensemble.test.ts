import { describe, expect, it } from 'vitest';
import { SOUND_RECIPES, LOAD_ORDER } from '../../src/audio/bank.ts';
import { answer, Duet, SOLOISTS } from '../../src/audio/ensemble.ts';
import { MUSIC_HOME, MUSIC_WORLD } from '../../src/audio/music.ts';
import { SPACES, popRate } from '../../src/audio/mix.ts';
import { SAMPLE_RATE, synthPop } from '../../src/audio/dsp.ts';

describe('chamber parts', () => {
  it('opens on short UI sounds, and every stop gets its instrument and ambient cue', () => {
    expect(new Set(LOAD_ORDER).size).toBe(LOAD_ORDER.length);
    expect(LOAD_ORDER.indexOf('ui-press')).toBeLessThan(LOAD_ORDER.indexOf('layer-roar'));
    expect(SOLOISTS).toHaveLength(SPACES.length);
    for (const [stage, space] of SPACES.entries()) {
      expect(SOUND_RECIPES[`ambient-${space.name}`]).toBeTypeOf('function');
      expect(SOUND_RECIPES[`note-${SOLOISTS[stage]}`]).toBeTypeOf('function');
    }
  });

  it('plays each answer once at 20 Hz or 144 Hz, even across a loop join', () => {
    for (const stage of [0, 1, 2, 3, 4]) {
      const score = stage < 2 ? MUSIC_HOME : MUSIC_WORLD;
      const period = Math.floor(64 * 60 * SAMPLE_RATE / score.bpm) / SAMPLE_RATE;
      const expected = Array.from({ length: 32 }, (_, bar) => answer(score, stage, bar)
        .map(n => Math.round((bar * period / 16 + n.at) * 1000))).flat();
      for (const rate of [20, 144]) {
        const duet = new Duet();
        const times: number[] = [];
        for (let now = 0; now < period * 2; now += 1 / rate) {
          duet.step(score, stage, now, period, (note, delay) => {
            times.push(Math.round((now + delay) * 1000));
            if (delay < 0 || note.rate <= 0 || note.rate > 3) throw new Error('invalid response');
          });
        }
        expect(times).toEqual(expected);
      }
    }
  });

  it('skips bars while suspended instead of starting a backlog', () => {
    const duet = new Duet();
    const calls: number[] = [];
    for (const time of [0.22, 13, 12345.6]) duet.step(MUSIC_HOME, 1, time, 64 * 60 / 104, (_, delay) => calls.push(delay));
    expect(calls.length).toBeLessThanOrEqual(2);
    expect(calls.every(t => t <= 0.19 && t >= 0)).toBe(true);
  });

  it('retains a low answer in a very long combo and tapers every pop before it stops', () => {
    const rates = Array.from({ length: 200 }, (_, i) => popRate(200 + i));
    expect(Math.max(...rates)).toBeLessThan(3.01);
    expect(Math.min(...rates)).toBeLessThan(1.7);
    for (const rate of [44100, 48000]) for (let i = 0; i < 8; i++) {
      const pop = synthPop(i, rate);
      expect(pop[pop.length - 1]).toBeCloseTo(0);
      expect(Math.max(...pop.map(Math.abs))).toBeCloseTo(0.82);
    }
  });
});
