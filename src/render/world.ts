import * as THREE from 'three';
import type { Recipe } from '../content/flavors.ts';
import { STAGES } from '../content/stages.ts';
import type { EventBus } from '../events/bus.ts';
import type { GameEvents } from '../events/game-events.ts';
import { clamp01, easeInOutCubic, easeOutCubic, lerp } from '../motion/ease.ts';
import type { ImpactDirector } from '../motion/impact.ts';
import { Rng } from '../motion/rng.ts';
import { tuning } from '../motion/tuning.ts';
import { showIntensity } from '../sim/economy.ts';
import type { Simulation } from '../sim/simulation.ts';
import { applyLamps, applyLightRig, globals, type Lamp, type LightRig } from './core/globals.ts';
import { releaseSharedShapes } from './geometry/kit.ts';
import { QUALITY } from './core/quality.ts';
import { bindEnvironment } from './core/probe.ts';
import type { Stage } from './core/stage.ts';
import { comboColor, comboTier, reachedTier } from './fx/combo.ts';
import { carryHorizon, KernelFlight } from './fx/relay.ts';
import { ARRIVAL_SHOTS } from './machines/framing.ts';
import { popcornUniforms } from './materials/popcorn.ts';
import { SceneRuntime, type RuntimeHooks } from './scene-runtime.ts';
import { MachineStudio } from './studio.ts';
import { alongStory, mixGrade, mixRig, moodScratch, storyMood } from './scenes/story.ts';
import { cinemaSpec } from './scenes/cinema.ts';
import { earthSpec } from './scenes/earth.ts';
import { fitEnding, gradeEnding } from './scenes/ending.ts';
import { kitchenSpec } from './scenes/kitchen.ts';
import { setPotSkin, stoveSpec } from './scenes/stove.ts';
import { townSpec } from './scenes/town.ts';
import { gag, type EggSpot } from './scenes/eggs.ts';
import type { FinaleBeat, Grade, SceneSpec, UnitKindName } from './scenes/types.ts';

export type BreakBeat = 'strain' | 'silence' | 'blast' | 'pop' | 'arrive';

export interface WorldHooks {
  onBurst(screenX: number, screenY: number, combo: number, gain: number, manual: boolean, golden: boolean): void;
  onLand(gain: number): void;
  onMachineCannon(pan: number): void;
  onMachineSound(name: string, pan: number): void;
  /** A run of clicks reached a round number; `tier` 1 to 4 grows at 12, 24, 48 and 96. */
  onCombo(count: number, tier: number): void;
  onBreakBeat(beat: BreakBeat, stage: number): void;
  canStartFinale(): boolean;
  onFinaleStart(): void;
  onFinaleBeat(beat: FinaleBeat): void;
  onFinaleDone(): void;
  /** Where the music is within its beat, 0 to 1, so the frenzy lights can pulse in time. */
  beatPhase(): number;
  /** A hidden thing was tapped; `first` the first time it was ever found. */
  onEgg(id: string, first: boolean, screenX: number, screenY: number): void;
  /** A working machine was poked. */
  onPoke(unit: number): void;
  /** What the pointer rests on changed: a machine, a hidden thing, or nothing. */
  onHover(target: HoverTarget): void;
  /**
   * A machine was bought: the interface may fly its ticket to `target` on screen, asked again
   * every frame. `land` runs as it arrives, at once if nothing flies. Returns the flight's seconds.
   */
  onFlyIn(unit: number, quantity: number, target: () => { x: number; y: number } | null, land: () => void): number;
  /** A big win: popcorn may stream from this point on screen into the counter. */
  onIncome(screenX: number, screenY: number, count: number): void;
}

export type HoverTarget = { kind: 'machine'; unit: number } | { kind: 'egg' } | null;

/** Scenes in play order; later milestones extend this list. */
export const SCENES: SceneSpec[] = [stoveSpec, kitchenSpec, cinemaSpec, townSpec, earthSpec];

const STRAIN_END = 0.85;
const ZOOM_START = 1.21;
const ZOOM_END = 3.1;
const ARRIVAL = ZOOM_END - 0.24;
const TRANSITION_END = 3.25;
/** The breakout camera overshoots its new framing by this share, over the last part of the climb. */
const SETTLE_OVERSHOOT = 0.03;
const SETTLE_FROM = 0.72;
/** Share of a frame's camera travel smeared into motion blur at the climb's fastest. */
const BREAKOUT_BLUR = 0.75;
/** The vessel starts to tremble and crack when the scene is this close to bursting. */
const PRESSURE_FROM = 0.955;
const PRESSURE_SHARE = 0.5;
const COMBO_STEP = 12;
/** Seconds the camera takes to glide home after photo mode. */
const PHOTO_RETURN = 0.8;
/** Horizontal camera offset per screen-width fraction occupied by the shop. */
const SHOP_SHIFT = 0.46;
/** How long the ring of light from a click takes to run out over the heap. */
const RIPPLE_SECONDS = 0.55;
const screenScratch = new THREE.Vector3();
const flashColor = new THREE.Color();
/** A found egg can be tapped again for its gag, but not faster than this. */
const EGG_COOLDOWN = 4;
/** Now and then an egg not yet found twinkles, somewhere between these many seconds apart. */
const WINK_EVERY: [number, number] = [22, 40];
/** The close look at a machine bought for the first time. */
const SPOTLIGHT_IN = 0.62;
const SPOTLIGHT_HOLD = 1.68;
const SPOTLIGHT_OUT = 0.64;
const SPOTLIGHT_DISTANCE = 2.45;
/** Directions tried for a close-up, as turns away from the scene's wide shot. */
const SPOTLIGHT_TURNS = [0, 0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.8];
const HOPPER_HIT_RADIUS_REM = 5.2;
/** How many camera positions are tried when fitting the machines into the picture. */
const FRAMING_STEPS = 12;
const FRAMING_MARGIN = 0.05;
/** Keeps the whole play area sharp; only the distant background goes soft. */
const FOCUS_DEPTH = 1.8;
const REFLECTION_REACH = 14;
/** Milliseconds per frame spent building the next scene in the background. */
const BUILD_BUDGET_MS = 4;
/** Use the strain beat to submit an unready destination before it first appears. */
const BREAK_BUILD_BUDGET_MS = 8;
/** A cold save can be a single click from the next room. Leave time for the
 * driver before the short silence, with an upper bound if it never signals. */
const MAX_COLD_WAIT = 2.4;
/** The miniature focus band, for scenes that do not set their own strength. */
const TILT_SHIFT = 0.4;
/** Short-lived lights for big moments: a cannon shot, a golden kernel, a breakout. */
const FLASH_LIGHTS = 2;
const FLASH_ATTACK = 0.035;
/** Event lights are this much dimmer with reduced motion, which also tones down flashes. */
const CALM_FLASH = 0.5;
const frenzyWarm = new THREE.Color('#ffd9a8');
const frenzyLampColor = new THREE.Color('#ffae4a');
const bounceLight = new THREE.Color();
const frenzyEdge = new THREE.Color('#ff9a3c');
/** How long the rays from a golden kernel last. */
const FLARE_SECONDS = 0.8;
/** The three story looks a room probe holds, by index. */
const LOOKS = [0, 1, 2] as const;

interface Flash {
  lamp: Lamp & { color: THREE.Color };
  peak: number;
  age: number;
  decay: number;
}

const ndc = new THREE.Vector2();
const v = new THREE.Vector3();
const v2 = new THREE.Vector3();
const right = new THREE.Vector3();
const up = new THREE.Vector3();

const smoothstep = (x: number, a: number, b: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

interface Pose {
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  focusDistance: number;
  focusRange: number;
  aoRadius: number;
  shadowCenter: THREE.Vector3;
  shadowRadius: number;
  rig: LightRig;
  grade: Grade;
  /** Strength of the miniature focus band. */
  tilt: number;
}

interface Transition {
  from: SceneRuntime;
  to: SceneRuntime | null;
  stage: number;
  t: number;
  startPose: Pose | null;
  flight: KernelFlight | null;
  silenced: boolean;
  arrived: boolean;
  waiting: number;
  skip: boolean;
}

const logLerp = (a: number, b: number, t: number): number => Math.exp(lerp(Math.log(a), Math.log(b), t));

/** Estimates newly-uploaded GPU buffer bytes for a leaf object, counting shared geometries once. */
function collectUploadLeaves(root: THREE.Object3D): Array<{ node: THREE.Object3D; bytes: number }> {
  root.updateMatrixWorld(true);
  const seen = new Set<THREE.BufferGeometry>();
  const leaves: Array<{ node: THREE.Object3D; bytes: number }> = [];
  root.traverse((node) => {
    const renderable = node as THREE.Mesh;
    if (!renderable.isMesh && !(node as THREE.Points).isPoints && !(node as THREE.Line).isLine) return;
    let bytes = 0;
    const geometry = renderable.geometry;
    if (geometry && !seen.has(geometry)) {
      seen.add(geometry);
      if (geometry.index) bytes += geometry.index.array.byteLength;
      for (const attr of Object.values(geometry.attributes)) {
        if ('array' in attr && attr.array) bytes += (attr.array as ArrayBufferView).byteLength;
      }
    }
    if (node instanceof THREE.InstancedMesh) {
      bytes += node.instanceMatrix.array.byteLength;
      if (node.instanceColor) bytes += node.instanceColor.array.byteLength;
    }
    leaves.push({ node, bytes });
  });
  return leaves;
}

export class World {
  readonly root = new THREE.Group();
  /** Retiring a scene or running out of visible pieces must never strand income. */
  get pendingGain(): number {
    return this.current?.director?.pendingGain ?? 0;
  }
  /** Fraction of the window taken by the shop, used to center the action. */
  uiInset = 0.2;
  drawerShift: Readonly<{ x: number; y: number }> = { x: 0, y: 0 };
  private readonly shopOffset = new THREE.Vector2();
  /** Playback speed for breakouts and the ending. */
  showSpeed = 1;
  /** Replaces sweeping camera moves with cuts hidden by a flash. */
  reduceMotion = false;
  recipe: Recipe = [];
  /** Behind the title screen the camera drifts and the pot pops on its own. */
  attract = false;
  /** How much of the title's drift is still in the camera, easing to 0 once play begins. */
  private attractWeight = 0;
  /** Off for captures, which must come out the same every time: they build scenes in one go. */
  backgroundBuilds = true;
  /** The scene being built in the background, if any. */
  private job: {
    index: number;
    runtime: SceneRuntime;
    steps: Generator<void, void, void>;
    phase: 'build' | 'compile' | 'upload' | 'probe';
    pending: Array<{ node: THREE.Object3D; bytes: number }>;
    /** The reflection capture, once everything is on the GPU. */
    probe: Generator<void, void, void> | null;
    longestStepMs: number;
    longestProbeStepMs: number;
    submittedSet: boolean;
  } | null = null;

  /** True while the next scene is still being built, compiled or uploaded in the background. */
  get preparing(): boolean {
    return this.job !== null;
  }

  private readonly stage: Stage;
  private readonly sim: Simulation;
  private readonly hooks: WorldHooks;
  private readonly impact: ImpactDirector;
  private readonly rng = new Rng(77);
  private readonly raycaster = new THREE.Raycaster();
  /** When each egg can play its gag again. */
  private readonly eggReady = new Map<string, number>();
  private winkTimer = 30;
  /** Where the pointer last moved over the canvas, waiting for the next frame to be looked at. */
  private hoverAt: { x: number; y: number } | null = null;
  private hovered: HoverTarget = null;
  private readonly runtimes: Array<SceneRuntime | undefined> = [];
  private readonly runtimeHooks: RuntimeHooks;
  private currentIndex = -1;
  private transition: Transition | null = null;
  private level = 0;
  private time = 0;
  private cameraLocked = false;
  private studio: MachineStudio | null = null;
  /** The first scene's reflection capture, taken a face per frame once it is on screen. */
  private bootProbe: { runtime: SceneRuntime; steps: Generator<void, void, void>; waitFrames: number; ready: boolean } | null = null;
  /** How far the captured reflections have faded in; 1 unless the first capture was put off. */
  private envFade = 1;
  /** Where photo mode left the camera, while it glides back to the usual shot. */
  private returnFrom: { position: THREE.Vector3; target: THREE.Vector3; t: number } | null = null;
  private intensity = 0;
  private shownInset = 0.2;
  /** How far the camera has opened to keep the machines in view, 0 close to 1 wide. */
  private frameOpen = 0;
  private wantedOpen = 0;
  private framedInset = Number.NaN;
  private framedAspect = 0;
  private readonly framingCamera = new THREE.PerspectiveCamera();
  private spotlight: {
    center: THREE.Vector3; approach?: THREE.Vector3; lead: number;
    size: number; yaw: number; elevation: number; dolly: number; distance: number; t: number;
  } | null = null;
  private readonly flashes: Flash[] = Array.from({ length: FLASH_LIGHTS }, () => ({
    lamp: { position: [0, 0, 0], color: new THREE.Color(), intensity: 0, radius: 1 },
    peak: 0,
    age: 9,
    decay: 0.3,
  }));
  private readonly frenzyLamp: Lamp & { color: THREE.Color } = { position: [0, 0, 0], color: new THREE.Color(), intensity: 0, radius: 1 };
  /** Lit after the scene's own lamps whenever they are on. */
  private readonly eventLamps: Lamp[] = [...this.flashes.map((flash) => flash.lamp), this.frenzyLamp];
  /** 0 to 1, easing in and out with a frenzy. */
  private frenzy = 0;
  private readonly mood = moodScratch();
  private readonly sharedCtx = { time: 0, level: 0, intensity: 0, attract: false };
  private readonly breakCtx = { time: 0, level: 1, intensity: 0, attract: false };

  constructor(stage: Stage, sim: Simulation, bus: EventBus<GameEvents>, impact: ImpactDirector, hooks: WorldHooks) {
    this.stage = stage;
    this.sim = sim;
    this.hooks = hooks;
    this.impact = impact;
    stage.scene.add(this.root);
    this.runtimeHooks = {
      onSquash: () => undefined,
      onBurst: (position, combo, gain, manual, golden) => {
        v.copy(position);
        this.current?.root.localToWorld(v);
        if (golden) {
          this.flashLight(v, '#ffcf3a', 2.4, (this.current?.spec.pile.k ?? 1) * 3.4, 0.4);
          // Rays of gold out of the burst, for a moment.
          this.flare.copy(v);
          this.flareT = 0;
        }
        v.project(this.stage.camera);
        const sx = (v.x * 0.5 + 0.5) * this.stage.viewWidth;
        const sy = (0.5 - v.y * 0.5) * this.stage.viewHeight;
        this.hooks.onBurst(sx, sy, combo, gain, manual, golden);
        if (golden && manual) this.hooks.onIncome(sx, sy, 10);
      },
      onLand: (gain) => this.hooks.onLand(gain),
      onMachineCannon: this.hooks.onMachineCannon,
      onMachineSound: this.hooks.onMachineSound,
      onMachineThump: () => this.impact.hit('medium'),
    };

    bus.on('auto_popped', () => this.current?.autoPop());
    bus.on('producer_purchased', ({ producer, owned, quantity, milestone, spent }) => {
      const runtime = this.current;
      this.scoopPayment(spent);
      if (!runtime) {
        this.updateFraming();
        return;
      }
      const placed = runtime.hasMachine(producer);
      const point = runtime.arrivalPoint(producer, owned - quantity, new THREE.Vector3());
      const land = (): void => {
        if (this.current !== runtime) return;
        runtime.arrivalSparkle(point);
        if (!placed) runtime.dropParcel();
      };
      // The bought ticket flies from the shop to where the machine will stand; the machine waits for it.
      const lead = this.attract || this.transition ? (land(), 0) : this.hooks.onFlyIn(producer, quantity, () => this.screenOf(runtime.root.localToWorld(screenScratch.copy(point))), land);
      runtime.syncUnits(this.sim.state.owned, true, lead);
      this.updateFraming();
      if (placed && owned === quantity && producer > 0) this.startSpotlight(producer, lead);
      if (milestone) {
        runtime.celebrate(producer);
        this.impact.hit('medium');
      }
    });
    bus.on('upgrade_purchased', ({ spent }) => {
      this.scoopPayment(spent);
      this.current?.syncUpgrades(this.sim.state.upgrades, true);
    });
    bus.on('flavor_unlocked', ({ flavor, spent }) => {
      this.scoopPayment(spent);
      this.recipe = [];
      if (this.reduceMotion) this.current?.flavor?.sync(this.sim.state.flavors);
      else this.current?.flavor?.play(flavor);
      this.impact.hit('medium');
    });
    bus.on('cannon_fired', ({ result }) => {
      this.current?.fireCannon(result);
      this.impact.hit(result === 'overpressure' ? 'medium' : 'large');
      if (result === 'overpressure') return;
      this.shockAtCannon();
      const cannon = this.current?.heroCannon;
      const k = this.current?.spec.pile.k ?? 1;
      if (cannon) this.flashLight(cannon.muzzle(v2), result === 'perfect' ? '#ffd27a' : '#ffa552', result === 'perfect' ? 4 : 3, k * 9, 0.22);
      const at = cannon && result === 'perfect' ? this.screenOf(cannon.muzzle(v2)) : null;
      if (at) this.hooks.onIncome(at.x, at.y, 12);
    });
    bus.on('stage_broken', ({ stage: broken }) => this.beginBreak(broken));
    bus.on('hopper_spawned', () => this.current?.director?.showHopper());
    bus.on('hopper_caught', () => {
      this.current?.director?.hideHopper(true);
      this.impact.hit('medium');
    });
    bus.on('hopper_escaped', () => this.current?.director?.hideHopper(false));
  }

  get current(): SceneRuntime | null {
    return this.runtimes[this.currentIndex] ?? null;
  }

  get inTransition(): boolean {
    return this.transition !== null;
  }

  private sceneIndexForStage(stage: number): number {
    return Math.min(stage, SCENES.length - 1);
  }

  private forget(index: number): void {
    const old = this.runtimes[index];
    if (!old) return;
    // A save jump can reuse the nested room independently of its old parent.
    const inner = this.runtimes[index - 1]?.root;
    if (inner?.parent === old.root) inner.removeFromParent();
    if (this.bootProbe?.runtime === old) this.bootProbe = null;
    old.discard();
    this.runtimes[index] = undefined;
  }

  private runtime(index: number, live: boolean): SceneRuntime {
    if (live && this.runtimes[index]?.isLive === false) this.forget(index);
    let runtime = this.runtimes[index];
    if (runtime) return runtime;
    // Needed before the background build got there: finish it now. Normally it is long done.
    if (this.job?.index === index) {
      this.finishJob();
      return this.runtimes[index]!;
    }
    runtime = new SceneRuntime(this.stage, SCENES[index]!, this.rng, this.runtimeHooks, live);
    const steps = runtime.construct();
    while (steps.next().done !== true);
    releaseSharedShapes();
    // Only a scene that is played in needs its room for reflections; a nested one is too small.
    if (live) this.ensureProbe(runtime);
    this.runtimes[index] = runtime;
    return runtime;
  }

  /**
   * Starts building the following scene. In play it is built a few milliseconds per frame while
   * the current scene runs, its shaders compile off the main thread, and its buffers go to the GPU
   * one piece per frame, so the next breakout finds it ready and nothing ever stalls.
   */
  private prepareNext(): void {
    const next = this.currentIndex + 1;
    if (next >= SCENES.length || this.runtimes[next] || this.job?.index === next) return;
    const runtime = new SceneRuntime(this.stage, SCENES[next]!, this.rng, this.runtimeHooks, true);
    this.job = { index: next, runtime, steps: runtime.construct(), phase: 'build', pending: [], probe: null, longestStepMs: 0, longestProbeStepMs: 0, submittedSet: false };
    if (!this.backgroundBuilds) this.finishJob();
  }

  /** A room prepared on Low may first need its capture when it becomes visible. */
  private ensureProbe(runtime: SceneRuntime): void {
    if (!this.stage.quality.probes || runtime.probe.started || this.bootProbe?.runtime === runtime) return;
    if (this.backgroundBuilds) {
      // Wait a few frames so the GPU drains boot preload & first draw before polling programsReady().
      this.bootProbe = { runtime, steps: runtime.captureProbe(false), waitFrames: 6, ready: false };
      this.envFade = 0;
    } else {
      const probe = runtime.captureProbe(true);
      while (probe.next().done !== true);
    }
  }

  /**
   * One step of the first scene's reflection capture. It runs before the scene's own update and
   * lighting, which put back the scene's own look before anything is drawn.
   */
  private stepBootProbe(): void {
    const probe = this.bootProbe!;
    if (probe.runtime !== this.current) {
      this.bootProbe = null;
      return;
    }
    if (probe.waitFrames > 0) {
      probe.waitFrames -= 1;
      return;
    }
    if (!probe.ready) {
      if (!this.stage.programsReady()) return;
      // Split the completion poll from the first cube-face draw so they never share a frame.
      probe.ready = true;
      return;
    }
    if (probe.steps.next().done === true) this.bootProbe = null;
    probe.runtime.resnapStory();
  }

  /** Works on the background build for about `budgetMs` milliseconds. */
  private advanceJob(budgetMs: number, uploadLimit = 1): void {
    const job = this.job;
    if (!job) return;
    const start = performance.now();
    while (performance.now() - start < budgetMs) {
      if (job.phase === 'build') {
        const before = performance.now();
        const done = job.steps.next().done === true;
        job.longestStepMs = Math.max(job.longestStepMs, performance.now() - before);
        if (this.stage.waitingForBake) return;
        if (!done && job.runtime.parts && !job.submittedSet) {
          // The stage set contains the room-specific shaders. Ask for them as
          // soon as its mesh is ready, while the heap and rigs are still being built.
          job.submittedSet = true;
          this.stage.requestCompile(job.runtime.root);
          return;
        }
        if (done) {
          releaseSharedShapes();
          this.stage.requestCompile(job.runtime.root);
          job.phase = 'compile';
          return;
        }
      } else if (job.phase === 'compile') {
        // The driver compiles in parallel; drawing before it is done would block.
        if (!this.stage.programsReady()) return;
        job.pending = collectUploadLeaves(job.runtime.root);
        job.phase = 'upload';
      } else if (job.phase === 'upload') {
        // Upload individual leaf renderables under both time and byte budgets so a 25-60 MiB
        // static set never dumps all vertex/index buffers into a single frame.
        const maxBytes = uploadLimit > 1 ? 6 * 1024 * 1024 : 3 * 1024 * 1024;
        let uploadedBytes = 0;
        let uploadedCount = 0;
        while (job.pending.length > 0) {
          const next = job.pending[0]!;
          if (uploadedCount > 0 && (uploadedBytes + next.bytes > maxBytes || performance.now() - start >= budgetMs)) {
            break;
          }
          job.pending.shift();
          this.stage.preload(next.node);
          uploadedBytes += next.bytes;
          uploadedCount += 1;
        }
        if (job.pending.length === 0) {
          job.runtime.root.userData.__preloaded = true;
          job.probe = job.runtime.captureProbe(false);
          job.phase = 'probe';
        }
        return;
      } else {
        // One face of the reflection capture per frame: each is a full draw of the set.
        if (this.bootProbe) return; // The cube camera and its scratch target are shared.
        const before = performance.now();
        const done = job.probe!.next().done === true;
        job.longestProbeStepMs = Math.max(job.longestProbeStepMs, performance.now() - before);
        if (done) this.completeJob();
        return;
      }
    }
  }

  private finishJob(): void {
    const job = this.job;
    if (!job) return;
    if (job.phase === 'build') {
      while (job.steps.next().done !== true);
      releaseSharedShapes();
    }
    if (job.phase === 'upload') {
      for (const piece of job.pending) this.stage.preload(piece.node);
      job.runtime.root.userData.__preloaded = true;
    } else if (job.phase !== 'probe') {
      this.stage.preload(job.runtime.root);
    }
    if (this.backgroundBuilds) {
      // A timeout can also leave us in build, compile or upload. In every
      // case spread the 18 reflection views over the new room's first frames.
      this.bootProbe = {
        runtime: job.runtime,
        steps: job.probe ?? job.runtime.captureProbe(false),
        waitFrames: job.phase === 'probe' ? 0 : 4,
        ready: job.phase === 'probe',
      };
      this.envFade = 0;
    } else {
      const probe = job.probe ?? job.runtime.captureProbe(true);
      while (probe.next().done !== true);
    }
    this.completeJob();
  }

  private completeJob(): void {
    const job = this.job!;
    this.runtimes[job.index] = job.runtime;
    if (__QA__) {
      job.runtime.root.userData.longestBuildStepMs = job.longestStepMs;
      job.runtime.root.userData.longestProbeStepMs = job.longestProbeStepMs;
    }
    this.job = null;
  }

  /** Puts `inner` where it belongs inside `outer`, as a small prop. */
  private nest(inner: SceneRuntime, outer: SceneRuntime): void {
    const nest = inner.spec.nest!;
    outer.root.add(inner.root);
    inner.root.position.copy(nest.position);
    inner.root.scale.setScalar(nest.scale);
    inner.root.quaternion.copy(this.nestTurn(inner.spec));
  }

  private nestTurn(spec: SceneSpec): THREE.Quaternion {
    const tilt = spec.nest?.tilt;
    return tilt ? new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tilt.clone().normalize()) : new THREE.Quaternion();
  }

  /** Jumps straight to the scene matching the save, without any animation. */
  private showScene(index: number): void {
    if (this.job && this.job.index !== index && this.job.index !== index + 1) {
      this.job.steps.return();
      this.job.runtime.discard();
      this.job = null;
      releaseSharedShapes();
    }
    const wasInitialized = this.currentIndex >= 0;
    const runtime = this.runtime(index, true);
    this.ensureProbe(runtime);
    this.root.add(runtime.root);
    runtime.root.position.set(0, 0, 0);
    runtime.root.scale.setScalar(1);
    runtime.root.visible = true;
    runtime.snapStory = true;
    this.currentIndex = index;
    if (index > 0) {
      const previous = this.runtime(index - 1, false);
      if (previous.isLive) previous.retire(this.stage);
      else this.stage.shadow.removeTree(previous.root);
      this.nest(previous, runtime);
    }
    // Only this scene and the one nested inside it stay in the world.
    this.runtimes.forEach((other, i) => {
      if (!other || i === index || i === index - 1) return;
      if (i === index + 1 && other.isLive) other.root.removeFromParent();
      else this.forget(i);
    });
    runtime.syncUnits(this.sim.state.owned, false);
    runtime.syncUpgrades(this.sim.state.upgrades);
    runtime.flavor?.sync(this.sim.state.flavors, this.recipe);
    this.updateFraming();
    this.frameOpen = this.wantedOpen;
    this.applyRest(1);
    if (wasInitialized && !runtime.root.userData.__preloaded) {
      this.stage.preload(runtime.root);
    }
    this.prepareNext();
  }

  /** Finds the closest camera position that still shows every machine the player owns. */
  private updateFraming(): void {
    const runtime = this.current;
    this.framedInset = this.uiInset;
    this.framedAspect = this.stage.viewWidth / this.stage.viewHeight;
    this.wantedOpen = 0;
    if (!runtime) return;
    const points = runtime.machinePoints();
    if (points.length === 0) return;
    // The pan's long handle points inwards. The symmetric bounds can be
    // unreachable on the left even when the actual rim fits comfortably.
    const burner = runtime.spec.id === 0 && runtime.spec.slots.pan?.[0];
    if (burner && this.sim.state.owned[0]) {
      points.push(new THREE.Vector3(burner.x - 0.84, burner.y + 0.62, burner.z));
    }
    const camera = this.framingCamera;
    camera.copy(this.stage.camera);
    // Test the final projection, never yesterday's photo zoom, the title
    // camera's sideways offset or the old aspect just after a rotation.
    camera.setViewOffset(this.stage.viewWidth, this.stage.viewHeight, this.stage.viewWidth * this.uiInset * SHOP_SHIFT, 0, this.stage.viewWidth, this.stage.viewHeight);
    const left = -1 + FRAMING_MARGIN;
    const right = 1 - 2 * Math.max(0, this.uiInset) - FRAMING_MARGIN;
    const limitY = 1 - FRAMING_MARGIN * 2;
    const aim = (open: number): void => {
      const pose = this.restPose(runtime.spec, 0, open);
      camera.fov = pose.fov;
      camera.updateProjectionMatrix();
      camera.position.copy(pose.position);
      camera.lookAt(pose.target);
      camera.updateMatrixWorld();
    };
    const inFrame = (point: THREE.Vector3): boolean => {
      v.copy(point).project(camera);
      return v.x >= left && v.x <= right && Math.abs(v.y) <= limitY;
    };
    // Machines that do not fit even in the widest shot must not hold the camera open.
    aim(1);
    const reachable = points.filter(inFrame);
    for (let step = 0; step <= FRAMING_STEPS; step += 1) {
      const open = step / FRAMING_STEPS;
      aim(open);
      this.wantedOpen = open;
      if (reachable.every(inFrame)) return;
    }
  }

  /** Places the framing at once, without the usual glide. */
  snapInset(inset: number): void {
    this.uiInset = inset;
    this.shownInset = inset;
  }

  qualityChanged(): void {
    const fraction = this.stage.quality.pileInstances / QUALITY.ultra.pileInstances;
    for (const runtime of this.runtimes) runtime?.setDetail(fraction);
    this.job?.runtime.pile?.setDetail(fraction);
    this.stage.requestEffects();
    if (this.stage.quality.probes) {
      this.stage.requestProbe();
      if (this.current) this.ensureProbe(this.current);
    }
  }

  /** Yield to the loading screen while constructing a large saved world. Start
   * linking the set while the machines and its nested miniature are being made. */
  private async buildInitial(index: number, live: boolean): Promise<void> {
    const runtime = new SceneRuntime(this.stage, SCENES[index]!, this.rng, this.runtimeHooks, live);
    const steps = runtime.construct();
    let submitted = false;
    let start = performance.now();
    while (!steps.next().done) {
      if (live && runtime.parts && !submitted) {
        this.stage.requestCompile(runtime.root);
        submitted = true;
      }
      if (this.stage.waitingForBake || performance.now() - start > 12) {
        await new Promise<void>((resolve) => setTimeout(resolve, this.stage.waitingForBake ? 12 : 0));
        start = performance.now();
      }
    }
    releaseSharedShapes();
    this.runtimes[index] = runtime;
  }

  /** Matches presentation to a freshly loaded save without replaying any animation. */
  async syncToSave(): Promise<void> {
    setPotSkin(this.sim.state.legacy.potSkin);
    this.transition = null;
    const index = this.sceneIndexForStage(this.sim.state.stage);
    if (this.backgroundBuilds && !this.current) {
      await this.buildInitial(index, true);
      if (index > 0) await this.buildInitial(index - 1, false);
    }
    this.showScene(index);
    this.level = this.targetLevel();
    this.current!.pile.setLevel(this.level);
    this.current!.pile.update(0);
    if (this.sim.hopperActive) this.current!.director?.showHopper();
    if (this.sim.state.ended && !this.finalePending) {
      this.finaleTime = -2;
      this.current!.parts.finale?.showFinal();
      this.hooks.onFinaleDone();
    }
  }

  private targetLevel(): number {
    const shown = Math.max(0, this.sim.state.totalEarned - this.pendingGain);
    const stage = this.currentIndex;
    const from = stage > 0 ? STAGES[stage - 1]!.threshold : 0;
    const to = STAGES[stage]!.threshold;
    return clamp01((Math.log1p(shown) - Math.log1p(from)) / (Math.log1p(to) - Math.log1p(from)));
  }

  // Input ------------------------------------------------------------------------

  /** A ray from the camera through a point on the canvas. */
  private rayAt(clientX: number, clientY: number): THREE.Ray {
    ndc.set((clientX / this.stage.viewWidth) * 2 - 1, 1 - (clientY / this.stage.viewHeight) * 2);
    this.raycaster.setFromCamera(ndc, this.stage.camera);
    return this.raycaster.ray;
  }

  /** What a press would act on, besides popping: a hidden thing first, then a machine. */
  private targetAt(clientX: number, clientY: number): { egg: EggSpot } | { unit: number; copy: number } | null {
    const runtime = this.current;
    if (!runtime || this.transition || this.finaleTime !== -1 || this.attract) return null;
    const ray = this.rayAt(clientX, clientY);
    const egg = runtime.pickEgg(ray);
    if (egg) return { egg };
    const machine = runtime.pickMachine(ray);
    return machine ? { unit: machine.unit, copy: machine.copy } : null;
  }

  /** The pointer moved over the canvas; it is looked at once per frame. */
  hover(clientX: number, clientY: number): void {
    this.hoverAt = { x: clientX, y: clientY };
  }

  /** The pointer left the canvas. */
  unhover(): void {
    this.hoverAt = null;
    this.setHovered(null, -1);
  }

  private setHovered(target: HoverTarget, copy: number): void {
    this.current?.hoverMachine(target?.kind === 'machine' ? target.unit : -1, copy);
    const same = target?.kind === this.hovered?.kind && (target?.kind !== 'machine' || (this.hovered?.kind === 'machine' && target.unit === this.hovered.unit));
    this.hovered = target;
    if (!same) this.hooks.onHover(target);
  }

  private updateHover(): void {
    if (!this.hoverAt) return;
    const target = this.targetAt(this.hoverAt.x, this.hoverAt.y);
    if (!target) this.setHovered(null, -1);
    else if ('egg' in target) this.setHovered({ kind: 'egg' }, -1);
    else this.setHovered({ kind: 'machine', unit: target.unit }, target.copy);
  }

  /** A press on something in the scene: an egg plays its gag, a machine gets poked. */
  private pressTarget(clientX: number, clientY: number): void {
    const runtime = this.current;
    const target = this.targetAt(clientX, clientY);
    if (!runtime || !target) return;
    if ('egg' in target) {
      const { egg } = target;
      if ((this.eggReady.get(egg.id) ?? 0) > this.time) return;
      this.eggReady.set(egg.id, this.time + EGG_COOLDOWN);
      const ctx = runtime.context(this.time, this.level, this.intensity);
      if (ctx) egg.play(ctx);
      const first = this.sim.findEgg(egg.id);
      this.hooks.onEgg(egg.id, first, clientX, clientY);
      return;
    }
    if (this.sim.poke(target.unit)) {
      runtime.pokeMachine(target.unit, target.copy);
      this.hooks.onPoke(target.unit);
    }
  }

  /** Now and then one egg not yet found in this scene catches the light. */
  private updateWink(dt: number): void {
    const runtime = this.current;
    if (!runtime || this.transition || this.attract || this.finaleTime !== -1) return;
    this.winkTimer -= dt;
    if (this.winkTimer > 0) return;
    this.winkTimer = WINK_EVERY[0] + Math.random() * (WINK_EVERY[1] - WINK_EVERY[0]);
    const found = this.sim.state.legacy.found;
    const hidden = runtime.eggs.filter((spot) => !found.includes(spot.id) && runtime.canFind(spot));
    const spot = hidden[Math.floor(Math.random() * hidden.length)];
    const ctx = spot ? runtime.context(this.time, this.level, this.intensity) : null;
    if (spot && ctx) gag.wink(ctx, spot.position, runtime.spec.pile.k);
  }

  /**
   * Called directly from the input handler, so the response is in the very next frame. `press`
   * is a real press; holding the button repeats the pop without poking anything again.
   */
  click(clientX: number, clientY: number, press = true): void {
    const runtime = this.current;
    const director = runtime?.director;
    if (!runtime || !director) return;
    if (director.hopperVisible && this.sim.hopperActive) {
      v.copy(director.hopperPosition);
      runtime.root.localToWorld(v);
      v.project(this.stage.camera);
      const dx = (v.x * 0.5 + 0.5) * this.stage.viewWidth - clientX;
      const dy = (0.5 - v.y * 0.5) * this.stage.viewHeight - clientY;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      if (Math.hypot(dx, dy) < HOPPER_HIT_RADIUS_REM * rem) {
        this.sim.catchHopper();
        return;
      }
    }
    if (press) this.pressTarget(clientX, clientY);
    const { count, gainEach, golden } = this.sim.click();
    this.rayAt(clientX, clientY);
    if (golden) {
      // The other kernels pay what a plain click would; the golden one carries the rest.
      const plainEach = gainEach / this.sim.derived.goldenMultiplier;
      director.click(this.raycaster.ray, count, plainEach, count * gainEach - plainEach * (count - 1));
    } else {
      director.click(this.raycaster.ray, count, gainEach);
    }
    // The ring starts where the pointer meets the heap, or at the kernel when it misses.
    if (!runtime.heapHit(this.raycaster.ray, this.rippleAt)) this.rippleAt.copy(director.lastClickAt);
    this.rippleT = 0;
    // A click during a machine's close-up means the player wants the game back.
    if (this.spotlight && this.spotlight.t < SPOTLIGHT_IN + SPOTLIGHT_HOLD) {
      // Reverse the dolly from its current position, even halfway through the approach.
      const remaining = 1 - clamp01(this.spotlight.t / SPOTLIGHT_IN);
      this.spotlight.t = SPOTLIGHT_IN + SPOTLIGHT_HOLD + remaining * SPOTLIGHT_OUT;
    }
    const combo = director.comboCount;
    if (combo > 0 && combo % COMBO_STEP === 0) {
      const power = Math.min(3, combo / (COMBO_STEP * 2));
      const tier = comboTier(combo);
      const hue = this.time * 0.35;
      runtime.comboBurst(power, tier, hue);
      this.hooks.onCombo(combo, tier);
      const { pile } = runtime;
      const k = pile.shape.k;
      v.set(pile.shape.centerX, pile.heightAt(pile.shape.centerX, pile.shape.centerZ) + k, pile.shape.centerZ);
      runtime.root.localToWorld(v);
      this.flashLight(v, comboColor(tier, hue, flashColor).multiplyScalar(0.5), 1.1 + power * 0.5 + tier * 0.2, k * 4.5, 0.28);
      // Stepping up a tier pays out in a stream of popcorn into the counter.
      const at = reachedTier(combo) ? this.screenOf(v) : null;
      if (at) this.hooks.onIncome(at.x, at.y, 4 + tier * 2);
    }
  }

  private startSpotlight(producer: number, lead: number): void {
    if (this.reduceMotion || this.attract || this.transition || this.finaleTime !== -1) return;
    const copy = this.current?.machineFocus(producer);
    if (!copy) return;
    const { center, size, kind, rotation } = copy;
    const shot = ARRIVAL_SHOTS[kind];
    const firstRoom = shot && shot.room === this.currentIndex;
    const direction = firstRoom ? shot : this.spotlightDirection(center, size, rotation);
    center.y += size * (firstRoom ? shot.lift : 0.07);
    this.spotlight = {
      center, size, yaw: direction.yaw, elevation: direction.elevation, t: 0, lead,
      dolly: firstRoom ? shot.dolly ?? 1 : 1, distance: firstRoom ? shot.distance : SPOTLIGHT_DISTANCE,
      ...(shot?.track ? { approach: copy.approach } : {}),
    };
  }

  /**
   * The scene's wide shot is composed so every machine can be seen, so the close-up starts from
   * that direction, then turns just far enough for the big pot and its heap not to block it.
   */
  private spotlightDirection(center: THREE.Vector3, size: number, rotation: number): { yaw: number; elevation: number } {
    const runtime = this.current!;
    const wide = runtime.spec.camera.position;
    const dx = wide.x - center.x;
    const dz = wide.z - center.z;
    const base = Math.atan2(dx, dz);
    const elevation = THREE.MathUtils.clamp(Math.atan2(wide.y - center.y, Math.hypot(dx, dz)), 0.14, 0.5);
    const distance = size * SPOTLIGHT_DISTANCE * Math.cos(elevation);
    const blocked = Math.max(runtime.spec.vesselRadius ?? (runtime.spec.homeRadius / 0.72) * 1.3, runtime.pile.shape.landingRadius(this.level));
    const front = rotation + 0.55;
    const toFront = Math.sin(front - base) >= 0 ? 1 : -1;
    let best = base;
    let bestClearance = -1;
    for (const turn of SPOTLIGHT_TURNS) {
      for (const side of turn === 0 ? [1] : [toFront, -toFront]) {
        const yaw = base + turn * side;
        const ex = center.x + Math.sin(yaw) * distance;
        const ez = center.z + Math.cos(yaw) * distance;
        // Closest the line of sight comes to the middle of the scene, seen from above.
        const lx = ex - center.x;
        const lz = ez - center.z;
        const along = clamp01(-(center.x * lx + center.z * lz) / (lx * lx + lz * lz));
        const clearance = Math.hypot(center.x + lx * along, center.z + lz * along);
        if (clearance > blocked) return { yaw, elevation };
        if (clearance > bestClearance) {
          bestClearance = clearance;
          best = yaw;
        }
      }
    }
    // Standing right beside the big object: the view from the far side is the clearest there is.
    return { yaw: best, elevation };
  }

  private spotlightPose(rest: Pose): Pose {
    const s = this.spotlight!;
    const u = easeInOutCubic(clamp01(s.t / SPOTLIGHT_IN)) * (1 - easeInOutCubic(clamp01((s.t - SPOTLIGHT_IN - SPOTLIGHT_HOLD) / SPOTLIGHT_OUT)));
    const aim = s.center.clone();
    const start = Math.max(0, s.t - s.lead);
    if (s.approach) {
      // Let the ticket land first, then pick up approaching vehicles smoothly.
      // The train comes in along the tracks. The satellite descends vertically.
      const follow = smoothstep(start, 0.03, 0.43);
      aim.addScaledVector(s.approach, follow * Math.min(1, s.size * 1.12 / Math.max(1e-5, s.approach.length())));
    }
    const travel = s.approach ? 1 + 0.52 * (1 - smoothstep(start, 0.21, 0.89)) : 1;
    const distance = s.size * s.distance * s.dolly * travel;
    const a = s.yaw + (s.t - 1.28) * 0.074;
    const flat = distance * Math.cos(s.elevation);
    const position = aim.clone();
    position.x += Math.sin(a) * flat;
    position.y += distance * Math.sin(s.elevation);
    position.z += Math.cos(a) * flat;
    position.lerp(rest.position, 1 - u);
    // Crane up during the move. On Earth the first volcano is on the far
    // slope, so the chord between the two shots runs through the planet.
    position.y += Math.sin(u * Math.PI) * (this.currentIndex === 4 ? 24 : s.size * 0.73);
    const room = this.stage.viewWidth / this.stage.viewHeight * (1 - Math.max(0, this.uiInset) * 0.92);
    // On a short landscape screen the marquee and thumb controls remain
    // full-size. Leave room for a waving hand, an open lid or the tallest pipe.
    const clearance = 1 + 0.28 * clamp01((570 - this.stage.viewHeight) / 250);
    const lens = Math.max(clearance, 1.14 / Math.max(0.32, room)) / s.dolly;
    const fov = 2 * Math.atan(Math.tan(27 * Math.PI / 360) * lens) * 180 / Math.PI;
    aim.lerp(rest.target, 1 - u);
    return {
      ...rest,
      position, target: aim,
      fov: lerp(rest.fov, fov, u),
      focusDistance: lerp(rest.focusDistance, position.distanceTo(aim), u),
      focusRange: lerp(rest.focusRange, s.size * 0.93, u),
      tilt: rest.tilt * (1 - u),
    };
  }

  setCannonCharge(charge: number, charging: boolean): void {
    this.current?.heroCannon?.setCharge(charge, charging);
  }

  private scoopPayment(spent: number): void {
    const runtime = this.current;
    if (!runtime?.shovel) return;
    const pile = runtime.pile;
    const k = pile.shape.k;
    const budget = Math.max(this.sim.state.popcorn + spent, 1);
    const strength = 0.45 + 0.55 * clamp01(spent / budget);
    const a = this.rng.range(0.4, 1.3);
    const radius = Math.max(0.3 * k, pile.shape.landingRadius(this.level) * 0.72);
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;
    runtime.shovel.scoop(x, pile.heightAt(x, z), z, strength, (digX, digZ, power) => {
      pile.impact(digX, digZ, 2.6 * power, 0.75 * k);
      runtime.parts.kick?.(0.6);
    });
  }

  private shockAtCannon(): void {
    const cannon = this.current?.heroCannon;
    if (!cannon) return;
    cannon.muzzle(v).project(this.stage.camera);
    this.shock.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
    this.shockT = 0;
  }

  private readonly shock = new THREE.Vector2();
  private shockT = -1;

  // Breakthrough --------------------------------------------------------------------

  private beginBreak(broken: number): void {
    const nextIndex = broken + 1;
    if (nextIndex >= SCENES.length) {
      // One offline payout can cross both the town and Earth thresholds.
      // Keep the cue until the Earth set is on stage and the player is ready.
      this.finalePending = true;
      return;
    }
    if (!this.current) return;
    if (this.transition) this.finishTransition();
    if (this.currentIndex !== broken) return;
    const from = this.current;
    this.prepareNext();
    this.transition = {
      from,
      to: null,
      stage: broken,
      t: 0,
      startPose: null,
      flight: null,
      silenced: false,
      arrived: false,
      waiting: 0,
      skip: false,
    };
    this.hooks.onBreakBeat('strain', broken);
  }

  /** Long shows can always be skipped. */
  skipTransition(): void {
    const tr = this.transition;
    if (tr && this.coldDestination(tr)) tr.skip = true;
    else if (tr) this.finishTransition();
    else if (this.finaleTime >= 0) this.endFinale();
  }

  get inFinale(): boolean {
    return this.finaleTime >= 0;
  }

  /** Return from the last close-up to a playable Earth, or run the film again.
   * Only the presentation rewinds. No rewards or simulation events are repeated. */
  leaveCredits(replay: boolean): void {
    const plan = this.current?.parts.finale;
    if (!this.sim.state.ended || !plan || this.inFinale) return;
    if (this.finaleTime === -2) {
      plan.reset();
      this.finaleTime = -1;
      this.returnFrom = replay || this.reduceMotion ? null : {
        position: this.stage.camera.position.clone(), target: this.cameraTarget.clone(), t: 0,
      };
    }
    this.finalePending = replay;
  }

  private endFinale(): void {
    this.finaleTime = -2;
    const parts = this.current?.parts;
    parts?.finale?.showFinal();
    const root = this.current?.root;
    root?.position.set(0, 0, 0);
    this.hooks.onFinaleDone();
  }

  private updateFinale(dt: number): void {
    const plan = this.current?.parts.finale;
    if (!plan) return;
    const before = this.finaleTime;
    const step = dt * this.showSpeed;
    this.finaleTime += step;
    for (const [at, beat] of plan.beats) {
      if (before < at && this.finaleTime >= at) {
        this.hooks.onFinaleBeat(beat);
        if (beat === 'moon-pop') this.impact.hit('epic');
        if (beat === 'grab') this.impact.hit('large');
      }
    }
    const ctx = this.current!.context(this.time, 1, this.intensity);
    if (ctx) plan.update(this.finaleTime, step, ctx);
    if (this.finaleTime >= plan.duration) this.endFinale();
  }

  private startBlast(tr: Transition): void {
    const to = this.runtime(tr.stage + 1, true);
    this.ensureProbe(to);
    tr.to = to;
    const from = tr.from;
    const ctx = from.context(this.time, 1, this.intensity);
    if (ctx) from.parts.blast?.(ctx);
    this.impact.hit('epic');
    from.burstVessel();
    from.blastEffects();
    this.punch = 1;
    this.hooks.onBreakBeat('blast', tr.stage);

    // From here on the old scene lives inside the new one, so the camera can simply pull away.
    tr.startPose = this.poseInNextScene(from.spec);
    this.root.add(to.root);
    to.root.visible = true;
    to.root.position.set(0, 0, 0);
    to.root.scale.setScalar(1);
    this.nest(from, to);
    if (!this.reduceMotion && !tr.skip) tr.flight = new KernelFlight(from);
    // The burst lights up the room the old scene has just become a corner of.
    from.root.updateWorldMatrix(true, false);
    // Size this flash in the departing vessel's space. A lamp spanning the next
    // world bleached the entire kitchen for a quarter of the shot.
    this.flashLight(from.root.localToWorld(v.set(0, from.spec.steamY, 0)), '#ffd08a', 3.5, from.spec.pile.k * from.spec.nest!.scale * 9, 0.63);
    from.beginShrinking(this.stage);
    // Whatever was nested inside the old scene is now too small to matter.
    this.runtimes[SCENES.indexOf(from.spec) - 1]?.root.removeFromParent();
    this.currentIndex = SCENES.indexOf(to.spec);
    to.syncUnits(this.sim.state.owned, false);
    this.updateFraming();
    this.frameOpen = this.wantedOpen;
    to.syncUpgrades(this.sim.state.upgrades);
    to.flavor?.sync(this.sim.state.flavors, this.recipe);
    to.setFlockHidden(true);
    to.parts.enter?.(0);
    this.level = 0;
    this.prepareNext();
  }

  /** The camera and light of a scene, re-expressed in the coordinates of the scene that swallows it. */
  private poseInNextScene(spec: SceneSpec): Pose {
    const nest = spec.nest!;
    const m = nest.scale;
    const turn = this.nestTurn(spec);
    const toParent = (p: THREE.Vector3): THREE.Vector3 => p.clone().multiplyScalar(m).applyQuaternion(turn).add(nest.position);
    const camera = this.stage.camera;
    // The scene leaves in its late look, which is where its story ended.
    const late = storyMood(spec.light, spec.grade, spec.story, 1, moodScratch());
    const rig = late.rig;
    const c = toParent(new THREE.Vector3(...(rig.pool.slice(0, 3) as [number, number, number])));
    return {
      position: toParent(camera.position),
      target: toParent(this.cameraTarget),
      fov: camera.fov,
      focusDistance: this.stage.post.params.focusDistance * m,
      focusRange: this.stage.post.params.focusRange * m,
      aoRadius: spec.aoRadius * m,
      shadowCenter: toParent(spec.shadow.center),
      shadowRadius: spec.shadow.radius * m,
      rig: { ...rig, pool: [c.x, c.y, c.z, rig.pool[3] * m], fogRange: [rig.fogRange[0] * m, rig.fogRange[1] * m] },
      grade: late.grade,
      tilt: this.stage.post.params.tilt.x,
    };
  }

  private finishTransition(): void {
    const tr = this.transition;
    if (!tr) return;
    if (!tr.to) this.startBlast(tr);
    tr.from.retire(this.stage);
    // The scene nested inside the old one has become far too small to see.
    this.forget(tr.stage - 1);
    tr.to!.parts.enter?.(1);
    tr.to!.setFlockHidden(false);
    this.transition = null;
    if (!tr.arrived) this.arrive(tr);
    this.stage.post.params.shock.w = 0;
  }

  private arrive(tr: Transition): void {
    tr.arrived = true;
    tr.to!.dropInMachines();
    this.hooks.onBreakBeat('arrive', tr.stage);
  }

  private coldDestination(tr: Transition): boolean {
    return !tr.to && this.job?.index === tr.stage + 1 && this.job.phase !== 'probe' && tr.waiting < MAX_COLD_WAIT;
  }

  private updateTransition(dt: number): void {
    const tr = this.transition!;
    tr.t += dt * this.showSpeed;
    if (tr.skip || tr.t >= STRAIN_END) {
      if (this.coldDestination(tr)) {
        tr.waiting += dt;
        tr.t = Math.min(tr.t, STRAIN_END);
        return;
      }
      if (tr.skip) return this.finishTransition();
    }
    const t = tr.t;
    if (!tr.silenced && t >= STRAIN_END) {
      tr.silenced = true;
      this.hooks.onBreakBeat('silence', tr.stage);
    }
    if (!tr.to && t >= STRAIN_END + tuning.breakSilenceMs / 1000) this.startBlast(tr);
    if (!tr.arrived && t >= ARRIVAL) this.arrive(tr);
    tr.to?.parts.enter?.(clamp01((t - ZOOM_START) / (ZOOM_END - ZOOM_START)));
    if (t >= TRANSITION_END) this.finishTransition();
  }

  // Frame ---------------------------------------------------------------------------

  update(deltaSeconds: number): void {
    if (this.studio) {
      this.studio.update(deltaSeconds);
      return;
    }
    const dt = deltaSeconds;
    this.time += dt;
    this.intensity = showIntensity(this.sim.perSecond);

    const wanted = this.sceneIndexForStage(this.sim.state.stage);
    if (!this.transition && wanted !== this.currentIndex) this.showScene(wanted);

    // If a player breaks through early, keep preparing the destination during the strain.
    // The camera gets the whole frame once it can see both scenes.
    const tr = this.transition;
    if (this.bootProbe && this.finaleTime === -1) this.stepBootProbe();
    if (tr && !tr.to) this.advanceJob(BREAK_BUILD_BUDGET_MS, 3);
    else if (!this.bootProbe && !tr && this.finaleTime === -1) this.advanceJob(BUILD_BUDGET_MS);
    if (tr) this.updateTransition(dt);
    const active = this.transition;
    this.updateHover();
    this.updateWink(dt);

    // During the silent beat the old scene hangs in slow motion.
    let sceneDt = dt;
    if (active && !active.to && active.t > STRAIN_END) sceneDt = dt * 0.12;

    if (!active || active.to) {
      this.level += (this.targetLevel() - this.level) * (1 - Math.exp(-dt * 7));
    }
    if (this.spotlight) {
      this.spotlight.t += dt;
      if (this.spotlight.t >= SPOTLIGHT_IN + SPOTLIGHT_HOLD + SPOTLIGHT_OUT) this.spotlight = null;
    }
    if (this.current) {
      this.current.holdLaunches = this.spotlight !== null;
      this.current.calmEntrances = this.reduceMotion;
      if (this.current.director) this.current.director.calm = this.reduceMotion;
    }

    const current = this.current!;
    const cooling = this.sim.state.cannonCooldown > 0;
    const shared = this.sharedCtx;
    shared.time = this.time;
    shared.level = this.level;
    shared.intensity = this.intensity;
    shared.attract = this.attract;
    if (active && !active.to) {
      const u = clamp01(active.t / STRAIN_END);
      // Carries straight on from the pressure that was already building.
      active.from.strain(PRESSURE_SHARE + (1 - PRESSURE_SHARE) * u, active.from.context(this.time, 1, this.intensity));
      active.from.pile.setLevel(1 + u * 0.05);
      const bctx = this.breakCtx;
      bctx.time = this.time;
      bctx.level = 1 + u * 0.05;
      bctx.intensity = this.intensity;
      bctx.attract = this.attract;
      active.from.update(sceneDt, bctx, cooling);
    } else {
      if (!active && !this.attract && this.finaleTime === -1 && this.sim.state.stage < SCENES.length) {
        const pressure = smoothstep(this.targetLevel(), PRESSURE_FROM, 1);
        if (pressure > 0) {
          current.strain(pressure * PRESSURE_SHARE, current.context(this.time, this.level, this.intensity));
          this.impact.rumble(pressure * 0.55);
        }
      }
      current.update(dt, shared, cooling);
      if (active) {
        const ctx = active.from.context(this.time, 1, this.intensity);
        if (ctx) {
          active.from.parts.afterBlast?.(dt, ctx);
          const bctx = this.breakCtx;
          bctx.time = this.time;
          bctx.level = 1;
          bctx.intensity = this.intensity;
          bctx.attract = this.attract;
          active.from.update(dt, bctx, cooling);
        }
      }
    }

    if (this.finalePending && !active && current.parts.finale && this.hooks.canStartFinale()) {
      this.finalePending = false;
      this.returnFrom = null;
      this.finaleTime = 0;
      this.hooks.onFinaleStart();
    }
    if (this.finaleTime >= 0) this.updateFinale(dt);
    // The framing glides when the interface comes or goes.
    this.shownInset += (this.uiInset - this.shownInset) * (1 - Math.exp(-dt * 3));
    // Settle exactly once the glide is invisible, instead of creeping on for many seconds.
    if (Math.abs(this.uiInset - this.shownInset) < 1e-4) this.shownInset = this.uiInset;
    if (Math.abs(this.uiInset - this.framedInset) > 0.01 || this.framedAspect !== this.stage.viewWidth / this.stage.viewHeight) this.updateFraming();
    // Make room during the ticket flight so the first pan lands in shot.
    const glide = this.currentIndex === 0 && this.frameOpen < this.wantedOpen ? 3.4 : 1.6;
    this.frameOpen += (this.wantedOpen - this.frameOpen) * (1 - Math.exp(-dt * glide));
    this.updateEventLights(dt);
    this.punch = Math.max(0, this.punch - dt / 0.9);
    this.applyView(dt);
  }

  private readonly cameraTarget = new THREE.Vector3();
  /** -1 before the ending, -2 after it, otherwise seconds into the closing show. */
  private finaleTime = -1;
  private finalePending = false;

  /**
   * The resting camera for this scene. Without `out` it returns a pose of its own; the per-frame
   * path passes a scratch pose, so a still camera allocates nothing.
   */
  private restPose(spec: SceneSpec, level: number, open = this.frameOpen, out?: Pose): Pose {
    const t = Math.max(smoothstep(level, 0.3, 0.92), open);
    const near = 1 - (1 - spec.close.distance) * (1 - t);
    const pose = out ?? { position: new THREE.Vector3(), target: new THREE.Vector3(), shadowCenter: new THREE.Vector3() } as Pose;
    const target = pose.target.copy(spec.close.target).lerp(spec.camera.target, t);
    const position = pose.position.copy(spec.camera.position).sub(spec.camera.target).multiplyScalar(near).add(target);
    position.y += spec.close.lift * (1 - t);
    // A tight opening shot gets a tight shadow map, so close-ups stay crisp.
    const shadowTight = lerp(0.62, 1, t);
    const aspect = this.stage.viewWidth / this.stage.viewHeight;
    const room = aspect * (1 - Math.max(0, this.uiInset) * 0.92);
    const wide = spec.id === 0 ? 1.42 : 1.255;
    let fit = Math.max(1, lerp(1.025, wide, t) / Math.max(0.34, room));
    // Keep the lid inside the right edge on squarer screens, and the hot
    // kernels in the window between title and play button in portrait.
    if (spec.id === 0 && (this.attract || this.attractWeight > 0.001)) {
      const opening = aspect <= 1 ? Math.max(fit * 1.09, 1.36) : Math.max(fit, 1.69 / aspect);
      fit = lerp(fit, opening, this.attract ? 1 : this.attractWeight);
    }
    pose.fov = fit === 1 ? spec.camera.fov : 2 * Math.atan(Math.tan(spec.camera.fov * Math.PI / 360) * fit) * 180 / Math.PI;
    pose.focusDistance = position.distanceTo(spec.focusPoint);
    pose.focusRange = spec.focusRange * near * FOCUS_DEPTH;
    pose.aoRadius = spec.aoRadius;
    pose.shadowCenter.copy(spec.close.target).lerp(spec.shadow.center, t);
    pose.shadowRadius = spec.shadow.radius * shadowTight;
    // The light follows the scene's story, which moves with how full it is, not with the framing.
    const mood = storyMood(spec.light, spec.grade, spec.story, spec === this.current?.spec ? this.level : 0, this.mood);
    pose.rig = mood.rig;
    pose.grade = mood.grade;
    // The miniature look belongs to the wide shot; the close opening view stays plain.
    pose.tilt = (spec.tiltShift ?? TILT_SHIFT) * t;
    return pose;
  }

  private readonly scratchPose = { position: new THREE.Vector3(), target: new THREE.Vector3(), shadowCenter: new THREE.Vector3() } as Pose;
  private readonly finalePose = { position: new THREE.Vector3(), target: new THREE.Vector3(), shadowCenter: new THREE.Vector3() } as Pose;

  private applyRest(level: number): void {
    this.applyPose(this.restPose(this.current!.spec, level));
  }

  private applyView(dt: number): void {
    if (this.cameraLocked) return;
    const tr = this.transition;
    const rest = this.restPose(this.current!.spec, this.level, this.frameOpen, this.scratchPose);
    let pose = rest;
    let motion = 0;
    /** During the climb out of a breakout, how far the light has moved from the old room to the new. */
    let roomBlend = -1;
    const plan = this.current!.parts.finale;
    if (plan && this.finaleTime !== -1) {
      const t = this.finaleTime === -2 ? plan.duration : this.finaleTime;
      const fp = this.finalePose;
      plan.camera(t, this.reduceMotion, fp);
      gradeEnding(t, this.mood);
      fp.fov = fitEnding(this.current!.spec.camera.fov, this.stage.viewWidth / this.stage.viewHeight);
      fp.focusDistance = fp.position.distanceTo(fp.target);
      fp.focusRange = 150;
      fp.aoRadius = rest.aoRadius;
      fp.shadowCenter.set(0, -14, 0).add(this.current!.root.position);
      fp.shadowRadius = 62;
      fp.rig = rest.rig;
      fp.grade = rest.grade;
      fp.tilt = rest.tilt;
      pose = fp;
    } else if (tr && !(this.reduceMotion && tr.to)) {
      if (!tr.to) {
        // The camera leans in while the pressure builds.
        const push = easeInOutCubic(clamp01(tr.t / (STRAIN_END + 0.3)));
        pose = { ...rest, position: rest.position.clone().lerp(rest.target, push * 0.08) };
      } else {
        const x = clamp01((tr.t - ZOOM_START) / (ZOOM_END - ZOOM_START));
        // It pulls back a few per cent past the new framing and eases home before the zoom ends.
        const settle = this.reduceMotion ? 0 : SETTLE_OVERSHOOT * Math.sin(Math.PI * smoothstep(x, SETTLE_FROM, 1));
        pose = this.blendPose(tr.startPose!, rest, easeInOutCubic(x) + settle, tr.from.spec.nest?.rise ?? 0.1);
        roomBlend = Math.min(1, easeInOutCubic(x));
        // Blur follows the camera's speed, which peaks halfway through the climb.
        motion = this.reduceMotion ? 0 : BREAKOUT_BLUR * Math.sin(Math.PI * x);
      }
    }
    if (this.spotlight && !tr && this.finaleTime === -1) pose = this.spotlightPose(rest);
    // A held camera is never quite still, and it leans a little toward wherever the pointer is.
    if (!tr && this.finaleTime === -1 && !this.spotlight) pose = this.livelyPose(pose, dt);
    // A slow drift around the pot while the title is up. It eases out as play begins: dropped at
    // once, the picture swung round the moment the title left.
    this.attractWeight += ((this.attract ? 1 : 0) - this.attractWeight) * (1 - Math.exp(-dt * 2.2));
    if (!this.reduceMotion && this.attractWeight > 0.001) {
      const angle = Math.sin(this.time * 0.13) * 0.16 * this.attractWeight;
      const offset = pose.position.clone().sub(pose.target).applyAxisAngle(up.set(0, 1, 0), angle);
      pose = { ...pose, position: pose.target.clone().add(offset) };
    }
    if (this.returnFrom) {
      // Back from photo mode: from wherever the camera was left to the usual shot.
      const back = this.returnFrom;
      back.t = Math.min(1, back.t + dt / PHOTO_RETURN);
      const e = easeInOutCubic(back.t);
      pose = { ...pose, position: back.position.clone().lerp(pose.position, e), target: back.target.clone().lerp(pose.target, e) };
      if (back.t >= 1) this.returnFrom = null;
    }
    const adjust = this.reduceMotion ? 1 : 1 - Math.exp(-dt * 13);
    const offset = this.shopOffset;
    offset.x = lerp(offset.x, this.drawerShift.x, adjust);
    offset.y = lerp(offset.y, this.drawerShift.y, adjust);
    if (Math.abs(offset.x - this.drawerShift.x) < 1e-4) offset.x = this.drawerShift.x;
    if (Math.abs(offset.y - this.drawerShift.y) < 1e-4) offset.y = this.drawerShift.y;
    this.applyPose(pose);
    this.applyRoomLight(tr?.to ? tr : null, roomBlend, dt);
    if (tr?.flight && tr.to && !this.reduceMotion) {
      const progress = (tr.t - ZOOM_START) / (ARRIVAL - ZOOM_START);
      const camera = this.stage.camera;
      camera.updateMatrixWorld();
      if (tr.flight.draw(tr.to, camera, pose.position.distanceTo(pose.target), progress)) this.hooks.onBreakBeat('pop', tr.stage);
    }

    const post = this.stage.post.params;
    post.motion = motion;
    post.flash = this.impact.flash;
    post.chroma = this.impact.chroma;
    if (this.shockT >= 0) {
      this.shockT += dt;
      const u = this.shockT / 0.55;
      if (u >= 1 || this.impact.prefs.reduceMotion) {
        this.shockT = -1;
        post.shock.w = 0;
      } else {
        post.shock.set(this.shock.x, this.shock.y, u * 0.9, 0.035 * (1 - u) * (1 - u));
      }
    }
  }

  private blendPose(a: Pose, b: Pose, t: number, rise: number): Pose {
    const toCamA = v.copy(a.position).sub(a.target);
    const toCamB = v2.copy(b.position).sub(b.target);
    const distance = logLerp(toCamA.length(), toCamB.length(), t);
    const dir = toCamA.clone().normalize().lerp(toCamB.clone().normalize(), t).normalize();
    // The target travels on the same logarithmic schedule, keeping the shrinking scene in frame.
    const ratio = toCamB.length() / toCamA.length();
    const w = Math.abs(ratio - 1) < 1e-6 ? t : (Math.pow(ratio, t) - 1) / (ratio - 1);
    const target = a.target.clone().lerp(b.target, w);
    const position = target.clone().addScaledVector(dir, distance);
    // Past 1 only the camera's distance and aim overshoot; the look of the scene stays put.
    const c = Math.min(1, t);
    // The camera climbs up and out, so it clears the walls of the room it is leaving.
    position.y += Math.sin(c * Math.PI) * distance * rise;
    return {
      position,
      target,
      fov: lerp(a.fov, b.fov, c),
      focusDistance: logLerp(a.focusDistance, b.focusDistance, c),
      focusRange: logLerp(a.focusRange, b.focusRange, c),
      aoRadius: logLerp(a.aoRadius, b.aoRadius, c),
      shadowCenter: a.shadowCenter.clone().lerp(b.shadowCenter, Math.min(1, w)),
      shadowRadius: logLerp(a.shadowRadius, b.shadowRadius, c),
      rig: mixRig(a.rig, b.rig, c),
      grade: mixGrade(a.grade, b.grade, c),
      tilt: lerp(a.tilt, b.tilt, c),
    };
  }

  private applyPose(pose: Pose): void {
    const { camera, post, shadow } = this.stage;
    camera.position.copy(pose.position);
    this.cameraTarget.copy(pose.target);
    camera.fov = pose.fov;
    const departure = this.transition;
    if (departure?.to && departure.from.spec.nest?.tilt && !this.reduceMotion) {
      const progress = clamp01((departure.t - ZOOM_START) / (ZOOM_END - ZOOM_START));
      carryHorizon(camera.up, departure.from.root.quaternion, progress);
    } else camera.up.set(0, 1, 0);
    camera.lookAt(pose.target);
    camera.updateMatrixWorld();

    const { shakeX, shakeY, shakeRoll } = this.impact;
    const distance = pose.position.distanceTo(pose.target);
    if (shakeX !== 0 || shakeY !== 0) {
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      const scale = distance * 0.075;
      camera.position.addScaledVector(right, shakeX * scale).addScaledVector(up, shakeY * scale);
      camera.rotateZ(shakeRoll);
    }
    camera.near = Math.max(0.05, distance * 0.03);
    // Far enough for the sky domes even when the camera is close to the action.
    camera.far = 1400;
    this.stage.viewShiftX = this.shownInset * SHOP_SHIFT + this.shopOffset.x;
    this.stage.viewShiftY = this.shopOffset.y;
    camera.updateProjectionMatrix();

    applyLightRig(pose.rig);
    applyLamps(this.current?.lamps ?? [], this.time, this.stage.quality.lamps, this.eventLamps);
    shadow.setFrustum(pose.shadowCenter, pose.shadowRadius);
    globals.uOutlineRefDist.value = distance * 0.72;

    const p = post.params;
    p.focusDistance = pose.focusDistance;
    p.focusRange = pose.focusRange;
    p.aoRadius = pose.aoRadius;
    const allowReflect = this.transition !== null || this.current?.spec.reflections !== false;
    p.reflectionRange = allowReflect ? pose.aoRadius * REFLECTION_REACH : 0;
    p.exposure = pose.grade.exposure;
    p.contrast = pose.grade.contrast;
    p.saturation = pose.grade.saturation;
    p.vignette = pose.grade.vignette;
    p.bloom = pose.grade.bloom;
    p.shadowTint.set(pose.grade.shadowTint);
    p.highlightTint.set(pose.grade.highlightTint);
    p.aoTint.set(pose.grade.aoTint);
    p.tilt.set(pose.tilt, 0.5, 0.2);
    const tr = this.transition;
    if (tr && tr.silenced && !tr.to) {
      p.saturation *= 0.72;
      p.vignette += 0.12;
    }
    if (this.punch > 0) {
      p.saturation *= 1 + 0.3 * this.punch;
      p.exposure *= 1 + 0.06 * this.punch;
    }
    p.edgeGlow.setRGB(0, 0, 0);
    if (this.frenzy > 0) {
      // A frenzy runs warm and bright, and the glow swells on every beat.
      const f = this.frenzy;
      const beat = this.reduceMotion ? 0 : (1 - this.hooks.beatPhase()) ** 4;
      p.exposure *= 1 + 0.05 * f;
      p.saturation *= 1 + 0.1 * f;
      p.bloom += (0.16 + 0.14 * beat) * f;
      p.highlightTint.lerp(frenzyWarm, 0.4 * f);
      // A warm glow creeps in from the edges of the picture, swelling with the beat.
      p.edgeGlow.copy(frenzyEdge).multiplyScalar(0.16 * f * (0.65 + 0.35 * beat));
    }
  }

  private shaftFade = 0;
  /** Where a golden kernel burst, in the world, and how long ago. */
  private readonly flare = new THREE.Vector3();
  private flareT = FLARE_SECONDS;
  private readonly rippleAt = new THREE.Vector3();
  private rippleT = RIPPLE_SECONDS;
  /** The burst of colour as a vessel gives way, fading from 1. */
  private punch = 0;
  /** The pointer's place in the window, -1 to 1, eased; the camera leans toward it. */
  private readonly lean = new THREE.Vector2();
  private readonly livePose = {} as Pose;

  /**
   * A slow handheld breath and a lean toward the pointer, a fraction of a degree each, so the
   * miniature feels looked at rather than rendered. None of it with reduced camera motion. Captures
   * have no pointer and step the clock themselves, so they still come out the same every time.
   */
  private livelyPose(pose: Pose, dt: number): Pose {
    if (this.reduceMotion) return pose;
    const at = this.hoverAt;
    const wantX = at ? (at.x / Math.max(1, this.stage.viewWidth)) * 2 - 1 : 0;
    const wantY = at ? (at.y / Math.max(1, this.stage.viewHeight)) * 2 - 1 : 0;
    const ease = 1 - Math.exp(-dt * 2.2);
    this.lean.x += (wantX - this.lean.x) * ease;
    this.lean.y += (wantY - this.lean.y) * ease;
    const t = this.time;
    const breath = this.attract ? 0 : 1;
    const yaw = (Math.sin(t * 0.23) * 0.6 + Math.sin(t * 0.37 + 1.3) * 0.4) * 0.004 * breath - this.lean.x * 0.008;
    const pitch = (Math.sin(t * 0.29 + 0.7) * 0.6 + Math.sin(t * 0.41) * 0.4) * 0.003 * breath + this.lean.y * 0.005;
    if (yaw === 0 && pitch === 0) return pose;
    const live = this.livePose;
    Object.assign(live, pose);
    const toCam = v.copy(pose.position).sub(pose.target).applyAxisAngle(up.set(0, 1, 0), yaw);
    right.crossVectors(up, toCam).normalize();
    toCam.applyAxisAngle(right, pitch);
    live.position = this.livePosition.copy(pose.target).add(toCam);
    live.target = this.liveTarget.copy(pose.target);
    return live;
  }

  private readonly livePosition = new THREE.Vector3();
  private readonly liveTarget = new THREE.Vector3();

  /**
   * Light that belongs to the room rather than to the camera: what shiny things reflect, the glow
   * thrown back off the heap, and the shafts in the air. During a breakout's climb the reflections
   * move from the late look of the old room to the new one.
   */
  private applyRoomLight(tr: Transition | null, blend: number, dt: number): void {
    const runtime = this.current;
    if (!runtime) return;
    const quality = this.stage.quality;
    const probe = runtime.probe;
    if (probe.maps.every((map) => map !== null)) this.envFade = Math.min(1, this.envFade + dt * 2);
    const on = quality.probes ? this.envFade : 0;
    if (tr && blend >= 0) {
      const old = tr.from.probe;
      bindEnvironment(old.maps[2], probe.maps[0], blend, on, old.ambient[2], probe.ambient[0]);
    } else {
      alongStory(this.level, LOOKS, (from, to, t) => bindEnvironment(probe.maps[from], probe.maps[to], t, on, probe.ambient[from], probe.ambient[to]));
    }
    globals.uEnvGain.value = runtime.spec.envGain ?? 1;
    globals.uEnvDiffuse.value = runtime.spec.envDiffuse ?? 0.6;
    globals.uWind.value = this.reduceMotion ? (runtime.spec.wind ?? 0.06) * 0.35 : (runtime.spec.wind ?? 0.06);

    // The heap fills what stands around it, more as it grows, and only as much as it is lit itself.
    const { pile, spec } = runtime;
    const shape = pile.shape;
    const k = shape.k;
    const reach = Math.max(shape.landingRadius(this.level) * 2.4, 1.6 * k);
    v.set(shape.centerX, pile.heightAt(shape.centerX, shape.centerZ) * 0.6 + 0.2 * k, shape.centerZ);
    runtime.root.localToWorld(v);
    const scale = runtime.root.matrixWorld.getMaxScaleOnAxis();
    globals.uBounce.value.set(v.x, v.y, v.z, reach * scale);
    const strength = (spec.bounce ?? 0.3) * (0.3 + 0.7 * this.level);
    const lit = globals.uSunColor.value;
    const sky = globals.uSkyColor.value;
    globals.uBounceColor.value
      .copy(popcornUniforms.uPopCream.value)
      .lerp(popcornUniforms.uCreamB.value, popcornUniforms.uPair.value ? 0.5 : 0)
      .multiply(bounceLight.setRGB(lit.r * 0.5 + sky.r, lit.g * 0.5 + sky.g, lit.b * 0.5 + sky.b))
      .multiplyScalar(strength);

    // Shafts toward a window, a projector or the sun; gone while the camera is in flight.
    const post = this.stage.post.params;
    const shafts = spec.shafts;
    this.shaftFade += ((tr || this.transition ? 0 : 1) - this.shaftFade) * (1 - Math.exp(-dt * 3));
    post.shafts.z = 0;
    post.shaftRadius = 0;
    const camera = this.stage.camera;
    if (this.flareT < FLARE_SECONDS) {
      this.flareT += dt;
      const u = Math.min(1, this.flareT / FLARE_SECONDS);
      v.copy(this.flare).project(camera);
      if (quality.shafts && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2 && v.z < 1) {
        post.shafts.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, 0.9 * (1 - u) * (1 - u) * (this.reduceMotion ? 0.5 : 1), 0.45);
        post.shaftThreshold = 0.95;
        post.shaftRadius = 0.1;
        return;
      }
    }
    if (!shafts || !quality.shafts || this.shaftFade < 0.01) return;
    if (shafts.sun) {
      v.copy(globals.uSunDir.value).multiplyScalar(camera.far * 0.5).add(camera.position);
    } else if (shafts.at) {
      runtime.root.localToWorld(v.copy(shafts.at));
    } else {
      return;
    }
    // A source behind the camera throws nothing toward it.
    const ahead = v2.copy(v).sub(camera.position).normalize().dot(camera.getWorldDirection(up));
    v.project(camera);
    const off = Math.max(Math.abs(v.x), Math.abs(v.y));
    const seen = smoothstep(ahead, 0.05, 0.3) * (1 - smoothstep(off, 1.3, 2.6));
    post.shafts.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, shafts.strength * seen * this.shaftFade, shafts.length ?? 0.6);
    post.shaftThreshold = shafts.threshold ?? 0.9;
  }

  /** A point in the world, in CSS pixels on screen; null behind the camera. */
  private screenOf(world: THREE.Vector3): { x: number; y: number } | null {
    const p = screenScratch.copy(world).project(this.stage.camera);
    if (p.z > 1) return null;
    return { x: (p.x * 0.5 + 0.5) * this.stage.viewWidth, y: (0.5 - p.y * 0.5) * this.stage.viewHeight };
  }

  /** A brief light at a point in the world, for a moment the whole set should feel. */
  private flashLight(at: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, radius: number, decay: number): void {
    let flash = this.flashes[0]!;
    for (const other of this.flashes) if (other.age > flash.age) flash = other;
    flash.lamp.position[0] = at.x;
    flash.lamp.position[1] = at.y;
    flash.lamp.position[2] = at.z;
    flash.lamp.color.set(color);
    flash.lamp.radius = radius;
    flash.peak = intensity * (this.reduceMotion ? CALM_FLASH : 1);
    flash.age = 0;
    flash.decay = decay;
  }

  private updateEventLights(dt: number): void {
    for (const flash of this.flashes) {
      flash.age += dt;
      const level = flash.age < FLASH_ATTACK ? flash.age / FLASH_ATTACK : Math.exp(-(flash.age - FLASH_ATTACK) / flash.decay);
      flash.lamp.intensity = level * flash.peak < 0.004 ? 0 : level * flash.peak;
    }
    const wanted = this.sim.state.frenzy > 0 && !this.attract ? 1 : 0;
    this.frenzy += (wanted - this.frenzy) * (1 - Math.exp(-dt * 2.5));
    if (this.frenzy < 0.002) this.frenzy = 0;
    popcornUniforms.uFrenzy.value = this.reduceMotion ? this.frenzy * 0.35 : this.frenzy;
    // The ring of light running out over the heap from the last click.
    this.rippleT += dt;
    const ripple = popcornUniforms.uRipple.value;
    const ru = this.rippleT / RIPPLE_SECONDS;
    if (ru >= 1 || !this.current) {
      ripple.y = 0;
    } else {
      const k = this.current.spec.pile.k;
      popcornUniforms.uRippleAt.value.copy(this.rippleAt);
      ripple.set(k * (this.reduceMotion ? 0.8 : 0.12 + easeOutCubic(ru) * 2.2), (1 - ru) * (1 - ru) * (this.reduceMotion ? 0.45 : 0.85), 0.03 * k);
    }
    const lamp = this.frenzyLamp;
    const runtime = this.current;
    if (!runtime || this.frenzy === 0) {
      lamp.intensity = 0;
      return;
    }
    // A warm light hangs over the heap and throbs with the music.
    const { pile } = runtime;
    const k = pile.shape.k;
    v.set(pile.shape.centerX, pile.heightAt(pile.shape.centerX, pile.shape.centerZ) + 3 * k, pile.shape.centerZ);
    runtime.root.localToWorld(v);
    lamp.position[0] = v.x;
    lamp.position[1] = v.y;
    lamp.position[2] = v.z;
    lamp.color.copy(frenzyLampColor);
    lamp.radius = runtime.spec.spreadRadius * 0.55;
    const pulse = this.reduceMotion ? 0.5 : (1 - this.hooks.beatPhase()) ** 3;
    lamp.intensity = this.frenzy * (0.5 + 0.7 * pulse);
    runtime.butterRain(dt, this.frenzy);
  }

  // Photo mode -------------------------------------------------------------------------

  get studioTime(): number | undefined {
    return this.studio?.time;
  }

  showMachine(unit: number, owned: number) {
    this.studio ??= new MachineStudio(this.stage, this.reduceMotion, (name) => this.hooks.onMachineSound(name, 0));
    this.root.visible = false;
    return this.studio.show(unit, owned);
  }

  hideMachine(): void {
    if (!this.studio) return;
    this.studio.dispose();
    this.studio = null;
    this.root.visible = true;
    // Restore the room's lighting, probes and projection before the photo
    // controls take back their saved crop, filter and focus.
    this.cameraLocked = false;
    this.applyView(0);
    this.cameraLocked = true;
    this.stage.viewShiftX = 0;
  }

  /** Hands the camera over to photo mode; says where it was looking and from how far. */
  holdCamera(): { target: THREE.Vector3; distance: number } {
    this.cameraLocked = true;
    this.stage.viewShiftY = 0;
    this.shopOffset.set(0, 0);
    this.spotlight = null;
    this.returnFrom = null;
    this.unhover();
    const target = this.cameraTarget.clone();
    return { target, distance: this.stage.camera.position.distanceTo(target) };
  }

  /** Takes the camera back from photo mode, gliding from where it was left to the usual shot. */
  releaseCamera(position: THREE.Vector3, target: THREE.Vector3): void {
    this.cameraLocked = false;
    // A quick exit can interrupt the glide to center. Return from the
    // visible projection so taps still hit what was under the pointer.
    this.shownInset = this.stage.viewShiftX / SHOP_SHIFT;
    this.returnFrom = this.reduceMotion ? null : { position: position.clone(), target: target.clone(), t: 0 };
  }

  /** How far from the camera the machine or heap under this point on screen is; null over neither. */
  distanceAt(clientX: number, clientY: number): number | null {
    if (this.studio) return this.studio.focus(this.rayAt(clientX, clientY));
    const runtime = this.current;
    if (!runtime) return null;
    const ray = this.rayAt(clientX, clientY);
    const machine = runtime.pickMachine(ray);
    const heap = runtime.heapHit(ray, v);
    const distances = [machine?.distance, heap ? heap.distanceTo(ray.origin) : undefined].filter((d): d is number => d !== undefined);
    return distances.length > 0 ? Math.min(...distances) : null;
  }

  // QA --------------------------------------------------------------------------------

  /** QA camera override for close inspection. */
  viewFrom(position: THREE.Vector3Tuple, target: THREE.Vector3Tuple, fov: number): void {
    this.cameraLocked = true;
    const { camera, post } = this.stage;
    camera.position.set(...position);
    camera.fov = fov;
    camera.lookAt(...target);
    this.stage.viewShiftX = 0;
    camera.updateProjectionMatrix();
    post.params.focusDistance = camera.position.distanceTo(v.set(...target));
    post.params.focusRange = Math.max(1.4, post.params.focusDistance * 0.34);
  }

  /** QA view of one machine from any side. */
  viewMachine(kind: UnitKindName, angle: number): void {
    const copy = this.current?.isolateMachine(kind);
    if (!copy) return;
    const distance = copy.size * 2.92;
    const a = angle + copy.rotation;
    const surface = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), copy.up);
    const eye = new THREE.Vector3(Math.sin(a), 0.32, Math.cos(a)).applyQuaternion(surface).multiplyScalar(distance).add(copy.center);
    this.stage.camera.up.copy(copy.up);
    this.viewFrom(eye.toArray(), copy.center.toArray(), 26);
    this.stage.post.params.focusRange = distance * 0.5;
    this.stage.post.params.reflectionRange = copy.size * 2;
  }

  /** QA view for judging a single flake at hero size. */
  showcase(): void {
    const director = this.current?.director;
    if (!director) return;
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    for (let i = 0; i < 6; i += 1) {
      const x = -1.04 + (i % 3) * 1.04;
      const y = 3.1 + (i < 3 ? 0.5 : -0.5);
      q.setFromEuler(e.set(i * 1.3 + 0.4, i * 2.1 + 0.8, i * 0.7));
      director.display(i, x, y, 0.5, 0.46, 1, q);
    }
    this.viewFrom([0, 3.3, 5.5], [0, 3.1, 0.5], 26);
    this.stage.post.params.focusRange = 2;
  }
}
