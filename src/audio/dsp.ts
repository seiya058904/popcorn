import { Rng } from '../motion/rng.ts';
import type { AcousticSpace } from './mix.ts';

export const SAMPLE_RATE = 44100;

/** One-pole filters, enough for the percussive material used here. */
export class OnePole {
  private value = 0;
  private readonly coefficient: number;

  constructor(cutoffHz: number, sampleRate = SAMPLE_RATE) {
    this.coefficient = 1 - Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
  }

  low(input: number): number {
    this.value += this.coefficient * (input - this.value);
    return this.value;
  }

  high(input: number): number {
    return input - this.low(input);
  }
}

export type BiquadKind = 'low' | 'high' | 'band';

/** RBJ biquad, used where a one-pole slope is too gentle. */
export class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private readonly kind: BiquadKind;
  private readonly q: number;

  private readonly sampleRate: number;

  constructor(kind: BiquadKind, frequency: number, q = 0.707, sampleRate = SAMPLE_RATE) {
    this.sampleRate = sampleRate;
    this.kind = kind;
    this.q = q;
    this.set(frequency);
  }

  set(frequency: number): void {
    const w = (2 * Math.PI * Math.min(frequency, this.sampleRate * 0.45)) / this.sampleRate;
    const alpha = Math.sin(w) / (2 * this.q);
    const c = Math.cos(w);
    const a0 = 1 + alpha;
    let b0: number;
    let b1: number;
    let b2: number;
    if (this.kind === 'low') {
      b0 = (1 - c) / 2;
      b1 = 1 - c;
      b2 = b0;
    } else if (this.kind === 'high') {
      b0 = (1 + c) / 2;
      b1 = -(1 + c);
      b2 = b0;
    } else {
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * c) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

export function normalizePeak(samples: Float32Array, peak: number): Float32Array {
  let max = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const a = Math.abs(samples[i]!);
    if (a > max) max = a;
  }
  if (max > 0) {
    const gain = peak / max;
    for (let i = 0; i < samples.length; i += 1) samples[i]! *= gain;
  }
  return samples;
}

/** Scales to a target RMS, then soft-limits so peaks stay safe. */
export function normalizeRms(samples: Float32Array, rms: number, ceiling = 0.92): Float32Array {
  let energy = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i]!;
    energy += sample * sample;
  }
  const current = Math.sqrt(energy / Math.max(1, samples.length));
  const gain = current > 0 ? rms / current : 1;
  const knee = ceiling * 0.7;
  const headroom = ceiling * 0.3;
  const invHeadroom = 1 / headroom;
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i]! * gain;
    const abs = Math.abs(x);
    samples[i] = abs < knee ? x : Math.sign(x) * (knee + headroom * Math.tanh((abs - knee) * invHeadroom));
  }
  return samples;
}

export function fadeEdges(samples: Float32Array, inSeconds: number, outSeconds: number): Float32Array {
  const fadeIn = Math.floor(inSeconds * SAMPLE_RATE);
  const fadeOut = Math.floor(outSeconds * SAMPLE_RATE);
  for (let i = 0; i < fadeIn && i < samples.length; i += 1) samples[i]! *= i / fadeIn;
  for (let i = 0; i < fadeOut && i < samples.length; i += 1) samples[samples.length - 1 - i]! *= i / fadeOut;
  return samples;
}

/** Folds the end of a buffer over its start, so it loops without a click. */
export function makeLoop(samples: Float32Array, crossfadeSeconds: number): Float32Array {
  const overlap = Math.floor(crossfadeSeconds * SAMPLE_RATE);
  const length = samples.length - overlap;
  const out = samples.slice(0, length);
  for (let i = 0; i < overlap; i += 1) {
    const t = i / overlap;
    const fadeIn = Math.sin((t * Math.PI) / 2);
    const fadeOut = Math.cos((t * Math.PI) / 2);
    out[i] = out[i]! * fadeIn + samples[length + i]! * fadeOut;
  }
  return out;
}

export const seconds = (s: number): Float32Array => new Float32Array(Math.floor(s * SAMPLE_RATE));

/**
 * The manual "pop": a tight transient, a falling pitched body and a breath of air.
 * Variation numbers shift every component so repeats do not machine-gun.
 */
export function synthPop(variation: number, sampleRate = SAMPLE_RATE): Float32Array {
  const rng = new Rng(1000 + variation * 91);
  const duration = 0.17;
  const out = new Float32Array(Math.floor(duration * sampleRate));
  const base = rng.range(316, 477);
  const sweep = rng.range(1.53, 2.43);
  const bodyDecay = rng.range(0.013, 0.024);
  const airHigh = new OnePole(rng.range(1800, 2600), sampleRate);
  const airLow = new OnePole(rng.range(5200, 7000), sampleRate);
  const clickHigh = new OnePole(3400, sampleRate);
  const shell = new Biquad('band', rng.range(710, 1490), 1.54, sampleRate);
  const bodyNoise = new Biquad('band', base * 1.43, 2.92, sampleRate);
  const texture = rng.range(0.79, 1.23);
  const first = rng.range(0.006, 0.012);
  const last = first + rng.range(0.011, 0.031);
  const thud = rng.range(164, 234);
  const invSr = 1 / sampleRate;
  const tauInvSr = (2 * Math.PI) * invSr;
  const sweepStep = Math.exp(-invSr / 0.0075);
  const bodyStep = Math.exp(-invSr / bodyDecay);
  const clickStep = Math.exp(-invSr / 0.0016);
  const airStep = Math.exp(-invSr / 0.024);
  const ventStep = Math.exp(-invSr / 0.029);
  const puffEnvStep = Math.exp(-invSr / 0.022);
  const puffFreqStep = Math.exp(-85 * invSr);
  const firstIdx = Math.round(first * sampleRate);
  const lastIdx = Math.round(last * sampleRate);
  const split1Up = Math.exp(invSr / 0.0026);
  const split1Down = 1 / split1Up;
  const split2Up = Math.exp(invSr / 0.003);
  const split2Down = 1 / split2Up;
  let split1 = Math.exp(-first / 0.0026);
  let split2 = 0.74 * Math.exp(-last / 0.003);
  let sweepEnv = 1;
  let bodyEnv = 1;
  let clickEnv = 1;
  let airEnv = 1;
  let ventEnv = 1;
  let puffEnv = 1;
  let puffFreqEnv = 1;
  let phase = 0;
  for (let i = 0; i < out.length; i += 1) {
    const t = i * invSr;
    const frequency = base * (1 + (sweep - 1) * sweepEnv);
    phase += tauInvSr * frequency;
    const attack = t < 0.0006 ? t / 0.0006 : 1;
    const body = Math.sin(phase + 0.35 * Math.sin(phase * 2)) * bodyEnv * attack;
    const noise = rng.next() * 2 - 1;
    const click = clickHigh.high(noise) * clickEnv * attack;
    const air = airLow.low(airHigh.high(noise)) * airEnv * attack;
    // Two brittle folds part just after the pop. The lower pressure wave keeps
    // its weight when the combo sends the first transient up an octave.
    const hull = shell.run(noise) * (split1 + split2) * 1.65;
    const vent = bodyNoise.run(noise) * ventEnv * attack;
    const puff = Math.sin(2 * Math.PI * (thud * t + 0.57 * (1 - puffFreqEnv))) * puffEnv * attack;
    out[i] = Math.tanh((body * 0.53 + puff * 0.38 + (hull + vent * 3.2 + click * 0.42 + air * 0.56) * texture) * 1.54);
    sweepEnv *= sweepStep;
    bodyEnv *= bodyStep;
    clickEnv *= clickStep;
    airEnv *= airStep;
    ventEnv *= ventStep;
    puffEnv *= puffEnvStep;
    puffFreqEnv *= puffFreqStep;
    split1 *= i < firstIdx ? split1Up : split1Down;
    split2 *= i < lastIdx ? split2Up : split2Down;
  }
  const tail = Math.floor(0.012 * sampleRate);
  for (let i = 0; i < tail; i += 1) out[out.length - 1 - i]! *= i / tail;
  return normalizePeak(out, 0.82);
}

/**
 * Impulse response of a room: a few distinct echoes, then a noise tail that darkens as it fades.
 * Each channel gets its own seed, which is what makes the room feel wide.
 */
export function synthSpace(space: AcousticSpace, channel: number, sampleRate: number): Float32Array {
  const out = new Float32Array(Math.ceil((space.preDelay + space.decay) * sampleRate));
  const rng = new Rng(7000 + channel * 13 + Math.round(space.decay * 100));
  const tau = space.decay / 6.91;
  const start = Math.floor(space.preDelay * sampleRate);
  const invSr = 1 / sampleRate;
  const negTwoPiInvSr = (-2 * Math.PI) * invSr;
  const envStep = Math.exp(-invSr / tau);
  const cutStep = Math.exp(-invSr / (tau * 0.7));
  const cutSpan = space.brightHz - space.darkHz;
  const darkHz = space.darkHz;
  const attackSamples = 0.004 * sampleRate;
  const invAttack = 1 / attackSamples;
  let env = 1;
  let cutDecay = 1;
  let coeff = 1 - Math.exp(negTwoPiInvSr * (darkHz + cutSpan));
  let low = 0;
  for (let i = start; i < out.length; i += 1) {
    const n = i - start;
    // The cutoff glides on a 45-340ms time constant; refreshing every 8 samples (<0.2ms) keeps
    // filter response within <1e-5 while avoiding ~900k Math.exp() calls per room.
    if ((n & 7) === 0) {
      coeff = 1 - Math.exp(negTwoPiInvSr * (darkHz + cutSpan * cutDecay));
    }
    low += coeff * (rng.next() * 2 - 1 - low);
    const attack = n < attackSamples ? n * invAttack : 1;
    out[i] = low * env * attack;
    env *= envStep;
    cutDecay *= cutStep;
  }
  space.echoes.forEach(([delay, level], index) => {
    // The two ears hear each reflection at slightly different moments.
    const at = Math.floor((delay * (channel === 0 ? 1 : 1.07) + index * 0.0003) * sampleRate);
    let echoEnv = 1;
    const echoStep = Math.exp(-1 / 6);
    for (let i = 0; i < 24 && at + i < out.length; i += 1) {
      out[at + i]! += level * echoEnv * (i % 2 === 0 ? 1 : -0.6);
      echoEnv *= echoStep;
    }
  });
  return normalizePeak(out, 0.8);
}

/** Softer, duller crackle for machines. */
export function synthCrackle(variation: number, sampleRate = SAMPLE_RATE): Float32Array {
  const rng = new Rng(5000 + variation * 53);
  const out = new Float32Array(Math.floor(0.08 * sampleRate));
  const band = new OnePole(rng.range(900, 1500), sampleRate);
  const lowPass = new OnePole(rng.range(3500, 4800), sampleRate);
  const invSr = 1 / sampleRate;
  const envStep = Math.exp(-invSr / 0.011);
  const attackSamples = 0.0004 * sampleRate;
  const invAttack = 1 / attackSamples;
  let env = 1;
  for (let i = 0; i < out.length; i += 1) {
    const noise = rng.next() * 2 - 1;
    const attack = i < attackSamples ? i * invAttack : 1;
    out[i] = lowPass.low(band.high(noise)) * attack * env;
    env *= envStep;
  }
  return normalizePeak(out, 0.6);
}
