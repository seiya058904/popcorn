import { LOAD_ORDER, SOUND_RECIPES } from './bank.ts';
import { synthCrackle, synthPop, synthSpace } from './dsp.ts';
import { SPACES } from './mix.ts';

type Request =
  | { type: 'init'; sampleRate: number; space: number }
  | { type: 'space'; index: number; sampleRate: number };

const POP_VARIATIONS = 8;
const CRACKLE_VARIATIONS = 5;

/**
 * Synthesizes pops, crackles, room impulse responses and the sound bank off the main thread.
 * Yields between items so an urgent room-reverb request preempts background bank synthesis.
 */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
  close(): void;
};

let sampleRate = 0;
const builtSpaces = new Set<number>();
const urgentSpaces: number[] = [];
const backgroundSpaces: number[] = [];
let popCursor = 0;
let crackleCursor = 0;
let bankCursor = 0;
let scheduled = false;

function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  setTimeout(step, 0);
}

function sendSpace(index: number): void {
  if (!sampleRate || builtSpaces.has(index) || !SPACES[index]) return;
  builtSpaces.add(index);
  const space = SPACES[index]!;
  const left = synthSpace(space, 0, sampleRate);
  const right = synthSpace(space, 1, sampleRate);
  scope.postMessage({ kind: 'space', index, sampleRate, left, right }, [left.buffer, right.buffer]);
}

function step(): void {
  scheduled = false;
  // 1. Preempt immediately for an active/requested room IR once AudioContext sampleRate is known.
  while (urgentSpaces.length > 0) {
    const index = urgentSpaces.shift()!;
    if (!builtSpaces.has(index)) {
      sendSpace(index);
      schedule();
      return;
    }
  }
  // 2. First pops and crackles so the very first click has full variety with zero main-thread DSP.
  if (popCursor < POP_VARIATIONS) {
    const index = popCursor++;
    const samples = synthPop(index);
    scope.postMessage({ kind: 'pop', index, samples }, [samples.buffer]);
    schedule();
    return;
  }
  if (crackleCursor < CRACKLE_VARIATIONS) {
    const index = crackleCursor++;
    const samples = synthCrackle(index);
    scope.postMessage({ kind: 'crackle', index, samples }, [samples.buffer]);
    schedule();
    return;
  }
  // 3. Stream prioritized sound bank recipes, yielding after each recipe so room requests cut in.
  if (bankCursor < LOAD_ORDER.length) {
    const name = LOAD_ORDER[bankCursor++]!;
    const samples = SOUND_RECIPES[name]!();
    scope.postMessage({ kind: 'bank', name, samples }, [samples.buffer]);
    schedule();
    return;
  }
  // 4. Pre-build remaining rooms once the bank is finished, then close the worker cleanly.
  while (backgroundSpaces.length > 0) {
    const index = backgroundSpaces.shift()!;
    if (!builtSpaces.has(index)) {
      sendSpace(index);
      schedule();
      return;
    }
  }
  if (sampleRate > 0 && builtSpaces.size >= SPACES.length) scope.close();
}

scope.onmessage = (event: MessageEvent<Request>) => {
  const msg = event.data;
  if (msg.type === 'init') {
    sampleRate = msg.sampleRate;
    if (!builtSpaces.has(msg.space)) urgentSpaces.unshift(msg.space);
    // Only pre-build the immediately following room off-thread; later rooms wait until reached.
    const next = msg.space + 1;
    if (next < SPACES.length && !builtSpaces.has(next) && !backgroundSpaces.includes(next)) {
      backgroundSpaces.push(next);
    }
    schedule();
  } else if (msg.type === 'space') {
    if (!sampleRate) sampleRate = msg.sampleRate;
    if (!builtSpaces.has(msg.index) && !urgentSpaces.includes(msg.index)) {
      urgentSpaces.push(msg.index);
      schedule();
    }
  }
};

schedule();
