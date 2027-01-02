import { AudioEngine } from './audio/engine.ts';
import { MUSIC_HOME } from './audio/music.ts';
import { recipeFrom } from './content/flavors.ts';
import { formatAmount } from './content/format.ts';
import { isLetter } from './content/props.ts';
import { HOLD_POP } from './content/skills.ts';
import { STAGES } from './content/stages.ts';
import { EventBus } from './events/bus.ts';
import type { GameEvents } from './events/game-events.ts';
import { ImpactDirector } from './motion/impact.ts';
import { SaveManager, type LoadOutcome, type RetryOutcome, type SaveConflict } from './platform/saves.ts';
import { defaultSettings, loadSettings, saveSettings, type Settings } from './platform/settings.ts';
import { memoryStore, openStore, type KeyValueStore } from './platform/storage.ts';
import type { QualityTier } from './render/core/quality.ts';
import { COMBO_PITCH } from './render/fx/combo.ts';
import { Stage } from './render/core/stage.ts';
import type { FinaleBeat } from './render/scenes/types.ts';
import { sights } from './render/sights.ts';
import { World, type BreakBeat } from './render/world.ts';
import { showIntensity } from './sim/economy.ts';
import type { UpgradeConversion } from './sim/save.ts';
import { Simulation } from './sim/simulation.ts';
import { FixedStepper } from './sim/stepper.ts';
import { feedback } from './ui/feedback.ts';
import { FlyIn } from './ui/flyin.ts';
import { Hud } from './ui/hud.ts';
import { setMotion } from './ui/motion.ts';
import { Menus, retryMessage } from './ui/menu.ts';
import { PhotoMode, photoFileName } from './ui/photo.ts';

export interface GameOptions {
  canvas: HTMLCanvasElement;
  uiRoot: HTMLElement;
  capture: boolean;
  quality?: QualityTier;
}

/** Longest the start waits for the driver's parallel shader compiles before drawing anyway. */
const COMPILE_WAIT_MS = 15_000;

/** What each hidden thing sounds like when it is tapped. */
const EGG_SOUNDS: Record<string, string> = {
  'egg-clock': 'ding',
  'egg-window-moon': 'chime',
  'egg-pepper': 'shake',
  'egg-fridge': 'boing',
  'egg-lamp': 'ding',
  'egg-radio': 'combo',
  'egg-projector': 'unveil',
  'egg-audience': 'combo',
  'egg-curtain': 'shake',
  'egg-pigeons': 'pigeons',
  'egg-clocktower': 'ding',
  'egg-fountain': 'catch',
  'egg-satellite': 'orbital-zap',
  'egg-cloud': 'shake',
  'egg-moon': 'boing',
};

/** From the cinema onward the music takes on a grander color. */
const WORLD_MUSIC_STAGE = 2;

/** Longest frame the visuals will integrate, so a stall never causes a visual jump. */
const MAX_FRAME_SECONDS = 0.1;
/** A gap this long between frames means the machine slept or the tab was frozen. */
const SLEEP_GAP_SECONDS = 20;

/** Negative: pushes the pot to the right, leaving the left of the title screen for the logo. */
const TITLE_INSET = -0.42;

const TIER_ORDER: QualityTier[] = ['low', 'medium', 'high', 'ultra'];
const PERF_WINDOW_FRAMES = 120;
const SLOW_FRAME_SECONDS = 0.0215;
const SLOW_WINDOWS_TO_DROP = 2;
/** Resolution steps tried before giving up a quality tier: a softer picture beats lost detail. */
const DYNAMIC_SCALES = [1, 0.85, 0.72];
/** A window this fast means frames arrive with the display, so there may be room to spare. */
const SMOOTH_FRAME_SECONDS = 0.0175;
const RAISE_AFTER_WINDOWS = 10;
const MAX_RAISE_WINDOWS = 40;
const TIER_RECOVERY_WINDOWS = 50;

/** What a save from before the upgrade rows is told when it is first loaded. */
export function conversionText(converted: UpgradeConversion, offline: number): string {
  const refund = converted.refunded > 0 ? `，其余的按原价返还了 ${formatAmount(converted.refunded)} 爆米花` : '';
  const away = offline > 0 ? `你不在的时候锅也没停：+${formatAmount(offline)}。` : '';
  return `升级合并成了手艺、产线、玩法、装修四栏。你原来的升级折算成 ${converted.rungs} 档${refund}。设备的四档升级改成了里程碑，台数一到自动翻倍。进度都还在。${away}`;
}

/** Start here on automatic and allow the frame-time watcher to recover this far. */
function initialTier(gpuName: string): QualityTier {
  if (/SwiftShader|llvmpipe|Microsoft Basic Render/i.test(gpuName)) return 'low';
  return /RTX|GTX 1[06-9]|Radeon RX|Radeon Pro|Arc A|Apple M\d (Pro|Max|Ultra)/i.test(gpuName) ? 'ultra' : 'high';
}

export class Game {
  readonly bus = new EventBus<GameEvents>();
  readonly sim = new Simulation(this.bus);
  readonly impact = new ImpactDirector();
  readonly stage: Stage;
  readonly world: World;
  readonly hud: Hud;
  /** Tickets flying in from the shop, and popcorn streaming into the counter. */
  private readonly flyIn: FlyIn;
  private readonly photo: PhotoMode;
  /** In photo mode, how quickly the picture moves while the economy is held. */
  private photoSpeed = 0;
  readonly menus: Menus;
  readonly audio = new AudioEngine();
  readonly capture: boolean;
  settings: Settings;
  saves!: SaveManager;
  /** Seconds of presentation time; never used for economy results. */
  visualTime = 0;
  simSteps = 0;
  /** Main-thread cost of the last frame, excluding time the GPU spends afterwards. */
  lastFrameCpuMs = 0;
  paused = false;
  /** True behind the title screen: the world idles and the economy waits. */
  attract = true;
  private store!: KeyValueStore;
  private readonly uiRoot: HTMLElement;
  private readonly fixedQuality: boolean;
  private readonly stepper = new FixedStepper();
  private readonly frameListeners: Array<(deltaSeconds: number) => void> = [];
  private lastTimestamp = 0;
  /** Wall-clock time of the last frame that ran the economy, so a stall is paid from there. */
  private lastActive = 0;
  private away = false;
  private running = false;
  private clickActivity = 0;
  private creditsDue = false;
  private receipt: LoadOutcome['offline'] = null;
  private currentOutcome: LoadOutcome | null = null;
  private saveIssueShown = false;
  /** Where the mouse is being held down, and how long until the next pop. */
  private hold: { pointer: number; x: number; y: number; wait: number } | null = null;
  private perfSum = 0;
  private perfFrames = 0;
  private slowWindows = 0;
  private smoothWindows = 0;
  /** Back off after a failed recovery. Do not punish a long run with an unbounded wait. */
  private raiseAfter = RAISE_AFTER_WINDOWS;
  private autoTier: QualityTier = 'high';
  private qualityChoice: Settings['quality'] = 'auto';
  private probing = false;
  private pausedFrames = 0;

  constructor(options: GameOptions) {
    this.capture = options.capture;
    this.uiRoot = options.uiRoot;
    this.fixedQuality = options.quality !== undefined;
    this.settings = defaultSettings(matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.stage = new Stage({ canvas: options.canvas, capture: options.capture, quality: options.quality });
    this.hud = new Hud(options.uiRoot, this.sim, this.bus, {
      onChargeChange: (charge, charging) => {
        this.world.setCannonCharge(charge, charging);
        this.audio.setCharge(charge, charging);
      },
    });
    this.hud.onSkip = () => this.world.skipTransition();
    this.hud.onRestart = (skin) => void this.restartRun(skin);
    this.hud.onLeaveCredits = (replay) => {
      if (!replay) this.hud.setCinematic(false);
      this.world.leaveCredits(replay);
    };
    this.world = new World(this.stage, this.sim, this.bus, this.impact, {
      onBurst: (x, y, combo, gain, manual, golden) => {
        if (manual) {
          this.audio.pop(combo, 2 * x / this.stage.viewWidth - 1);
          this.hud.floatGain(x, y, gain, golden);
          if (golden) {
            this.audio.effect('chime', 'small', 1.5);
            feedback.bought();
          }
        } else {
          this.audio.crackle(2 * x / this.stage.viewWidth - 1);
        }
      },
      onLand: (gain) => {
        if (gain > 0) this.hud.popCounter();
      },
      onMachineCannon: (pan) => {
        this.audio.effect('cannon-fire', 'tap', 1.5, pan);
        this.audio.effect('pigeons', 'tap', 1, pan * 0.52);
      },
      onMachineSound: (name, pan) => this.audio.machine(name, pan),
      onCombo: (_count, tier) => {
        this.audio.effect('combo', tier >= 3 ? 'medium' : 'small', COMBO_PITCH[Math.max(0, tier - 1)]);
        this.hud.comboGlow(tier);
      },
      onFlyIn: (unit, quantity, target, land) => this.flyIn.ticket(unit, quantity, target, land),
      onIncome: (x, y, count) => this.flyIn.stream(x, y, count),
      onBreakBeat: (beat, stage) => this.onBreakBeat(beat, stage),
      // Without music yet, a steady beat at the opening tempo stands in.
      beatPhase: () => this.audio.beatPhase() ?? (this.visualTime * (MUSIC_HOME.bpm / 60)) % 1,
      canStartFinale: () => this.readyForFilm(),
      onFinaleStart: () => {
        this.cancelInput();
        this.hud.setCinematic(true);
        this.hud.setSkipVisible(true);
        this.audio.duck(false);
      },
      onFinaleBeat: (beat) => this.onFinaleBeat(beat),
      onFinaleDone: () => {
        this.audio.duck(false);
        this.hud.setSkipVisible(false);
        this.creditsDue = true;
      },
      onEgg: (id, first, x, y) => {
        this.audio.effect(isLetter(id) ? 'postbird' : EGG_SOUNDS[id] ?? 'boing', 'small', 1, 2 * x / this.stage.viewWidth - 1);
        if (first) {
          this.audio.effect('unveil', 'small');
          feedback.milestone();
        } else feedback.bought();
        this.hud.eggFound(id, first, x, y);
      },
      onPoke: () => {
        this.audio.effect('boing', 'tap', 0.9 + Math.random() * 0.3);
        feedback.bought();
      },
      onHover: (target) => this.hud.setHover(target),
    });
    this.world.drawerShift = this.hud.shop.drawer.shift;
    this.world.backgroundBuilds = !options.capture;
    this.hud.shop.tasting.onPick = (pick) => {
      this.world.recipe = this.settings.recipe = pick;
      saveSettings(this.store, this.settings);
      this.world.current?.flavor?.season(pick, this.settings.reduceMotion);
      this.audio.effect('shake', 'tap', pick.length === 2 ? 1.21 : 1.01);
    };
    this.flyIn = new FlyIn(options.uiRoot);
    this.flyIn.onCrumb = (last) => this.hud.popCounter(last ? 1 : 0.3);
    this.onFrame((dt) => this.flyIn.update(dt));
    feedback.connect({ sound: (name, rate) => this.audio.ui(name, rate) });
    this.menus = new Menus(options.uiRoot, {
      settings: this.settings,
      settingsChanged: () => {
        this.applySettings();
        saveSettings(this.store, this.settings);
      },
      setPaused: (paused) => this.setPaused(paused),
      showAchievements: () => this.hud.showAchievements(),
      closeOverlay: () => {
        if (this.world.inFinale && !this.hud.sheetOpen) {
          this.world.skipTransition();
          return true;
        }
        if (!this.hud.sheetOpen) return this.hud.shop.drawer.close();
        this.hud.closeDialog();
        return true;
      },
      exportSave: () => this.saves.exportText(),
      importSave: (text) => this.saves.importText(text),
      wipeSave: () => this.saves.wipe(),
      isWriteProtected: () => this.saves.isWriteProtected,
      canImport: () => this.saves.canImport,
      retryLoadSave: (choice) => this.retryLoadSave(choice),
      reload: () => location.reload(),
      unlockAudio: () => this.audio.unlock(),
      enterPhoto: () => this.photo.enter(),
    });
    this.photo = new PhotoMode(options.uiRoot, {
      canvas: options.canvas,
      camera: this.stage.camera,
      post: this.stage.post.params,
      canEnter: () => !this.attract && !this.paused && !this.menus.isOpen && !this.hud.sheetOpen && !this.world.inTransition && !options.uiRoot.classList.contains('is-cinematic'),
      begin: () => {
        this.hud.shop.drawer.close();
        this.photoSpeed = 0;
        this.cancelInput();
        return this.world.holdCamera();
      },
      end: (position, target) => this.world.releaseCamera(position, target),
      sights: () => sights(this.world.current!, this.sim.state.legacy.found),
      owned: () => this.sim.state.owned,
      showMachine: (unit, owned) => this.world.showMachine(unit, owned),
      hideMachine: () => this.world.hideMachine(),
      setSpeed: (speed) => (this.photoSpeed = speed),
      distanceAt: (x, y) => this.world.distanceAt(x, y),
      setViewShift: (shift) => (this.stage.viewShiftX = shift),
      viewShift: () => this.stage.viewShiftX,
      snapshot: () => {
        // Drawn and read in the same task, while the canvas still holds the picture.
        this.stage.render(this.world.studioTime ?? this.visualTime);
        return new Promise((resolve) => options.canvas.toBlob(resolve, 'image/png'));
      },
      fileName: () => photoFileName(this.sim.state.stage, new Date()),
      shutterSound: () => this.audio.ui('ui-shutter'),
    });
    this.wireSounds();

    options.canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || this.hold || this.paused || this.attract || this.photo.active) return;
      event.preventDefault();
      this.audio.unlock();
      this.world.click(event.clientX, event.clientY);
      this.hold = { pointer: event.pointerId, x: event.clientX, y: event.clientY, wait: HOLD_POP.firstDelay };
    });
    // Machines and hidden things answer to the pointer resting on them.
    options.canvas.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch' || this.photo.active) return;
      this.world.hover(event.clientX, event.clientY);
      this.hud.moveHover(event.clientX, event.clientY);
    });
    options.canvas.addEventListener('pointerleave', () => this.world.unhover());
    window.addEventListener('pointermove', (event) => {
      if (this.hold?.pointer !== event.pointerId) return;
      if (event.target !== options.canvas) {
        this.hold = null;
        return;
      }
      this.hold.x = event.clientX;
      this.hold.y = event.clientY;
    });
    for (const type of ['pointerup', 'pointercancel'] as const) {
      window.addEventListener(type, (event) => {
        if (this.hold?.pointer === event.pointerId) this.hold = null;
      });
    }
    window.addEventListener('blur', () => this.cancelInput());
    options.uiRoot.addEventListener('pointerdown', () => this.audio.unlock());

    for (const type of ['stage_broken', 'flavor_unlocked', 'upgrade_purchased', 'ending_reached'] as const) {
      this.bus.on(type, () => {
        // The final break is immediately followed by ending_reached. Writing
        // here would leave a backup past Earth but unable to start a new pot.
        if (type === 'stage_broken' && this.sim.state.stage === STAGES.length) return;
        if (!this.attract && !this.away) void this.saves.save();
      });
    }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.saveBeforeLeaving();
      else if (this.away) {
        this.away = false;
        this.audio.setPaused(this.paused);
        this.handleReturn();
      }
    });
    window.addEventListener('pagehide', () => {
      this.saveBeforeLeaving();
      this.stop();
      this.saves?.disable();
    });
  }

  /** Closing a background tab must not move the start of its absence forward to closing time. */
  saveBeforeLeaving(): void {
    if (this.away) return;
    this.away = true;
    this.audio.setPaused(true);
    this.cancelInput();
    // Loading and the idle title have no new play to save, even if the load itself paid a bonus.
    if (!this.attract) this.saves.saveForExit();
  }

  private onBreakBeat(beat: BreakBeat, stage: number): void {
    const audio = this.audio;
    if (beat === 'blast') feedback.heavy();
    if (beat === 'strain') {
      audio.effect('break-strain', 'large');
      this.hud.setSkipVisible(true);
    } else if (beat === 'silence') {
      audio.duck(true);
    } else if (beat === 'blast') {
      audio.duck(false);
      audio.effect('break-blast', 'epic');
      audio.effect('break-whoosh', 'large', 1 - 0.036 * stage);
    } else if (beat === 'pop') {
      audio.effect('break-seed', 'medium', [1, 1.122, 1.26, 1.498][stage]!, stage % 2 ? 0.26 : -0.26);
    } else {
      audio.effect('break-arrive', 'large');
      audio.setTrack(stage + 1 >= WORLD_MUSIC_STAGE ? 'world' : 'home');
      audio.setSpace(stage + 1);
      if (!this.sim.state.ended) this.hud.showSlate(stage + 1);
      this.hud.setSkipVisible(false);
    }
  }

  private onFinaleBeat(beat: FinaleBeat): void {
    const audio = this.audio;
    if (beat === 'moon-heat') audio.effect('moon-heat', 'large');
    else if (beat === 'moon-silence') audio.duck(true);
    else if (beat === 'moon-pop') {
      audio.duck(false);
      audio.effect('moon-pop', 'epic');
    } else if (beat === 'hand') audio.effect('hand-whoosh', 'large');
    else audio.effect('hand-grab', 'large');
  }

  private readyForFilm(): boolean {
    return !this.attract && !this.paused && !this.away && !this.photo.active && !this.hud.sheetOpen && !this.menus.isOpen;
  }

  /** A new pot starts from a clean page, so nothing from the old world lingers in memory. */
  private async restartRun(skin: number): Promise<void> {
    if (!this.sim.state.ended) return;
    if (await this.saves.restartRun(skin)) location.reload();
    else this.hud.restartFailed();
  }

  private wireSounds(): void {
    const { bus, audio } = this;
    bus.on('producer_purchased', ({ producer, owned, quantity, milestone }) => {
      if (milestone) feedback.milestone();
      else feedback.bought();
      audio.effect('buy', 'small', milestone ? 1.25 : 1);
      audio.effect('shovel');
      if (milestone) audio.effect('milestone', 'medium');
      else if (owned === quantity && producer > 0) audio.effect('unveil', 'medium');
    });
    bus.on('upgrade_purchased', () => {
      audio.effect('buy', 'small', 1.12);
      audio.effect('shovel');
    });
    bus.on('flavor_unlocked', () => {
      // New purchases go on the table automatically. Never charge for using the album.
      if (this.settings.recipe.length) {
        this.settings.recipe = [];
        this.hud.shop.tasting.restore([]);
        saveSettings(this.store, this.settings);
      }
      audio.effect('shake', 'medium');
      audio.effect('chime', 'medium');
    });
    bus.on('achievement_unlocked', () => audio.effect('achievement'));
    bus.on('hopper_spawned', () => audio.effect('boing'));
    bus.on('hopper_caught', () => audio.effect('catch', 'medium'));
    bus.on('cannon_fired', ({ result }) => {
      audio.setCharge(0, false);
      if (result === 'perfect') feedback.milestone();
      else feedback.heavy();
      if (result === 'overpressure') {
        audio.effect('cannon-oops', 'medium');
        return;
      }
      audio.effect('cannon-fire', 'large');
      audio.effect('pigeons');
      if (result === 'perfect') audio.effect('cannon-perfect', 'large');
    });
    bus.on('kernel_popped', () => {
      this.clickActivity = Math.min(1, this.clickActivity + 0.1);
    });
  }

  /** Loads settings and the save, if any, before the first frame. */
  async init(): Promise<LoadOutcome> {
    // Signs on machines and buildings are painted with this font when the scenes are built.
    const fonts = document.fonts.load('64px Kuaile', '爆米花').catch(() => undefined).then(() => performance.mark('boot:fonts'));
    this.store = this.capture ? memoryStore() : await openStore();
    Object.assign(this.settings, await loadSettings(this.store, this.settings));
    this.autoTier = initialTier(this.stage.gpuName());
    this.qualityChoice = this.settings.quality;
    if (!this.fixedQuality && !this.capture) {
      this.stage.setQuality(this.settings.quality === 'auto' ? this.autoTier : this.settings.quality);
    }
    this.applySettings();
    this.saves = new SaveManager(this.sim, this.store);
    this.wireSaveStatus();
    const saved = this.saves.load();
    this.stage.requestEffects();
    const [outcome] = await Promise.all([saved, fonts]);
    this.currentOutcome = outcome;
    this.updateSaveStatus();
    performance.mark('boot:save');
    await this.syncPresentationToState();
    performance.mark('boot:scene');
    // Warming up front keeps the first click from stalling on shader or buffer work. The driver
    // compiles in parallel while the loading screen keeps moving; drawing first would block on it.
    this.stage.requestCompile(this.stage.scene);
    await new Promise<void>((resolve) => {
      const started = performance.now();
      const poll = (): void => {
        if (this.stage.programsReady() || performance.now() - started > COMPILE_WAIT_MS) resolve();
        else setTimeout(poll, 16);
      };
      poll();
    });
    performance.mark('boot:compile');
    this.stage.preload(this.stage.scene);
    performance.mark('boot:preload');
    // The first draw uses painted reflections. Let the driver finish the room
    // integration passes in the background, without making the title wait.
    this.stage.requestProbe();
    return outcome;
  }

  private wireSaveStatus(): void {
    if (this.capture) return;
    if (this.store.persistent === false) {
      this.saves.onSave = undefined;
      this.menus.setSaveStatus('temporary');
    } else {
      this.saves.onSave = (saved) => this.menus.setSaveStatus(saved ? (this.saves.isWriteProtected ? 'protected' : 'ok') : 'failed');
    }
  }

  private updateSaveStatus(): void {
    if (this.capture) return;
    if (this.store.persistent === false) this.menus.setSaveStatus('temporary');
    else if (this.saves.isWriteProtected) this.menus.setSaveStatus('protected');
    else this.menus.setSaveStatus('ok');
  }

  private hasProgress(): boolean {
    return this.sim.state.stats.clicks > 0 || this.sim.state.totalEarned > 0;
  }

  private async syncPresentationToState(): Promise<void> {
    const { flavors, legacy } = this.sim.state;
    const pick = recipeFrom(this.settings.recipe, Math.max(flavors, legacy.flavorAlbum));
    this.world.recipe = this.settings.recipe = pick;
    this.hud.shop.tasting.update(flavors, legacy.flavorAlbum);
    this.hud.shop.tasting.restore(pick);
    await this.world.syncToSave();
    this.audio.setTrack(this.sim.state.stage >= WORLD_MUSIC_STAGE ? 'world' : 'home');
    this.audio.setSpace(this.sim.state.stage);
  }

  /** Re-attempts loading the saved game (including reopening the primary store if unavailable). */
  async retryLoadSave(choice?: SaveConflict): Promise<RetryOutcome> {
    const store = this.store.primaryUnavailable ? await openStore() : this.store;
    const outcome = await this.saves.retryLoad(Date.now(), store, choice);
    if (outcome.writeProtected && outcome.status !== 'corrupted') {
      if (outcome.status !== 'conflict') this.currentOutcome = outcome;
      return outcome;
    }
    if (store !== this.store) {
      this.store = store;
      this.wireSaveStatus();
    }
    this.currentOutcome = outcome;
    if (outcome.writeProtected) {
      this.updateSaveStatus();
      return outcome;
    }
    if (outcome.source !== 'new') {
      this.receipt = null;
      await this.syncPresentationToState();
    }
    this.updateSaveStatus();
    this.menus.refreshTitle(this.hasProgress());
    return outcome;
  }

  /** Explicit user authorization to replace confirmed damage. */
  authorizeOverwrite(): void {
    this.saves.authorizeOverwrite();
    this.updateSaveStatus();
  }

  private showSaveProtectionDialog(outcome: LoadOutcome): void {
    this.saveIssueShown = true;
    const retryAction = {
      label: '重新读取',
      action: 'retry-save',
      className: outcome.status === 'read-failed' ? 'btn' : 'btn is-glass',
      onPress: async (setNote: (text: string) => void, setBusy: (busy: boolean) => void) => {
        setBusy(true);
        setNote('正在重新读取存档…');
        const next = await this.retryLoadSave();
        setBusy(false);
        if (next.status === 'conflict') {
          this.hud.closeDialog();
          this.menus.showSaveConflict(!this.attract, next);
        } else if (!next.writeProtected) {
          this.hud.closeDialog();
          if (!this.attract) this.showNormalOutcomeNotice(next);
        } else {
          this.showSaveProtectionDialog(next);
        }
      },
    };
    const keepProtectedAction = {
      label: '暂不覆盖',
      action: 'play-protected',
      className: 'btn is-glass',
      onPress: () => this.hud.closeDialog(),
    };
    const confirmOverwriteAction = {
      label: '确认开启新存档',
      action: 'confirm-overwrite',
      className: outcome.status === 'corrupted' ? 'btn' : 'btn is-glass',
      onPress: () => {
        this.authorizeOverwrite();
        this.hud.closeDialog();
      },
    };

    if (outcome.status !== 'corrupted') {
      const body = outcome.status === 'incompatible' ? retryMessage(outcome)
        : '无法确认原存档，已暂停自动保存和清空。可以重试，或暂时游玩并下载当前进度。';
      this.hud.showSaveIssue('存档读取失败', body, [retryAction, keepProtectedAction]);
      return;
    }

    this.hud.showSaveIssue(
      '存档出了点状况',
      '存档已损坏且没有可用备份。为防误覆盖，已暂停自动保存；你可以重新读取、导入备份，或确认开启新存档。',
      this.store.persistent === false
        ? [retryAction, keepProtectedAction]
        : [confirmOverwriteAction, retryAction, keepProtectedAction],
    );
  }

  private showNormalOutcomeNotice(outcome: LoadOutcome): void {
    if (outcome.migrated) {
      this.hud.showNotice('配方大改版', '这一版的数值全部重做，这一锅要从头开始。成就、口味图鉴和再来一锅的记录都还在。');
    } else if (outcome.converted) {
      this.hud.showNotice('升级改版', conversionText(outcome.converted, outcome.offline?.gained ?? 0));
    } else if (outcome.offline) {
      this.hud.showOffline(outcome.offline.seconds, outcome.offline.gained);
    } else if (outcome.status === 'recovered' && outcome.recovered) {
      this.hud.showNotice('存档出了点状况', '最新存档已损坏，已从备份恢复。');
    }
  }

  /** A hidden migration notice must never take focus or Escape from the title. */
  private startPlaying(outcome: LoadOutcome): void {
    const active = this.currentOutcome ?? outcome;
    this.attract = false;
    this.world.attract = false;
    this.hud.setHidden(false);
    if (active.writeProtected && this.saves.isWriteProtected) {
      if (!this.saveIssueShown && this.store.persistent !== false) {
        this.showSaveProtectionDialog(active);
      }
      return;
    }
    this.showNormalOutcomeNotice(active);
  }

  applySettings(): void {
    const s = this.settings;
    this.audio.levels.master = s.master;
    this.audio.levels.music = s.music;
    this.audio.levels.effects = s.effects;
    this.audio.levels.ui = s.ui;
    feedback.setHaptics(s.haptics);
    setMotion(document.documentElement, s.reduceMotion);
    this.audio.applyLevels();
    this.impact.prefs.screenShake = s.screenShake;
    this.impact.prefs.reduceMotion = s.reduceMotion;
    this.impact.prefs.flash = s.reduceMotion ? 0.35 : 1;
    this.world.showSpeed = s.showSpeed;
    this.world.reduceMotion = s.reduceMotion;
    if (!this.fixedQuality && this.qualityChoice !== s.quality) {
      this.qualityChoice = s.quality;
      this.perfFrames = this.perfSum = this.slowWindows = this.smoothWindows = 0;
      this.raiseAfter = RAISE_AFTER_WINDOWS;
      this.probing = false;
      this.setTier(s.quality === 'auto' ? this.autoTier : s.quality);
    }
  }

  private setTier(tier: QualityTier): void {
    if (tier === this.stage.quality.tier && this.stage.dynamicScale === 1) return;
    this.stage.setQuality(tier);
    this.world.qualityChanged();
    this.pausedFrames = 0;
  }

  resize(): void {
    this.stage.resize();
    this.photo.resize();
    this.pausedFrames = 0;
  }

  /** Shows the title over the idling world and waits for the player. */
  async showTitle(outcome: LoadOutcome): Promise<void> {
    this.world.attract = true;
    this.world.snapInset(this.titleInset);
    const waiting = this.menus.showTitle(this.uiRoot, this.hasProgress());
    if (!this.capture) this.audio.prefetch();
    if (outcome.writeProtected && this.saves.isWriteProtected) {
      this.showSaveProtectionDialog(outcome);
    }
    await waiting;
    this.startPlaying(outcome);
  }

  startImmediately(outcome: LoadOutcome): void {
    this.menus.startImmediately();
    this.startPlaying(outcome);
  }

  private get titleInset(): number {
    return this.stage.viewHeight >= this.stage.viewWidth ? 0 : TITLE_INSET;
  }

  private cancelInput(): void {
    this.hold = null;
    this.hud.gauge.cancel();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.hud.shop.drawer.close();
    if (paused) this.cancelInput();
    this.audio.setPaused(paused || this.away);
    this.lastTimestamp = 0;
    if (paused && !this.attract && !this.away) void this.saves.save();
  }

  /** Time spent with the tab hidden or the machine asleep counts as being away. */
  private handleReturn(): void {
    const report = this.attract ? null : this.saves.resume(Date.now(), this.lastActive);
    if (report) {
      // An offline payout may have already started a breakout. Return its
      // camera and make the welcome-back dialog reachable before drawing.
      this.photo.exit();
      // Avoid two modal sheets claiming the keyboard at once. The balance
      // has already changed. Only the receipt waits for a free screen.
      this.receipt = this.receipt
        ? { seconds: this.receipt.seconds + report.seconds, gained: this.receipt.gained + report.gained }
        : report;
      this.showReceipt();
    }
    this.lastTimestamp = 0;
    this.stepper.reset();
  }

  private showReceipt(): void {
    if (!this.receipt || !this.readyForFilm()) return;
    this.hud.showOffline(this.receipt.seconds, this.receipt.gained);
    this.receipt = null;
  }

  onFrame(listener: (deltaSeconds: number) => void): void {
    this.frameListeners.push(listener);
  }

  start(): void {
    if (this.capture) {
      this.frame(0);
      return;
    }
    this.running = true;
    requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
  }

  /** Runs one presentation frame. Capture mode calls this directly with a fixed delta. */
  frame(deltaSeconds: number): void {
    const startedAt = performance.now();
    // Photo mode holds the economy; the scene goes on moving only if the player asks for it.
    const photo = this.photo.active;
    // A DPR change may not dispatch resize. Fit the new lens before exposing the still.
    if (photo && this.stage.needsResize()) this.resize();
    const delta = this.paused || photo ? 0 : Math.min(deltaSeconds, MAX_FRAME_SECONDS);
    const viewDelta = photo && !this.paused ? Math.min(deltaSeconds, MAX_FRAME_SECONDS) * this.photoSpeed : delta;
    if (!this.attract) {
      this.stepper.advance(delta, (step) => {
        this.sim.step(step);
        this.simSteps += 1;
      });
      this.saves?.tick(delta);
      if (delta > 0) this.lastActive = Date.now();
      this.stepHold(delta);
    }

    const studio = this.world.studioTime !== undefined;
    const visualDelta = studio ? viewDelta : viewDelta * this.impact.timeScale(viewDelta);
    if (!studio) {
      this.impact.update(viewDelta);
      this.visualTime += visualDelta;
      // Sprites read the shared clock while spawning, so it must advance first.
      this.stage.setTime(this.visualTime);
    }
    if (this.receipt) this.showReceipt();
    this.world.uiInset = this.attract ? this.titleInset : this.hud.shopInset;
    this.world.update(visualDelta);
    // Do not replace a return receipt, storage warning or migration notice.
    if (this.creditsDue && this.readyForFilm()) {
      this.creditsDue = false;
      this.hud.showCredits();
    }
    this.hud.setHidden(this.attract);
    this.hud.update(delta, this.world.pendingGain);
    this.clickActivity = Math.max(0, this.clickActivity - delta * 0.12);
    this.audio.update(showIntensity(this.sim.perSecond), this.clickActivity);
    this.photo.update();
    // A paused world does not change, so the last picture stays on screen and the GPU rests.
    // A resize clears the canvas, so that still gets one new frame.
    if (!this.paused || this.pausedFrames < 1 || this.stage.needsResize()) this.stage.render(this.world.studioTime ?? this.visualTime);
    this.pausedFrames = this.paused ? this.pausedFrames + 1 : 0;
    this.lastFrameCpuMs = performance.now() - startedAt;
    for (const listener of this.frameListeners) listener(delta);
  }

  /** Holding the mouse down keeps popping, so nobody has to hammer the button. */
  private stepHold(delta: number): void {
    const hold = this.hold;
    if (!hold || this.paused) return;
    hold.wait -= delta;
    while (hold.wait <= 0) {
      hold.wait += 1 / this.sim.derived.holdRate;
      this.world.click(hold.x, hold.y, false);
    }
  }

  /** Resolution recovers first, then a sustained smooth spell earns one tier. */
  private watchPerformance(seconds: number): void {
    if (this.settings.quality !== 'auto' || this.fixedQuality || this.paused || this.photo.active) return;
    this.perfSum += Math.min(seconds, 0.1);
    this.perfFrames += 1;
    if (this.perfFrames < PERF_WINDOW_FRAMES) return;
    const average = this.perfSum / this.perfFrames;
    this.perfSum = 0;
    this.perfFrames = 0;
    this.slowWindows = average > SLOW_FRAME_SECONDS ? this.slowWindows + 1 : 0;
    this.smoothWindows = average < SMOOTH_FRAME_SECONDS ? this.smoothWindows + 1 : 0;
    const step = DYNAMIC_SCALES.indexOf(this.stage.dynamicScale);
    const index = TIER_ORDER.indexOf(this.stage.quality.tier);
    if (this.slowWindows >= SLOW_WINDOWS_TO_DROP) {
      this.slowWindows = 0;
      this.smoothWindows = 0;
      if (this.probing) this.raiseAfter = Math.min(MAX_RAISE_WINDOWS, this.raiseAfter * 2);
      this.probing = false;
      if (step >= 0 && step < DYNAMIC_SCALES.length - 1) {
        this.stage.setDynamicScale(DYNAMIC_SCALES[step + 1]!);
      } else if (index > 0) {
        this.setTier(TIER_ORDER[index - 1]!);
      }
    } else if (this.smoothWindows >= this.raiseAfter && step > 0 && !this.world.inTransition) {
      this.smoothWindows = 0;
      this.probing = true;
      this.stage.setDynamicScale(DYNAMIC_SCALES[step - 1]!);
    } else if (step === 0 && this.smoothWindows >= TIER_RECOVERY_WINDOWS + this.raiseAfter && !this.world.inTransition) {
      this.smoothWindows = 0;
      this.probing = index < TIER_ORDER.indexOf(this.autoTier);
      if (this.probing) this.setTier(TIER_ORDER[index + 1]!);
      else this.raiseAfter = RAISE_AFTER_WINDOWS;
    }
  }

  private readonly tick = (timestamp: number): void => {
    if (!this.running) return;
    if (this.photo.canRest && !this.away && !this.stage.needsResize()) {
      this.lastTimestamp = timestamp;
      requestAnimationFrame(this.tick);
      return;
    }
    if (this.away || (this.paused && this.pausedFrames > 0 && !this.stage.needsResize())) {
      // The menu animates in CSS. A paused diorama needs no scene traversal,
      // shadow update, income refresh or audio scheduling between resizes.
      requestAnimationFrame(this.tick);
      return;
    }
    const delta = this.lastTimestamp === 0 ? 0 : (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    if (delta > SLEEP_GAP_SECONDS) this.handleReturn();
    else if (delta > 0) this.watchPerformance(delta);
    this.frame(delta > SLEEP_GAP_SECONDS ? 0 : delta);
    requestAnimationFrame(this.tick);
  };
}
