import { IMPACTS, type ImpactLevel } from '../motion/impact.ts';
import { Rng } from '../motion/rng.ts';
import { SAMPLE_RATE, synthCrackle, synthPop } from './dsp.ts';
import { MixGraph, type AudioLevels } from './graph.ts';
import { BED_LAYERS, bedMix, popRate, spaceForStage, SPACES, type BedLayer } from './mix.ts';
import { Duet, SOLOISTS, type Answer } from './ensemble.ts';
import { MUSIC_HOME, MUSIC_WORLD } from './music.ts';

export type { AudioLevels } from './graph.ts';

const POP_VARIATIONS = 8;
const CRACKLE_VARIATIONS = 5;
const MAX_VOICES = 12;
/** Background noises stop here, so they can never take a voice from a click. */
const MAX_BACKGROUND_VOICES = 7;
/** The shortest of the bed's crossfades lasts 0.4s. Do not enqueue ten AudioParam events per frame. */
const MIX_STEP = 0.05;
const MACHINE_VOLUME = 0.72;
/** Seconds between two plays of the same interface sound. */
const UI_MIN_GAP = 0.03;
/** How far big moments push the heap aside. */
const IMPACT_DUCK: Record<ImpactLevel, number> = { tap: 0, small: 0, medium: 0.18, large: 0.38, epic: 0.6 };

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  ends: number;
  background: boolean;
}

interface LoopVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

type WorkerMessage =
  | { kind: 'pop'; index: number; samples: Float32Array }
  | { kind: 'crackle'; index: number; samples: Float32Array }
  | { kind: 'bank'; name: string; samples: Float32Array }
  | { kind: 'space'; index: number; sampleRate: number; left: Float32Array; right: Float32Array };

/** Created lazily on the first gesture, as browsers require. */
export class AudioEngine {
  readonly levels: AudioLevels = { master: 0.85, music: 0.6, effects: 0.9, ui: 0.7 };
  /** When each interface sound last played, so a burst of presses never stacks into noise. */
  private readonly uiClock = new Map<string, number>();
  private context: BaseAudioContext | null = null;
  private graph: MixGraph | null = null;
  private worker: Worker | null = null;
  private workerFailed = false;
  private pops: Array<AudioBuffer | undefined> = [];
  private crackles: Array<AudioBuffer | undefined> = [];
  private readonly rawPops: Array<Float32Array | undefined> = [];
  private readonly rawCrackles: Array<Float32Array | undefined> = [];
  private readonly pendingBank: Array<{ name: string; samples: Float32Array }> = [];
  private readonly pendingSpaces = new Map<number, { sampleRate: number; left: Float32Array; right: Float32Array }>();
  private drainScheduled = false;
  private readonly bank = new Map<string, AudioBuffer>();
  private voices: Voice[] = [];
  private readonly tracks = new Map<string, { bed: LoopVoice; lead: LoopVoice; started: number; beat: number }>();
  private charge: LoopVoice | null = null;
  private wantedTrack = 'home';
  private activeTrack = '';
  private wantedSpace = 0;
  private lead = 0;
  private duet = new Duet();
  private lastMix = -1;
  private ambience = 9;
  private quiet = false;
  private clickDuck = 0.1;
  private readonly rng = new Rng(31);
  private lastPop = -1;
  private ducked = false;

  /** Starts off-thread PCM synthesis before the first gesture (Workers need no gesture). */
  prefetch(): void {
    if (this.worker || this.workerFailed || typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(new URL('./bank.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<WorkerMessage>) => this.onWorkerMessage(event.data);
      worker.onerror = (event) => {
        this.workerFailed = true;
        this.worker = null;
        console.warn('Sound bank failed to load', event.message);
        if (this.graph && !this.graph.hasSpace(this.wantedSpace)) this.graph.setSpace(this.wantedSpace, 0.05, true);
      };
      this.worker = worker;
    } catch {
      this.workerFailed = true;
    }
  }

  unlock(): void {
    if (this.context) {
      this.resume();
      return;
    }
    this.attach(new AudioContext({ latencyHint: 'interactive' }));
  }

  /**
   * Plays into the given context. The game passes a live one and has the sound bank made in a
   * worker; the offline mix check passes an offline one with every sound already made.
   */
  attach(context: BaseAudioContext, sounds?: ReadonlyMap<string, Float32Array>): void {
    this.context = context;
    this.graph = new MixGraph(context);
    this.applyLevels();
    if (sounds) {
      this.graph.setSpace(this.wantedSpace, 0.01, true);
      this.pops = Array.from({ length: POP_VARIATIONS }, (_, i) => this.toBuffer(synthPop(i)));
      this.crackles = Array.from({ length: CRACKLE_VARIATIONS }, (_, i) => this.toBuffer(synthCrackle(i)));
      for (const [name, samples] of sounds) this.addSound(name, samples);
      return;
    }

    this.prefetch();
    // Install any pops/crackles already synthesized while the title was up.
    for (let i = 0; i < POP_VARIATIONS; i += 1) {
      const raw = this.rawPops[i];
      if (raw) {
        this.pops[i] = this.toBuffer(raw);
        this.rawPops[i] = undefined;
      }
    }
    for (let i = 0; i < CRACKLE_VARIATIONS; i += 1) {
      const raw = this.rawCrackles[i];
      if (raw) {
        this.crackles[i] = this.toBuffer(raw);
        this.rawCrackles[i] = undefined;
      }
    }
    if (this.worker) {
      this.graph.setSpace(this.wantedSpace, 0.01, false);
      this.worker.postMessage({ type: 'init', sampleRate: context.sampleRate, space: this.wantedSpace });
    } else {
      this.graph.setSpace(this.wantedSpace, 0.01, true);
      this.pops = Array.from({ length: POP_VARIATIONS }, (_, i) => this.toBuffer(synthPop(i)));
      this.crackles = Array.from({ length: CRACKLE_VARIATIONS }, (_, i) => this.toBuffer(synthCrackle(i)));
    }
    this.flushPendingSpaces();
    this.scheduleDrain();
  }

  private onWorkerMessage(msg: WorkerMessage): void {
    if (msg.kind === 'pop') {
      if (this.context) this.pops[msg.index] = this.toBuffer(msg.samples);
      else this.rawPops[msg.index] = msg.samples;
      return;
    }
    if (msg.kind === 'crackle') {
      if (this.context) this.crackles[msg.index] = this.toBuffer(msg.samples);
      else this.rawCrackles[msg.index] = msg.samples;
      return;
    }
    if (msg.kind === 'space') {
      // Only build the ConvolverNode immediately for the active room; partitioning a 2-3.4s IR
      // runs synchronous FFT setup on the main thread, so stash future rooms until entered.
      if (this.context && this.graph && msg.index === this.wantedSpace && msg.sampleRate === this.context.sampleRate) {
        this.graph.installSpace(msg.index, msg.left, msg.right);
      } else {
        this.pendingSpaces.set(msg.index, { sampleRate: msg.sampleRate, left: msg.left, right: msg.right });
      }
      return;
    }
    // Urgent UI & breakout cues install immediately; larger music/bed stems pace across frames.
    if (this.context && (msg.name.startsWith('ui-') || msg.name === 'buy' || msg.name === 'shovel')) {
      this.addSound(msg.name, msg.samples);
      return;
    }
    this.pendingBank.push({ name: msg.name, samples: msg.samples });
    if (this.context) this.scheduleDrain();
  }

  private flushPendingSpaces(): void {
    if (!this.context || !this.graph) return;
    const data = this.pendingSpaces.get(this.wantedSpace);
    if (data && data.sampleRate === this.context.sampleRate) {
      this.graph.installSpace(this.wantedSpace, data.left, data.right);
      this.pendingSpaces.delete(this.wantedSpace);
    }
  }

  private scheduleDrain(): void {
    if (this.drainScheduled || this.pendingBank.length === 0 || !this.context) return;
    this.drainScheduled = true;
    const pump = (): void => {
      this.drainScheduled = false;
      if (!this.context || this.pendingBank.length === 0) return;
      const start = performance.now();
      let count = 0;
      while (this.pendingBank.length > 0 && count < 4) {
        const next = this.pendingBank.shift()!;
        this.addSound(next.name, next.samples);
        count += 1;
        if (next.samples.length > 200_000 || performance.now() - start >= 1.5) break;
      }
      if (this.pendingBank.length > 0) this.scheduleDrain();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(pump);
    else setTimeout(pump, 16);
  }

  private resume(): void {
    const context = this.context;
    if (context instanceof AudioContext && context.state === 'suspended') void context.resume();
  }

  private toBuffer(samples: Float32Array): AudioBuffer {
    const buffer = this.context!.createBuffer(1, samples.length, SAMPLE_RATE);
    buffer.getChannelData(0).set(samples);
    return buffer;
  }

  private addSound(name: string, samples: Float32Array): void {
    const buffer = this.toBuffer(samples);
    this.bank.set(name, buffer);
    if ((BED_LAYERS as readonly string[]).includes(name)) this.graph!.startBedLayer(name as BedLayer, buffer);
    if (name.startsWith('music-')) this.syncMusic();
  }

  applyLevels(): void {
    this.graph?.applyLevels(this.levels, this.ducked);
  }

  private loop(name: string, destination: AudioNode, gainValue: number, when = 0, offset = 0): LoopVoice | null {
    const buffer = this.bank.get(name);
    if (!buffer || !this.context) return null;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = this.context.createGain();
    gain.gain.value = gainValue;
    source.connect(gain).connect(destination);
    source.start(when || this.context.currentTime, offset);
    return { source, gain };
  }

  // Places ----------------------------------------------------------------------------

  /** Moves the sound into the room of the given stage. */
  setSpace(stage: number): void {
    this.wantedSpace = spaceForStage(stage);
    this.ambience = (this.context?.currentTime ?? 0) + this.rng.range(7, 15);
    this.duet = new Duet();
    if (!this.graph || !this.context) return;
    this.flushPendingSpaces();
    if (!this.graph.setSpace(this.wantedSpace, 0.5, !this.worker)) {
      this.worker?.postMessage({ type: 'space', index: this.wantedSpace, sampleRate: this.context.sampleRate });
    }
    const next = this.wantedSpace + 1;
    if (next < SPACES.length && !this.graph.hasSpace(next) && !this.pendingSpaces.has(next)) {
      this.worker?.postMessage({ type: 'space', index: next, sampleRate: this.context.sampleRate });
    }
  }

  // Music -----------------------------------------------------------------------------

  /** Chooses the piece for the current part of the game; it crossfades in on arrival. */
  setTrack(track: 'home' | 'world'): void {
    this.wantedTrack = track;
    this.syncMusic();
  }

  private syncMusic(): void {
    const context = this.context;
    if (!context || this.activeTrack === this.wantedTrack) return;
    const name = this.wantedTrack;
    let track = this.tracks.get(name);
    if (!track) {
      if (!this.bank.has(`music-${name}-bed`) || !this.bank.has(`music-${name}-lead`)) return;
      const when = context.currentTime + 0.05;
      const bed = this.loop(`music-${name}-bed`, this.graph!.music, 0, when)!;
      const lead = this.loop(`music-${name}-lead`, this.graph!.music, 0, when)!;
      track = { bed, lead, started: when, beat: 60 / (name === 'world' ? MUSIC_WORLD.bpm : MUSIC_HOME.bpm) };
      this.tracks.set(name, track);
    }
    const now = context.currentTime;
    for (const [key, value] of this.tracks) {
      value.bed.gain.gain.setTargetAtTime(key === name ? 1 : 0, now, 0.5);
      if (key !== name) value.lead.gain.gain.setTargetAtTime(0, now, 0.5);
    }
    this.activeTrack = name;
    this.duet = new Duet();
  }

  /** Where the playing piece is within its beat, 0 to 1, or null before any music plays. */
  beatPhase(): number | null {
    const context = this.context;
    const track = this.tracks.get(this.activeTrack);
    if (!context || !track) return null;
    const beats = ((context.currentTime - track.started) % track.bed.source.buffer!.duration) / track.beat;
    return beats < 0 ? 0 : beats % 1;
  }
  // Continuous state --------------------------------------------------------------------

  /** Follows production on the compressed scale of `showIntensity`, and the player's activity. */
  update(intensity: number, activity: number): void {
    const { context, graph } = this;
    if (!context || !graph) return;
    const now = context.currentTime;
    if (now - this.lastMix < MIX_STEP) return;
    const dt = this.lastMix < 0 ? MIX_STEP : now - this.lastMix;
    this.lastMix = now;
    const mix = bedMix(intensity);
    this.clickDuck = mix.clickDuck;
    graph.setBed(mix);
    this.lead += (activity - this.lead) * (1 - Math.exp(-1.2 * dt));
    const track = this.tracks.get(this.activeTrack);
    if (track) track.lead.gain.gain.setTargetAtTime(0.35 + 0.65 * Math.min(1, this.lead), now, 0.6);
    if (this.ducked || this.quiet) return;
    if (track && this.levels.music > 0) {
      const score = this.activeTrack === 'home' ? MUSIC_HOME : MUSIC_WORLD;
      this.duet.step(score, this.wantedSpace, now - track.started, track.bed.source.buffer!.duration, this.playAnswer);
    }
    if (now >= this.ambience) {
      this.ambience = now + this.rng.range(21, 47);
      const bed = this.bank.get(`ambient-${SPACES[this.wantedSpace]!.name}`);
      if (bed && this.lead < 0.89) {
        const side = this.wantedSpace === 1 ? -0.55 : this.rng.sign() * 0.57;
        this.play(bed, this.rng.range(0.96, 1.04), 0.78, true, graph.lane(side));
      }
    }
  }

  private readonly playAnswer = (note: Answer, delay: number): void => {
    const sound = this.bank.get(`note-${SOLOISTS[this.wantedSpace]}`);
    if (!sound || !this.context || !this.graph) return;
    const source = this.context.createBufferSource();
    source.buffer = sound;
    source.playbackRate.value = note.rate;
    const gain = this.context.createGain();
    gain.gain.value = note.gain * (1 - 0.43 * Math.min(1, this.lead));
    source.connect(gain).connect(this.graph.music);
    source.start(this.context.currentTime + delay);
  };

  // One-shots -----------------------------------------------------------------------------

  private play(buffer: AudioBuffer, rate: number, volume: number, background = false, bus?: AudioNode): void {
    const { context, graph } = this;
    if (!context || !graph) return;
    const now = context.currentTime;
    let live = 0, beds = 0;
    for (const voice of this.voices) {
      if (voice.ends <= now) continue;
      if (voice.background) beds++;
      this.voices[live++] = voice;
    }
    this.voices.length = live;
    if (background && (beds >= MAX_BACKGROUND_VOICES || live >= MAX_VOICES)) return;
    if (this.voices.length >= MAX_VOICES) {
      // Background noises go first; anything the player did stays.
      const index = Math.max(0, this.voices.findIndex((voice) => voice.background));
      const [oldest] = this.voices.splice(index, 1);
      oldest!.gain.gain.setTargetAtTime(0, now, 0.004);
      oldest!.source.stop(now + 0.02);
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(bus ?? graph.sfx);
    source.start(now);
    this.voices.push({ source, gain, ends: now + buffer.duration / rate, background });
  }

  pop(combo: number, pan = 0): void {
    if (!this.context || !this.graph) return;
    let index = this.rng.int(0, POP_VARIATIONS);
    if (index === this.lastPop) index = (index + 1) % POP_VARIATIONS;
    this.lastPop = index;
    // If a synthetic click arrives before the worker finishes the first 1ms pop, synth just that one.
    let buffer = this.pops[index];
    if (!buffer) {
      buffer = this.pops.find((b) => b !== undefined);
      if (!buffer) {
        buffer = this.toBuffer(synthPop(index));
        this.pops[index] = buffer;
      }
    }
    const rate = popRate(combo) * this.rng.range(0.964, 1.041);
    this.graph.duckBed(this.clickDuck);
    this.play(buffer, rate, this.rng.range(0.74, 0.92), false, this.graph.lane(pan));
  }

  crackle(pan = 0): void {
    if (!this.context || !this.graph) return;
    const buffer = this.crackles[this.rng.int(0, CRACKLE_VARIATIONS)] ?? this.crackles.find((b) => b !== undefined);
    if (!buffer) return;
    this.play(buffer, this.rng.range(0.85, 1.25), this.rng.range(0.14, 0.26), true, this.graph.lane(pan));
  }

  effect(name: string, level: ImpactLevel = 'small', rate = 1, pan = 0): void {
    const buffer = this.bank.get(name);
    if (!buffer) return;
    if (IMPACT_DUCK[level] > 0) this.graph!.duckBed(IMPACT_DUCK[level]);
    this.play(buffer, rate, IMPACTS[level].volume, false, this.graph!.lane(pan));
  }

  /** An interface sound: dry, close, a hair different in pitch each time. */
  ui(name: string, rate = 1): void {
    const { context, graph } = this;
    const buffer = this.bank.get(name);
    if (!context || !graph || !buffer) return;
    const now = context.currentTime;
    if (now - (this.uiClock.get(name) ?? -1) < UI_MIN_GAP) return;
    this.uiClock.set(name, now);
    this.play(buffer, rate * this.rng.range(0.97, 1.03), 1, false, graph.ui);
  }

  /** A machine at work: never twice at quite the same pitch, and never in the way. */
  machine(name: string, pan = 0): void {
    const buffer = this.bank.get(name);
    // A purchase's entrance takes precedence over the quieter perpetual production sounds.
    if (buffer) this.play(buffer, this.rng.range(0.95, 1.05), MACHINE_VOLUME, !name.startsWith('arrive-'), this.graph!.lane(pan));
  }

  setCharge(charge: number, charging: boolean): void {
    const { context, graph } = this;
    if (!context || !graph) return;
    if (charging && !this.charge) this.charge = this.loop('cannon-charge', graph.sfx, 0);
    const voice = this.charge;
    if (!voice) return;
    const now = context.currentTime;
    if (charging) {
      voice.gain.gain.setTargetAtTime(0.25 + charge * 0.5, now, 0.02);
      voice.source.playbackRate.setTargetAtTime(0.7 + charge * charge * 1.5, now, 0.02);
    } else {
      voice.gain.gain.setTargetAtTime(0, now, 0.012);
      voice.source.stop(now + 0.1);
      this.charge = null;
    }
  }

  setPaused(paused: boolean): void {
    this.quiet = paused;
    if (paused) this.setCharge(0, false);
    if (!this.context || !this.graph) return;
    if (!paused) this.resume();
    this.graph.setWorldPaused(paused);
  }

  /** Everything drops away for the silent beat before a breakout. */
  duck(silent: boolean): void {
    if (!this.graph) return;
    this.ducked = silent;
    this.graph.silence(silent, this.levels);
  }
}
