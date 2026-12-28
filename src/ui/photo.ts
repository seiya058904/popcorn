import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MILESTONES, PRODUCERS_IN_ORDER } from '../content/producers.ts';
import type { PostParams } from '../render/core/pipeline.ts';
import { sightFov, type Sight } from '../render/sights.ts';
import { el, setClass, setPresentation } from './dom.ts';
import { feedback } from './feedback.ts';
import { ICONS, UNIT_ICONS } from './icons.ts';
import { motionPrefs } from './motion.ts';
import { pressable } from './press.ts';
import { Segmented } from './segmented.ts';

export interface PhotoHost {
  readonly canvas: HTMLCanvasElement;
  readonly camera: THREE.PerspectiveCamera;
  readonly post: PostParams;
  /** Whether photo mode may open now: playing, with nothing else on screen. */
  canEnter(): boolean;
  /** Freezes the economy and hands the camera over; says where it was looking and from how far. */
  begin(): { target: THREE.Vector3; distance: number };
  /** Gives the camera back, to glide home from where photo mode left it. */
  end(position: THREE.Vector3, target: THREE.Vector3): void;
  /** Keep the scene moving while the economy is frozen, or hold it still. */
  setSpeed(speed: number): void;
  sights(): Sight[];
  owned(): readonly number[];
  showMachine(unit: number, owned: number): { target: THREE.Vector3; distance: number };
  hideMachine(): void;
  /** How far away the thing under this point on screen is; null over nothing in particular. */
  distanceAt(clientX: number, clientY: number): number | null;
  /** Shifts the picture sideways, as the game does to keep clear of the shop. */
  setViewShift(shift: number): void;
  viewShift(): number;
  /** Renders the picture now, without the interface, as a PNG. */
  snapshot(): Promise<Blob | null>;
  /** popcorn-<scene>-<date>.png */
  fileName(): string;
  shutterSound(): void;
}

const SCENE_FILES = ['stove', 'kitchen', 'cinema', 'town', 'earth'];

/** popcorn-<scene>-<yyyymmdd>-<hhmmss>.png, in local time. */
export function photoFileName(stage: number, at: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  const day = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}`;
  const time = `${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
  return `popcorn-${SCENE_FILES[Math.max(0, Math.min(stage, SCENE_FILES.length - 1))]}-${day}-${time}.png`;
}

/** Warm, cool and black and white, applied over the scene's own grading. */
const FILTERS = ['原片', '暖', '冷', '黑白'];
const EXPOSURE_STOPS = 1.5;
const SPEEDS = [0, 1, 0.25];
const MOTION_LABELS = ['定格', '播放', '慢放'];
const TRIMS = ['原装', '铜章', '勋章', '银装', '玫瑰金', '金装'];
const SCENE_HINT = '拖动环绕 · 滚轮缩放 · 右键或 Shift 拖动平移 · 点一下对焦 · H 隐藏工具栏 · Esc 退出';
const STUDIO_HINT = '点机器开工 · 拖动环绕 · 滚轮缩放 · H 隐藏工具栏 · Esc 退出';

interface SavedLook {
  exposure: number;
  saturation: number;
  contrast: number;
  shadowTint: THREE.Color;
  highlightTint: THREE.Color;
  focusDistance: number;
  focusRange: number;
  tilt: THREE.Vector3;
}

/**
 * Photo mode: the economy stops, the interface steps aside for one glass toolbar, and the camera is
 * the player's to turn, zoom and pan within the scene. A tap focuses on what is under it; the shutter
 * saves the picture as a PNG.
 */
export class PhotoMode {
  private readonly root: HTMLElement;
  private readonly host: PhotoHost;
  private readonly bar: HTMLElement;
  private readonly flash: HTMLElement;
  private readonly filters: Segmented;
  private readonly tiltButton: HTMLButtonElement;
  private readonly motionButton: HTMLButtonElement;
  private readonly exposureInput: HTMLInputElement;
  private readonly hint: HTMLElement;
  private readonly locations: HTMLSelectElement;
  private panorama: { eye: THREE.Vector3; target: THREE.Vector3; fov: number; focus: number; range: number } | null = null;
  private view: Sight | null = null;
  private sceneFov = 0;
  private sceneAspect = 1;
  private readonly display: HTMLButtonElement;
  private readonly rotation: HTMLButtonElement;
  private readonly model: HTMLSelectElement;
  private readonly trim: HTMLSelectElement;
  private readonly icon: HTMLElement;
  private sceneShot: {
    position: THREE.Vector3; target: THREE.Vector3; home: THREE.Vector3;
    reach: number; speed: number; look: SavedLook; focus: number; range: number; fov: number;
  } | null = null;
  private controls: OrbitControls | null = null;
  private saved: SavedLook | null = null;
  private home = new THREE.Vector3();
  private reach = 1;
  private filter = 0;
  private stops = 0;
  private tilt = false;
  private speed = 0;
  private hidden = false;
  private shooting = false;
  private down: { x: number; y: number } | null = null;
  private lastUpdate = 0;
  private redraw = true;
  active = false;

  constructor(root: HTMLElement, host: PhotoHost) {
    this.root = root;
    this.host = host;
    this.flash = el('div', 'photo-flash', root);
    // Viewfinder marks in the corners and the middle: part of the interface, never of the picture.
    el('div', 'photo-frame', root).setAttribute('aria-hidden', 'true');
    const studio = el('div', 'photo-studio', root);
    studio.setAttribute('role', 'group');
    studio.setAttribute('aria-label', '取景与展台');
    this.locations = el('select', 'photo-locations', studio);
    this.locations.setAttribute('aria-label', '取景位置');
    this.locations.addEventListener('change', () => this.chooseSight());
    this.display = el('button', 'studio-toggle', studio);
    this.display.dataset.action = 'photo-studio';
    this.icon = el('span', 'studio-icon', this.display);
    el('span', '', this.display, '机器展台');
    pressable(this.display, {
      scale: 0.96,
      action: () => this.sceneShot ? this.leaveStudio() : this.enterStudio(),
    });
    const labels = el('div', 'studio-strip', studio);
    const arrow = (delta: number): void => {
      const button = el('button', 'studio-arrow', labels);
      button.setAttribute('aria-label', delta < 0 ? '上一台' : '下一台');
      pressable(button, {
        action: () => {
          const n = this.model.length;
          this.model.selectedIndex = (this.model.selectedIndex + delta + n) % n;
          this.chooseModel();
        },
      });
    };
    arrow(-1);
    this.model = el('select', 'studio-model', labels);
    this.model.setAttribute('aria-label', '已购机器');
    this.model.addEventListener('change', () => this.chooseModel());
    arrow(1);
    this.trim = el('select', 'studio-trim', labels);
    this.trim.setAttribute('aria-label', '已解锁款式');
    this.trim.addEventListener('change', () => this.chooseTrim());
    this.rotation = el('button', 'studio-rotate', labels, '环绕');
    this.rotation.dataset.action = 'photo-orbit';
    pressable(this.rotation, {
      scale: 0.95,
      action: () => this.setOrbit(!this.controls?.autoRotate),
    });
    this.bar = el('div', 'photo-bar glass', root);
    this.bar.setAttribute('role', 'toolbar');
    this.bar.setAttribute('aria-label', '拍照模式');

    const exit = el('button', 'photo-tool photo-exit', this.bar, '退出');
    exit.dataset.action = 'photo-exit';
    pressable(exit, { scale: 0.94, action: () => this.exit() });

    this.filters = new Segmented(this.bar, 'is-small photo-filters', FILTERS, (index) => {
      this.filter = index;
      this.applyLook();
    });

    const exposure = el('label', 'photo-exposure', this.bar);
    el('span', '', exposure, '曝光');
    this.exposureInput = el('input', 'photo-slider', exposure);
    this.exposureInput.type = 'range';
    this.exposureInput.min = '-100';
    this.exposureInput.max = '100';
    this.exposureInput.value = '0';
    this.exposureInput.setAttribute('aria-label', '曝光');
    this.exposureInput.addEventListener('input', () => {
      this.stops = (Number(this.exposureInput.value) / 100) * EXPOSURE_STOPS;
      this.applyLook();
    });

    this.tiltButton = el('button', 'photo-tool', this.bar, '移轴');
    this.tiltButton.dataset.action = 'photo-tilt';
    pressable(this.tiltButton, {
      scale: 0.94,
      action: () => {
        this.tilt = !this.tilt;
        feedback.toggle(this.tilt);
        this.applyLook();
      },
    });

    this.motionButton = el('button', 'photo-tool photo-motion', this.bar, MOTION_LABELS[0]);
    this.motionButton.dataset.action = 'photo-motion';
    pressable(this.motionButton, {
      scale: 0.94,
      action: () => {
        this.speed = (this.speed + 1) % SPEEDS.length;
        feedback.toggle(this.speed !== 0);
        this.syncButtons();
      },
    });

    const shutter = el('button', 'photo-shutter', this.bar);
    shutter.dataset.action = 'photo-shoot';
    shutter.setAttribute('aria-label', '拍照');
    pressable(shutter, { scale: 0.9, action: () => void this.shoot() });

    this.hint = el('div', 'photo-hint', root, SCENE_HINT);

    // Ahead of the menus and the cannon gauge, so their keys do nothing while the camera is ours.
    window.addEventListener('keydown', (event) => this.onKey(event), { capture: true });
    host.canvas.addEventListener('pointerdown', (event) => {
      if (!this.active) return;
      this.down = event.button === 0 && event.isPrimary ? { x: event.clientX, y: event.clientY } : null;
      if (this.sceneShot && this.controls?.autoRotate) this.setOrbit(false);
    });
    host.canvas.addEventListener('pointerup', (event) => {
      const down = this.down;
      this.down = null;
      // A tap, not a drag: focus on what is under it.
      if (!this.active || !down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) return;
      const distance = this.host.distanceAt(event.clientX, event.clientY);
      if (distance === null) return;
      this.redraw = true;
      this.host.post.focusDistance = distance;
      feedback.select();
      this.showFocus(event.clientX, event.clientY);
    });
  }

  private look(): SavedLook {
    const p = this.host.post;
    return {
      exposure: p.exposure,
      saturation: p.saturation,
      contrast: p.contrast,
      shadowTint: p.shadowTint.clone(),
      highlightTint: p.highlightTint.clone(),
      focusDistance: p.focusDistance,
      focusRange: p.focusRange,
      tilt: p.tilt.clone(),
    };
  }

  enter(): void {
    if (this.active || !this.host.canEnter()) return;
    this.active = true;
    const { target, distance } = this.host.begin();
    this.sceneFov = this.host.camera.fov;
    this.sceneAspect = this.host.camera.aspect;
    this.saved = this.look();
    this.tilt = this.saved.tilt.x > 0.05;
    this.filter = 0;
    this.stops = 0;
    this.speed = 0;
    this.hidden = false;
    this.filters.select(0, false);
    this.exposureInput.value = '0';
    this.locations.replaceChildren(new Option('场景全景', '0'));
    for (const view of this.host.sights()) this.locations.add(new Option(view.title, String(this.locations.length)));
    this.frame(target, distance);
    setPresentation(this.root, 'photo', true);
    this.syncButtons();
    feedback.open();
    this.applyLook();
  }

  private frame(target: THREE.Vector3, distance: number): void {
    this.redraw = true;
    this.controls?.dispose();
    this.home.copy(target);
    this.reach = distance;
    const controls = new OrbitControls(this.host.camera, this.host.canvas);
    controls.target.copy(target);
    // Without reduced motion the camera coasts to a stop; with it, it stops where it is let go.
    controls.enableDamping = !motionPrefs.reduced;
    controls.dampingFactor = 0.09;
    controls.screenSpacePanning = true;
    // Slower than the default turn, for framing a picture rather than spinning the scene.
    controls.rotateSpeed = 0.55;
    controls.minDistance = distance * 0.25;
    controls.maxDistance = distance * (this.sceneShot ? 1.21 : 1.6);
    controls.autoRotateSpeed = 2.1;
    // Never under the floor, never straight down.
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = Math.PI * 0.48;
    this.controls = controls;
    controls.addEventListener('change', () => this.keepInScene());
    controls.update();
    this.lastUpdate = performance.now();
  }

  private chooseSight(): void {
    const { camera, post } = this.host;
    const view = this.host.sights()[this.locations.selectedIndex - 1];
    if (!this.view) {
      this.panorama = {
        eye: camera.position.clone(), target: this.controls!.target.clone(), fov: camera.fov,
        focus: post.focusDistance, range: post.focusRange,
      };
    }
    this.view = view ?? null;
    if (!view) {
      const old = this.panorama!;
      camera.position.copy(old.eye);
      camera.fov = old.fov;
      post.focusDistance = old.focus;
      post.focusRange = old.range;
      this.frame(old.target, camera.position.distanceTo(old.target));
      this.panorama = null;
    } else {
      const target = new THREE.Vector3(...view.at);
      camera.position.set(...view.eye);
      camera.fov = sightFov(view, camera.aspect);
      post.focusDistance = camera.position.distanceTo(target);
      post.focusRange = Math.max(1.4, post.focusDistance * 0.34);
      this.frame(target, post.focusDistance);
    }
    this.host.setViewShift(0);
    camera.updateProjectionMatrix();
    feedback.select();
  }

  private enterStudio(): void {
    this.sceneShot = {
      position: this.host.camera.position.clone(), target: this.controls!.target.clone(),
      home: this.home.clone(), reach: this.reach, speed: this.speed, look: this.saved!,
      focus: this.host.post.focusDistance, range: this.host.post.focusRange, fov: this.host.camera.fov,
    };
    this.model.replaceChildren();
    const owned = this.host.owned();
    for (const producer of PRODUCERS_IN_ORDER) {
      if (owned[producer.id]! > 0) this.model.add(new Option(producer.name, String(producer.id)));
    }
    // The first pan can sit for a portrait before the player has bought anything.
    if (this.model.length === 0) this.model.add(new Option('小奶锅 · 预览', '0'));
    this.model.disabled = this.model.length === 1;
    this.model.parentElement!.querySelectorAll('button.studio-arrow').forEach((node) => {
      (node as HTMLButtonElement).disabled = this.model.disabled;
    });
    this.model.selectedIndex = this.model.length - 1;
    this.speed = motionPrefs.reduced ? 0 : 1;
    this.chooseModel();
    this.saved = this.look();
    this.syncButtons();
    this.applyLook();
  }

  private leaveStudio(): void {
    const shot = this.sceneShot!;
    this.sceneShot = null;
    this.host.hideMachine();
    this.host.camera.position.copy(shot.position);
    this.host.camera.fov = shot.fov;
    this.host.camera.updateProjectionMatrix();
    this.frame(shot.target, shot.reach);
    this.home.copy(shot.home);
    this.host.post.focusDistance = shot.focus;
    this.host.post.focusRange = shot.range;
    this.speed = shot.speed;
    this.saved = shot.look;
    this.syncButtons();
    this.applyLook();
  }

  private chooseModel(): void {
    const unit = Number(this.model.value);
    const owned = this.host.owned()[unit]!;
    this.icon.innerHTML = UNIT_ICONS[unit]!;
    this.trim.replaceChildren(new Option(TRIMS[0], '1'));
    for (const { at } of MILESTONES) {
      if (owned >= at) this.trim.add(new Option(`${at} · ${TRIMS[this.trim.length]}`, String(at)));
    }
    this.trim.selectedIndex = this.trim.length - 1;
    this.trim.disabled = this.trim.length === 1;
    const spin = this.controls?.autoRotate ?? false;
    const { target, distance } = this.host.showMachine(unit, Number(this.trim.value));
    this.frame(target, distance);
    this.setOrbit(spin);
  }

  private chooseTrim(): void {
    this.redraw = true;
    // Comparing trims keeps the precise viewing angle, focus and zoom.
    const { camera, post } = this.host;
    const { focusDistance } = post;
    const position = camera.position.clone();
    this.host.showMachine(Number(this.model.value), Number(this.trim.value));
    camera.position.copy(position);
    camera.lookAt(this.controls!.target);
    post.focusDistance = focusDistance;
    feedback.select();
  }

  private setOrbit(enabled: boolean): void {
    this.redraw = true;
    if (this.controls) this.controls.autoRotate = enabled;
    setClass(this.rotation, 'is-on', enabled);
    this.rotation.setAttribute('aria-pressed', String(enabled));
  }

  exit(): void {
    if (!this.active) return;
    if (this.sceneShot) this.leaveStudio();
    this.down = null;
    this.active = false;
    const controls = this.controls!;
    this.restoreLook();
    // Start the glide from the panorama. A direct flight back from the front
    // row or from the moon would pass through the audience or the planet.
    const old = this.panorama;
    if (old) this.host.camera.fov = old.fov;
    this.host.end(old?.eye ?? this.host.camera.position.clone(), old?.target ?? controls.target.clone());
    this.panorama = null;
    this.view = null;
    controls.dispose();
    this.controls = null;
    setPresentation(this.root, 'photo', false);
    setClass(this.root, 'is-photo-bare', false);
    feedback.close();
  }

  toggle(): void {
    if (this.active) this.exit();
    else this.enter();
  }

  /** The resize handler has already cleared the framebuffer. Unfreeze one frame,
   * even if the new dimensions were consumed before the next animation tick. */
  resize(): void {
    if (this.active) this.redraw = true;
  }

  /** Frozen shots can keep the last frame once orbit damping and the shop shift have settled. */
  get canRest(): boolean {
    return this.active && this.speed === 0 && !this.controls?.autoRotate && !this.redraw && this.host.viewShift() === 0;
  }

  /** Every frame while open: the camera's own easing, and the picture centered again. */
  update(): void {
    if (!this.active || !this.controls) return;
    this.redraw = false;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;
    this.controls.update(dt);
    const camera = this.host.camera;
    if (!this.sceneShot) {
      if (this.view) camera.fov = sightFov(this.view, camera.aspect);
      else {
        // Preserve the shorter edge when rotating a free composition.
        const fit = Math.min(1, this.sceneAspect) / Math.max(0.32, Math.min(1, camera.aspect));
        camera.fov = fit === 1 ? this.sceneFov : 360 / Math.PI * Math.atan(Math.tan(this.sceneFov * Math.PI / 360) * fit);
      }
    }
    camera.near = Math.max(0.05, camera.position.distanceTo(this.controls.target) * 0.03);
    // The shop is gone, so the picture no longer needs to sit off to one side.
    const shift = this.host.viewShift();
    this.host.setViewShift(Math.abs(shift) < 1e-3 ? 0 : shift * Math.exp(-dt * 6));
    camera.updateProjectionMatrix();
  }

  private keepInScene(): void {
    this.redraw = true;
    const controls = this.controls;
    if (!controls) return;
    // Panning stays within reach of where the shot was aimed, and never sinks below it.
    const offset = controls.target.clone().sub(this.home);
    if (this.sceneShot || this.view) this.host.post.focusDistance = this.host.camera.position.distanceTo(controls.target);
    const limit = this.reach * (this.sceneShot ? 0.15 : 0.6);
    if (offset.length() > limit) {
      const back = offset.setLength(limit).add(this.home).sub(controls.target);
      controls.target.add(back);
      this.host.camera.position.add(back);
    }
    const low = this.home.y - this.reach * 0.1;
    if (controls.target.y < low) {
      const rise = low - controls.target.y;
      controls.target.y += rise;
      this.host.camera.position.y += rise;
    }
  }

  private applyLook(): void {
    this.redraw = true;
    const base = this.saved;
    if (!base) return;
    const p = this.host.post;
    p.exposure = base.exposure * Math.pow(2, this.stops);
    p.saturation = base.saturation;
    p.contrast = base.contrast;
    p.shadowTint.copy(base.shadowTint);
    p.highlightTint.copy(base.highlightTint);
    switch (this.filter) {
      case 1:
        p.highlightTint.multiply(new THREE.Color(1.07, 1.0, 0.86));
        p.shadowTint.multiply(new THREE.Color(1.04, 0.98, 0.9));
        p.saturation *= 1.05;
        break;
      case 2:
        p.highlightTint.multiply(new THREE.Color(0.9, 0.98, 1.08));
        p.shadowTint.multiply(new THREE.Color(0.88, 0.96, 1.1));
        p.saturation *= 0.95;
        break;
      case 3:
        // Black and white on a faintly warm paper, a touch more contrast.
        p.saturation = 0;
        p.highlightTint.setRGB(1.03, 1.0, 0.95);
        p.shadowTint.setRGB(1.0, 0.98, 0.96);
        p.contrast *= 1.08;
        break;
    }
    // The miniature look: a narrow band in focus, everything above and below it soft.
    if (this.tilt) p.tilt.set(Math.max(0.85, base.tilt.x), 0.5, 0.16);
    else p.tilt.set(0, base.tilt.y, base.tilt.z);
    setClass(this.tiltButton, 'is-on', this.tilt);
    this.tiltButton.setAttribute('aria-pressed', String(this.tilt));
  }

  private restoreLook(): void {
    const base = this.saved;
    if (!base) return;
    const p = this.host.post;
    p.exposure = base.exposure;
    p.saturation = base.saturation;
    p.contrast = base.contrast;
    p.shadowTint.copy(base.shadowTint);
    p.highlightTint.copy(base.highlightTint);
    p.focusDistance = base.focusDistance;
    p.focusRange = base.focusRange;
    p.tilt.copy(base.tilt);
    this.saved = null;
  }

  private syncButtons(): void {
    this.redraw = true;
    this.host.setSpeed(SPEEDS[this.speed]!);
    this.motionButton.textContent = MOTION_LABELS[this.speed]!;
    this.motionButton.title = '切换定格、播放和慢放';
    setClass(this.motionButton, 'is-on', this.speed > 0);
    setClass(this.root, 'is-studio', !!this.sceneShot);
    this.display.setAttribute('aria-pressed', String(!!this.sceneShot));
    this.display.lastElementChild!.textContent = this.sceneShot ? '返回场景' : '机器展台';
    if (!this.sceneShot) this.icon.innerHTML = ICONS.unit;
    this.hint.textContent = this.sceneShot ? STUDIO_HINT : SCENE_HINT;
  }

  private async shoot(): Promise<void> {
    if (!this.active || this.shooting) return;
    this.shooting = true;
    try {
      const name = this.host.fileName();
      const filename = this.sceneShot ? name.replace(/^popcorn-[a-z]+-/, `popcorn-toy${this.model.value}-x${this.trim.value}-`) : name;
      const blob = await this.host.snapshot();
      this.host.shutterSound();
      this.flash.getAnimations().forEach((animation) => animation.cancel());
      this.flash.animate([{ opacity: motionPrefs.reduced ? 0.35 : 0.85 }, { opacity: 0 }], { duration: motionPrefs.reduced ? 220 : 420, easing: 'ease-out' });
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    } finally {
      this.shooting = false;
    }
  }

  private showFocus(x: number, y: number): void {
    const ring = el('div', 'photo-focus', this.root);
    ring.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    const animation = ring.animate(
      motionPrefs.reduced
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            { opacity: 0, transform: `${ring.style.transform} scale(1.4)` },
            { opacity: 1, transform: `${ring.style.transform} scale(1)`, offset: 0.25 },
            { opacity: 0, transform: `${ring.style.transform} scale(1)` },
          ],
      { duration: 700, easing: 'ease-out' },
    );
    void animation.finished.then(() => ring.remove(), () => ring.remove());
  }

  private onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') && (target as HTMLInputElement).type !== 'range') return;
    if (event.key === 'p' || event.key === 'P') {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (!this.active && !this.host.canEnter()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.toggle();
      return;
    }
    if (!this.active) return;
    // While the camera is ours, no other key reaches the game: Esc does not open the pause menu,
    // Space does not charge the cannon.
    event.stopImmediatePropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.exit();
    } else if ((event.key === 'h' || event.key === 'H') && !event.repeat) {
      event.preventDefault();
      this.hidden = !this.hidden;
      setClass(this.root, 'is-photo-bare', this.hidden);
    }
  }
}
