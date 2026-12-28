import type { MusicSpec } from './music.ts';

/** A second player answers the melody. Short samples, scheduled against the same
 * audio clock as the two long stems, keep the score light even on a phone.
 * The numbers after the beat index a chord from the walking bass score. */
const phrases: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[0, 0], [0.5, 1], [1, 2], [2.5, 1], [3, 0]], // wooden spoons
  [[0.5, 2], [1, 3], [1.5, 2], [2.5, 1], [3.5, 0]], // plucked strings
  [[0, 0], [1.5, 2], [2, 1], [3, 2]], // theatre reed
  [[0, 2], [0.5, 3], [1.5, 1], [2, 2], [3, 1], [3.5, 0]], // fairground
  [[0, 0], [1, 2], [2, 3], [3.5, 1]], // orbit
];

export const SOLOISTS = ['spoon', 'mandolin', 'reed', 'pipe', 'glass'] as const;

export interface Answer {
  at: number;
  rate: number;
  gain: number;
}

/** One bar in seconds. Absolute bar numbers vary the response on successive trips
 * around the 16-bar loop. Leave the first statement of each theme to the lead. */
export function answer(spec: MusicSpec, stage: number, bar: number): Answer[] {
  const turn = Math.floor(bar / 16);
  if (bar % 2 === 0 || (bar + stage * 2 + turn * 2) % 8 === 3) return [];
  const phrase = phrases[stage]!;
  const beat = 60 / spec.bpm;
  const notes: Answer[] = [];
  for (const [b, degree] of phrase) {
    if (turn % 3 === 1 && b < 1) continue;
    const i = (2 * bar + Math.floor(b / 2)) % spec.chords.length;
    const [root, chord] = spec.chords[i]!;
    const offset = turn % 3 === 2 ? 3 - degree : degree;
    const midi = spec.root + (root > 6 ? root - 12 : root) + chord[offset]!;
    const when = Number.isInteger(b) ? b : Math.floor(b) + spec.swing;
    notes.push({ at: when * beat, rate: 2 ** ((midi - 60) / 12), gain: b % 1 === 0 ? 0.38 : 0.26 });
  }
  return notes;
}

/** Advance by the actual period of the rounded PCM loop, even after several hours.
 * Schedule only the next few notes. A late frame can skip a note but never replays a backlog. */
export class Duet {
  private bar = -1;
  private next = 0;
  private notes: Answer[] = [];

  step(spec: MusicSpec, stage: number, seconds: number, period: number, play: (note: Answer, delay: number) => void): void {
    const horizon = seconds + 0.19;
    if (horizon < 0) return;
    const length = period / 16;
    const bar = Math.floor(horizon / length);
    if (this.bar !== bar) {
      this.bar = bar;
      this.notes = answer(spec, stage, bar);
      this.next = 0;
    }
    while (this.next < this.notes.length) {
      const note = this.notes[this.next]!;
      const delay = this.bar * length + note.at - seconds;
      if (delay > 0.19) return;
      this.next++;
      if (delay >= -0.025) play(note, Math.max(delay, 0));
    }
  }
}
