import { ACHIEVEMENTS } from '../content/achievements.ts';
import { formatAmount } from '../content/format.ts';
import { CREDITS, NEWS_LINES } from '../content/news.ts';
import { EGGS, isLetter, LETTERS } from '../content/props.ts';
import { PRODUCERS } from '../content/producers.ts';
import { POT_SKINS } from '../content/skills.ts';
import { STAGES } from '../content/stages.ts';
import type { EventBus } from '../events/bus.ts';
import type { GameEvents } from '../events/game-events.ts';
import { easeOutCubic } from '../motion/ease.ts';
import { tuning } from '../motion/tuning.ts';
import { milestoneMultiplier, nextMilestone } from '../sim/economy.ts';
import type { Simulation } from '../sim/simulation.ts';
import { collection } from './collection.ts';
import { potTray } from './credits.ts';
import { el, setClass, setPresentation, Text } from './dom.ts';
import './game.css';
import './compact.css';
import { CannonGauge, type GaugeHooks } from './gauge.ts';
import { ICONS, UNIT_ICONS } from './icons.ts';
import { MOTION, motionPrefs, play } from './motion.ts';
import { Odometer } from './odometer.ts';
import { pressable } from './press.ts';
import { closeSheet, isSheetOpen, openSheet } from './sheet.ts';
import { Shop } from './shop.ts';

/** What holds the kernels in each scene, for the first hint. */
const HINT_VESSELS = ['锅', '碗', '桶', '喷泉', '火山口'];
/** Stops of the journey, for the scene title card. */
const STOP_NUMERALS = ['一', '二', '三', '四', '五'];
/** The first hint retires after this long even if nothing has been clicked or bought. */
const HINT_SECONDS = 120;
/** How long a found thing's line stays up. */
const EGG_BUBBLE_MS = 3200;
const FLOAT_POOL = 24;

/**
 * Shows each backdrop blur that appears only later (the dialog veil, the photo hint) for a few
 * frames on a speck in the corner. The first time the browser draws one it builds the shader for
 * it: the "welcome back" dialog over a busy scene took a 100 ms frame for that, now paid at start.
 */
function warmFilters(root: HTMLElement): void {
  const specks = ['is-veil', 'is-hint', 'is-color', 'is-shadow'].map((kind) => {
    const node = el('div', `filter-warm ${kind}`, root);
    if (kind === 'is-color' || kind === 'is-shadow') {
      node.innerHTML = '<svg viewBox="0 0 2 2" aria-hidden="true"><path d="M0 0h2v2H0z" fill="#fff"/></svg>';
    }
    return node;
  });
  let frames = 10;
  const tick = (): void => {
    frames -= 1;
    if (frames > 0) requestAnimationFrame(tick);
    else specks.forEach((speck) => speck.remove());
  };
  requestAnimationFrame(tick);
}
/** The counter pops at most this often for landings of the same or less weight. */
const COUNTER_POP_GAP_MS = 50;
const SHOP_REFRESH_SECONDS = 0.1;
const TOAST_MS = 4200;
const MAX_TOASTS = 3;

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours} 小时 ${minutes} 分钟`;
  return `${Math.max(1, minutes)} 分钟`;
}

export class Hud {
  readonly shop: Shop;
  readonly gauge: CannonGauge;
  private readonly sim: Simulation;
  private readonly root: HTMLElement;
  private readonly countNode: HTMLElement;
  private readonly count: Odometer;
  private readonly rate: Text;
  private readonly frenzy: HTMLElement;
  private readonly hopperCall: HTMLElement;
  private readonly hopperCallText: Text;
  private readonly frenzyText: Text;
  private readonly stageLabel: Text;
  private readonly stageGoal: Text;
  private readonly stageFill: HTMLElement;
  private readonly stageDots: HTMLElement[] = [];
  private readonly hint: HTMLElement;
  private readonly hintText: Text;
  /** Seconds of play this session, for retiring the first hint. */
  private playTime = 0;
  private readonly floats: Array<{ label: Text; animation?: Animation; golden?: boolean; reduced?: boolean }> = [];
  private lastGainAt = -Infinity;
  private gainLane = 0;
  private readonly toasts: HTMLElement;
  private readonly news: HTMLElement;
  private readonly newsText: Text;
  private newsIndex = 0;
  private newsTimer = 2;
  private readonly slate: HTMLElement;
  /** A band of gold that sweeps across the counter after a golden kernel. */
  private readonly counterGleam: HTMLElement;
  private gleamAnim: Animation | null = null;
  /** A glow round the marquee in the color of the combo tier just reached. */
  private readonly comboRing: HTMLElement;
  private readonly comboLayerA: HTMLElement;
  private readonly comboLayerB: HTMLElement;
  private comboAnims: Animation[] = [];
  /** Beside the pointer when it rests on something that can be tapped. */
  private readonly hoverTag: HTMLElement;
  /** What a found thing has to say, over where it was tapped. */
  private readonly bubble: HTMLElement;
  private readonly skip: HTMLElement;
  /** Set by the game: jumps past the current breakout show. */
  onSkip: (() => void) | null = null;
  onRestart?: (skin: number) => void;
  onLeaveCredits?: (replay: boolean) => void;
  private readonly endButton: HTMLButtonElement;
  private readonly trophy: HTMLButtonElement;
  private refreshCollection: (() => void) | undefined;
  private readonly veil: HTMLElement;
  private readonly dialog: HTMLElement;
  private cinematic = false;
  private counterPop: Animation | null = null;
  private counterPopAt = -Infinity;
  private counterPopStrength = 0;
  private floatCursor = 0;
  private shopTimer = 0;
  private shown = 0;
  private lastProgress = -1;

  constructor(root: HTMLElement, sim: Simulation, bus: EventBus<GameEvents>, gaugeHooks: GaugeHooks) {
    this.root = root;
    this.sim = sim;

    const marquee = el('div', 'marquee', root);
    this.countNode = el('span', 'marquee-count num', marquee);
    this.countNode.dataset.counter = 'popcorn';
    this.count = new Odometer(this.countNode);
    const rateRow = el('div', 'marquee-rate', marquee);
    this.counterGleam = el('span', 'marquee-gleam-bar', el('span', 'marquee-gleam', marquee));
    this.comboRing = el('span', 'marquee-combo', marquee);
    this.comboLayerA = el('span', 'marquee-combo-layer is-a', this.comboRing);
    this.comboLayerB = el('span', 'marquee-combo-layer is-b', this.comboRing);
    el('span', '', rateRow, '爆米花 · 每秒');
    this.rate = new Text(el('span', 'num', rateRow));

    this.frenzy = el('div', 'frenzy', root);
    this.frenzyText = new Text(this.frenzy);
    this.hopperCall = el('div', 'hopper-call', root, '跳跳粒出现了，快点它！');
    this.hopperCallText = new Text(this.hopperCall);

    const stagebar = el('div', 'stagebar glass', root);
    const label = el('div', 'stagebar-label', stagebar);
    this.stageLabel = new Text(el('span', '', label));
    this.stageGoal = new Text(el('span', 'num', label));
    this.endButton = this.button(label, 'end-button', '片尾与新锅', () => this.showCredits());
    this.endButton.dataset.action = 'credits';
    this.endButton.hidden = true;
    this.stageFill = el('div', 'stagebar-fill', el('div', 'stagebar-track', stagebar));
    const dots = el('div', 'stagebar-dots', stagebar);
    for (const stage of STAGES) this.stageDots.push(el('span', '', dots, stage.name));

    this.shop = new Shop(root, sim);
    this.gauge = new CannonGauge(root, sim, gaugeHooks);
    this.hint = el('div', 'hint', root);
    this.hintText = new Text(this.hint);

    for (let i = 0; i < FLOAT_POOL; i += 1) {
      const label = el('div', 'float num', root);
      label.setAttribute('aria-hidden', 'true');
      this.floats.push({ label: new Text(label) });
    }
    this.toasts = el('div', 'toasts', root);

    const corner = el('div', 'corner', root);
    const trophy = this.trophy = el('button', '', corner);
    trophy.innerHTML = ICONS.trophy;
    trophy.setAttribute('aria-label', '成就');
    pressable(trophy, { scale: 0.9, action: () => this.showAchievements() });

    this.news = el('div', 'news', root);
    const screen = el('div', 'news-screen', this.news);
    el('b', '', screen, '爆米花新闻');
    this.newsText = new Text(el('p', '', screen));
    el('i', 'news-knob', this.news);
    el('i', 'news-knob is-low', this.news);
    this.slate = el('div', 'slate', root);
    this.slate.setAttribute('aria-hidden', 'true');
    this.hoverTag = el('div', 'hover-tag', root);
    this.hoverTag.setAttribute('aria-hidden', 'true');
    this.bubble = el('div', 'egg-bubble', root);
    this.bubble.setAttribute('role', 'status');
    this.skip = el('button', 'skip', root, '跳过 ▶');
    this.skip.addEventListener('pointerdown', (event) => event.stopPropagation());
    pressable(this.skip, { action: () => this.onSkip?.() });

    this.veil = el('div', 'dialog-veil', root);
    warmFilters(root);
    this.dialog = el('div', 'dialog', this.veil);
    this.veil.addEventListener('pointerdown', (event) => {
      if (event.target === this.veil) this.closeDialog();
    });
    this.veil.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.sheetOpen) {
        event.stopPropagation();
        this.closeDialog();
      }
    });

    bus.on('achievement_unlocked', ({ id }) => {
      const def = ACHIEVEMENTS.find((achievement) => achievement.id === id);
      if (def) this.toast(ICONS.trophy, def.name, def.blurb);
      this.refreshCollection?.();
    });
    bus.on('producer_purchased', ({ producer, owned, quantity, milestone }) => {
      const def = PRODUCERS[producer]!;
      if (owned === quantity && producer > 0) {
        this.toast(UNIT_ICONS[producer]!, `新设备：${def.name}`, `每台每秒 ${formatAmount(sim.derived.unitEach[producer]!)}`);
      } else if (milestone) {
        const jump = milestoneMultiplier(owned) / milestoneMultiplier(owned - quantity);
        const next = nextMilestone(owned);
        this.toast(UNIT_ICONS[producer]!, `${def.name} 达到 ${owned} 台`, `每台产量 ×${jump}。下一次在 ${next.at} 台。`);
      }
    });
    bus.on('stage_broken', ({ stage }) => {
      const def = STAGES[stage]!;
      this.toast(ICONS.unit, def.breakLine, def.rewardText);
    });
    this.shown = sim.state.popcorn;
  }

  /** Whether one of the interface's own sheets (achievements, offline report) is up. */
  get sheetOpen(): boolean {
    return isSheetOpen(this.veil);
  }

  /** Cached shop inset fraction, invalidated only when the window changes size. */
  private cachedShopInset: number | null = null;

  /** Fraction of the window width covered by the shop, used to center the action. */
  get shopInset(): number {
    if (this.cinematic || this.shop.drawer.compact) return 0;
    if (this.cachedShopInset === null) {
      const width = this.shop.root.offsetWidth;
      const value = (width + 16) / Math.max(1, window.innerWidth);
      if (width === 0) return value;
      this.cachedShopInset = value;
      window.addEventListener('resize', () => (this.cachedShopInset = null), { once: true });
    }
    return this.cachedShopInset;
  }

  /**
   * Where floating numbers may start: low enough that their climb stays clear of the counter, and
   * left of the shop. Measured again only when the window changes size.
   */
  private floatBounds: { top: number; right: number; rem: number } | null = null;

  private boundsForFloats(): { top: number; right: number; rem: number } {
    if (!this.floatBounds) {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10;
      const marquee = this.countNode.parentElement!.getBoundingClientRect();
      // The climb is 8rem; the number itself is about 3rem tall.
      const width = this.shop.drawer.compact ? window.innerWidth : this.shop.root.getBoundingClientRect().left;
      this.floatBounds = { top: marquee.bottom + rem * 10, right: width - rem * 4.5, rem };
      window.addEventListener('resize', () => (this.floatBounds = null), { once: true });
    }
    return this.floatBounds;
  }

  /** A golden kernel's number comes up larger, in gold, and stays a little longer. */
  floatGain(screenX: number, screenY: number, gain: number, golden = false): void {
    if (this.cinematic) return;
    const bounds = this.boundsForFloats();
    const now = performance.now();
    this.gainLane = now - this.lastGainAt < 215 ? (this.gainLane + 1) % 3 : 0;
    this.lastGainAt = now;
    // A stream at one spot fans out into three readable columns. A single tap
    // always pays at the pointer, even after a long run of rapid clicks.
    const lane = this.gainLane === 1 ? -1 : this.gainLane === 2 ? 1 : 0;
    const x = Math.max(bounds.rem * 4.5, Math.min(screenX + lane * bounds.rem * 6.5, bounds.right));
    const y = Math.max(screenY, bounds.top);
    const slot = this.floats[this.floatCursor]!;
    this.floatCursor = (this.floatCursor + 1) % FLOAT_POOL;
    slot.label.set(`+${formatAmount(gain)}`);
    const float = slot.label.element;
    setClass(float, 'is-golden', golden);
    if (golden) {
      this.gleamAnim?.cancel();
      this.gleamAnim = this.counterGleam.animate(
        motionPrefs.reduced
          ? [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }]
          : [{ opacity: 1, transform: 'translateX(-100%)' }, { opacity: 1, transform: 'translateX(250%)' }],
        { duration: 700, easing: motionPrefs.reduced ? 'ease-out' : 'cubic-bezier(0.3, 0, 0.2, 1)' },
      );
    }
    // Keep the anchor independent of the flight. Asking for getAnimations()
    // after writing text synchronously flushed style on every click.
    float.style.translate = `${x}px ${y}px`;
    const reduced = motionPrefs.reduced;
    if (slot.animation && slot.golden === golden && slot.reduced === reduced) {
      slot.animation.currentTime = 0;
      slot.animation.play();
      return;
    }
    slot.animation?.cancel();
    slot.golden = golden;
    slot.reduced = reduced;
    const size = golden ? 1.5 : 1;
    const frame = (rise: number, scale: number, opacity: number, offset: number) => ({
      transform: `translate(-50%, -50%) translateY(-${reduced ? 4 : rise}rem) scale(${(reduced ? 1 : scale) * size})`,
      opacity, offset,
    });
    slot.animation = float.animate(
      [frame(0, 0.5, 0, 0), frame(2.4, 1.18, 1, 0.14), frame(4, 1, 1, 0.45), frame(8, 0.92, 0, 1)],
      { duration: golden ? 1000 : 680, easing: 'cubic-bezier(.2,.7,.3,1)' },
    );
  }

  /** The marquee flares in the color of a combo tier (1 to 4). */
  comboGlow(tier: number): void {
    if (this.cinematic) return;
    const clamped = Math.max(1, Math.min(4, tier));
    this.comboRing.dataset.tier = String(clamped);
    this.comboRing.classList.add('is-on');
    for (const anim of this.comboAnims) anim.cancel();
    this.comboAnims.length = 0;
    const duration = clamped === 4 ? 1000 : 700;
    const easing = 'cubic-bezier(0.2, 0.7, 0.3, 1)';
    const ringAnim = this.comboRing.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 0 }], { duration, easing });
    ringAnim.onfinish = () => {
      if (this.comboAnims[0] === ringAnim) this.comboRing.classList.remove('is-on');
    };
    this.comboAnims.push(ringAnim);
    if (clamped === 4 && !motionPrefs.reduced) {
      this.comboAnims.push(
        this.comboLayerA.animate([{ opacity: 0 }, { opacity: 1, offset: 0.38 }, { opacity: 0, offset: 0.72 }, { opacity: 0 }], { duration, easing: 'linear' }),
        this.comboLayerB.animate([{ opacity: 0 }, { opacity: 0, offset: 0.38 }, { opacity: 1, offset: 0.72 }, { opacity: 0 }], { duration, easing: 'linear' }),
      );
    }
    this.popCounter(0.4 + tier * 0.15);
  }

  popCounter(strength = 1): void {
    if (this.cinematic) return;
    // Every landing pops the counter, dozens a second at full tilt; restarting the pop more often
    // than this cannot be seen, and each restart costs a style pass. A stronger pop always gets through.
    const now = performance.now();
    if (now - this.counterPopAt < COUNTER_POP_GAP_MS && strength <= this.counterPopStrength) return;
    this.counterPopAt = now;
    this.counterPopStrength = strength;
    this.counterPop?.cancel();
    const scale = 1 + (tuning.counterPopScale - 1) * strength;
    this.counterPop = this.countNode.animate([{ transform: `scale(${scale})` }, { transform: 'scale(1)' }], {
      duration: tuning.counterPopMs,
      easing: 'ease-out',
    });
  }

  private removeToast(toast: HTMLElement): void {
    // Move the stack together. A new reward can arrive while the old rows
    // are still sliding up, and needs the same offset as its neighbours.
    const next = toast.nextElementSibling;
    const shift = next && !motionPrefs.reduced && toast.offsetHeight
      ? next.getBoundingClientRect().top - toast.getBoundingClientRect().top : 0;
    toast.remove();
    if (shift > 0) play(this.toasts, [{ transform: `translateY(${shift}px)` }, { transform: 'none' }], MOTION.slide);
  }

  toast(icon: string, title: string, body: string): void {
    if (this.toasts.childElementCount >= MAX_TOASTS) this.removeToast(this.toasts.firstElementChild as HTMLElement);
    const toast = el('div', 'toast', this.toasts);
    el('span', 'toast-icon', toast).innerHTML = icon;
    const text = el('div', '', toast);
    el('b', '', text, title);
    el('small', '', text, body);
    play(toast, [{ opacity: 0, transform: 'translateX(-110%)' }, { opacity: 1, transform: 'none' }], MOTION.appear);
    window.setTimeout(() => {
      if (!toast.isConnected) return;
      const out = toast.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: motionPrefs.reduced ? 'none' : 'translateX(-3rem)' }], { duration: MOTION.exit.duration, easing: MOTION.exit.easing, fill: 'forwards' });
      out.onfinish = () => this.removeToast(toast);
    }, TOAST_MS);
  }

  /**
   * The scene title that lands as a breakout settles, its letters closing in from wide apart.
   * Each letter moves on its own transform rather than through letter-spacing: spacing is layout,
   * so the huge glowing title was laid out and repainted on every frame of its two seconds.
   */
  showSlate(stage: number): void {
    const def = STAGES[stage];
    if (!def) return;
    const letters = [...def.name];
    this.slate.getAnimations({ subtree: true }).forEach((animation) => animation.cancel());
    // A small line over the name counts the stops of the journey, as the shop's 下一站 does.
    const kicker = el('span', 'slate-kicker', undefined, `第${STOP_NUMERALS[stage] ?? stage + 1}站`);
    const name = el('span', 'slate-name');
    name.replaceChildren(...letters.map((letter) => el('span', 'slate-letter', undefined, letter)));
    this.slate.replaceChildren(kicker, name);
    const timing = { duration: 1900, easing: 'cubic-bezier(.2,.8,.3,1)' };
    // With reduced motion the card only fades in and out where it rests.
    const calm = motionPrefs.reduced;
    const rest = 'translate(-50%, -50%)';
    const below = calm ? 'none' : 'translateY(1.2rem) scale(0.9)';
    kicker.animate(
      [
        { opacity: 0, transform: below },
        { opacity: 0, transform: below, offset: 0.08 },
        { opacity: 1, transform: 'none', offset: 0.22 },
        { opacity: 1, transform: 'none' },
      ],
      timing,
    );
    this.slate.animate(
      calm
        ? [
            { opacity: 0, transform: rest },
            { opacity: 1, transform: rest, offset: 0.14 },
            { opacity: 1, transform: rest, offset: 0.78 },
            { opacity: 0, transform: rest },
          ]
        : [
            { opacity: 0, transform: `${rest} scale(1.5)` },
            { opacity: 1, transform: `${rest} scale(1)`, offset: 0.14 },
            { opacity: 1, transform: `${rest} scale(0.98)`, offset: 0.78 },
            { opacity: 0, transform: 'translate(-50%, -62%) scale(0.98)' },
          ],
      timing,
    );
    if (calm) return;
    // Extra spacing over the resting 0.3em, as the old letter-spacing keyframes had it.
    const middle = (letters.length - 1) / 2;
    [...name.children].forEach((letter, index) => {
      const away = index - middle;
      (letter as HTMLElement).animate(
        [
          { transform: `translateX(${away * 1.1}em)` },
          { transform: 'translateX(0)', offset: 0.14 },
          { transform: `translateX(${away * 0.04}em)`, offset: 0.78 },
          { transform: `translateX(${away * 0.06}em)` },
        ],
        timing,
      );
    });
  }

  /** The pointer rests on a machine (its name and an invitation), a hidden thing (a hint), or nothing. */
  setHover(target: { kind: 'machine'; unit: number } | { kind: 'egg' } | null): void {
    if (target) this.hoverTag.textContent = target.kind === 'egg' ? '？' : `戳一下 · ${PRODUCERS[target.unit]!.name}`;
    setClass(this.hoverTag, 'is-on', target !== null);
    setClass(this.hoverTag, 'is-egg', target?.kind === 'egg');
  }

  moveHover(x: number, y: number): void {
    this.hoverTag.style.transform = `translate(${x}px, ${y}px)`;
  }

  /** A hidden thing was tapped: it says its line, and the first time it joins the album. */
  eggFound(id: string, first: boolean, x: number, y: number): void {
    const def = EGGS.find((egg) => egg.id === id);
    if (!def) return;
    this.bubble.textContent = def.blurb;
    this.bubble.getAnimations().forEach((animation) => animation.cancel());
    // Over the spot, but never off the screen: a thing near the edge keeps its line in view.
    const margin = 16;
    const half = this.bubble.offsetWidth / 2;
    const left = Math.min(Math.max(x, half + margin), window.innerWidth - half - margin);
    const top = Math.max(y, this.bubble.offsetHeight + margin * 3);
    const at = `translate(${left}px, ${top}px) translate(-50%, -100%)`;
    // It pops up from the spot and floats a little; with reduced motion it only fades.
    const full: Keyframe[] = [
      { transform: `${at} translateY(0.6rem) scale(0.86)`, opacity: 0 },
      { transform: `${at} translateY(-1.6rem) scale(1.04)`, opacity: 1, offset: 0.08 },
      { transform: `${at} translateY(-1.4rem) scale(1)`, opacity: 1, offset: 0.14 },
      { transform: `${at} translateY(-1.8rem) scale(1)`, opacity: 1, offset: 0.86 },
      { transform: `${at} translateY(-2.4rem) scale(0.98)`, opacity: 0 },
    ];
    const still = `${at} translateY(-1.6rem)`;
    const calm: Keyframe[] = [
      { transform: still, opacity: 0 },
      { transform: still, opacity: 1, offset: 0.08 },
      { transform: still, opacity: 1, offset: 0.86 },
      { transform: still, opacity: 0 },
    ];
    const reduced = document.documentElement.dataset.motion === 'reduced';
    const animation = this.bubble.animate(reduced ? calm : full, { duration: EGG_BUBBLE_MS, easing: 'cubic-bezier(.2,.7,.3,1)' });
    animation.onfinish = () => {
      if (!this.bubble.getAnimations().length) this.bubble.textContent = '';
    };
    if (first && isLetter(id)) {
      this.trophy.classList.add('has-mail');
      this.trophy.setAttribute('aria-label', '彩蛋图鉴 · 有新信');
      const stamps = this.sim.state.legacy.found.filter(isLetter).length;
      this.toast(ICONS.mail, def.name, stamps === LETTERS.length ? '五封信都收到了！' : `已收信 ${stamps} / ${LETTERS.length}`);
    } else if (first) this.toast(ICONS.find, `发现彩蛋：${def.name}`, `彩蛋图鉴 ${this.sim.state.legacy.found.length} / ${EGGS.length}`);
  }

  /** Keeps the interface off the title screen. */
  setHidden(hidden: boolean): void {
    setClass(this.root, 'is-title', hidden);
  }

  /** Clears the screen for the ending; only the skip button stays. */
  setCinematic(on: boolean): void {
    this.cinematic = on;
    if (!on) this.shopTimer = 0;
    setPresentation(this.root, 'cinematic', on);
  }

  setSkipVisible(visible: boolean): void {
    if (visible) this.shop.drawer.close();
    setClass(this.skip, 'is-on', visible);
  }

  private openDialog(narrow: boolean): HTMLElement {
    this.shop.drawer.close();
    this.refreshCollection = undefined;
    this.dialog.className = `dialog${narrow ? ' is-narrow' : ''}`;
    this.dialog.replaceChildren();
    openSheet(this.veil, this.dialog);
    return this.dialog;
  }

  closeDialog(replay = false): void {
    if (this.dialog.querySelector('.dialog-actions[aria-busy="true"]')) return;
    if (this.sheetOpen && this.dialog.classList.contains('is-credits')) this.onLeaveCredits?.(replay);
    this.refreshCollection = undefined;
    closeSheet(this.veil, this.dialog);
  }

  /** A dialog button: pressed like every other, it acts on release. */
  private button(parent: HTMLElement, className: string, label: string, action: () => void): HTMLButtonElement {
    const button = el('button', className, parent, label);
    pressable(button, { action });
    return button;
  }

  showOffline(seconds: number, gained: number): void {
    const dialog = this.openDialog(true);
    el('h2', '', dialog, '欢迎回来');
    el('p', '', dialog, `你离开的 ${formatDuration(seconds)}里，锅一直没停。`);
    el('p', 'big num', dialog, `+${formatAmount(gained)}`);
    const actions = el('div', 'dialog-actions', dialog);
    this.button(actions, 'btn', '收下', () => this.closeDialog());
  }

  showCredits(): void {
    const s = this.sim.state;
    if (s.ended) this.endButton.hidden = false;
    const minutes = Math.round(s.stats.playSeconds / 60);
    const dialog = this.openDialog(true);
    dialog.classList.add('is-credits');
    const bill = el('div', 'credits-bill', dialog);
    el('h2', '', bill, '月亮是一粒玉米');
    el('p', '', bill, '然后，有人把地球当零食拿走了。');
    const list = el('dl', 'credits', bill);
    for (const [role, name] of CREDITS) {
      el('dt', '', list, role);
      el('dd', '', list, name);
    }
    const stats = el('div', 'credits-stats', bill);
    for (const text of [`用时 ${minutes} 分钟`, `点击 ${formatAmount(s.stats.clicks)} 次`, `累计爆出 ${formatAmount(s.totalEarned)}`]) el('span', '', stats, text);
    const encore = el('div', 'credits-encore', dialog);
    const skin = potTray(encore, s.legacy.runs);
    const reward = POT_SKINS[s.legacy.runs + 1]?.name;
    el('p', 'credits-note', encore, `${reward ? `解锁${reward}` : '锅色已集齐'}。再来一锅会从头开始，保留图鉴和成就。`);
    const actions = el('div', 'dialog-actions', encore);
    this.button(actions, 'btn', '再来一锅', () => this.onRestart?.(skin())).dataset.action = 'restart';
    this.button(actions, 'btn is-glass', '重看结局', () => this.closeDialog(true)).dataset.action = 'replay';
    this.button(actions, 'btn is-glass', '回到地球', () => this.closeDialog()).dataset.action = 'revisit';
  }

  restartFailed(): void {
    const note = this.dialog.querySelector('.credits-note');
    if (note) note.textContent = '保存失败，原进度已保留。请检查存储空间或浏览器权限后重试。';
  }

  showNotice(title: string, body: string): void {
    const dialog = this.openDialog(true);
    el('h2', '', dialog, title);
    el('p', '', dialog, body);
    const actions = el('div', 'dialog-actions', dialog);
    this.button(actions, 'btn', '知道了', () => this.closeDialog());
  }

  /** Shows a save protection or recovery dialog with explicit user choices. */
  showSaveIssue(
    title: string,
    body: string,
    items: ReadonlyArray<{
      label: string;
      action: string;
      className?: string;
      onPress: (setNote: (text: string) => void, setBusy: (busy: boolean) => void) => void | Promise<void>;
    }>,
  ): void {
    const dialog = this.openDialog(true);
    el('h2', '', dialog, title);
    const note = el('p', '', dialog, body);
    const actions = el('div', 'dialog-actions', dialog);
    const buttons: HTMLButtonElement[] = [];
    const setNote = (text: string): void => {
      note.textContent = text;
    };
    const setBusy = (busy: boolean): void => {
      for (const button of buttons) button.disabled = busy;
      actions.setAttribute('aria-busy', String(busy));
    };
    for (const item of items) {
      const button = this.button(actions, item.className ?? 'btn', item.label, () => {
        void item.onPress(setNote, setBusy);
      });
      button.dataset.action = item.action;
      buttons.push(button);
    }
  }

  showAchievements(mail = this.trophy.classList.contains('has-mail')): void {
    if (mail) {
      this.trophy.classList.remove('has-mail');
      this.trophy.setAttribute('aria-label', '成就');
    }
    this.refreshCollection = collection(this.openDialog(false), this.sim, mail, () => this.closeDialog());
  }

  update(deltaSeconds: number, pendingGain: number): void {
    const sim = this.sim;
    const target = Math.max(0, sim.state.popcorn - pendingGain);
    this.playTime += deltaSeconds;
    if (this.cinematic) {
      // Every HUD panel except the skip key and credits dialog is hidden during cinematic mode.
      this.shown = target;
      return;
    }
    // The counter rolls toward the true value instead of jumping.
    const gap = target - this.shown;
    this.shown = Math.abs(gap) < 0.5 ? target : this.shown + gap * easeOutCubic(Math.min(1, deltaSeconds * 16));
    this.count.set(formatAmount(this.shown));
    this.rate.set(formatAmount(sim.perSecond));

    const frenzy = sim.state.frenzy;
    setClass(this.frenzy, 'is-on', frenzy > 0);
    if (frenzy > 0) this.frenzyText.set(`狂热 ×${sim.derived.frenzyMultiplier} · ${Math.ceil(frenzy)} 秒`);
    setClass(this.hopperCall, 'is-on', sim.hopperActive);
    if (sim.hopperActive) {
      const more = sim.state.hopperSwarm;
      this.hopperCallText.set(sim.state.hopperSwarmSize > 1 ? (more > 0 ? `跳跳粒群！后面还有 ${more} 粒` : '最后一粒，抓住它！') : '跳跳粒出现了，快点它！');
    }
    // The first hint names what is there to click in each scene, and goes away once the player
    // has clicked, bought something, or simply been playing for a couple of minutes.
    const { clicks, purchases } = sim.state.stats;
    const learned = clicks > 0 || purchases > 0 || this.playTime > HINT_SECONDS;
    if (!learned) this.hintText.set(`点一下${HINT_VESSELS[Math.min(sim.state.stage, HINT_VESSELS.length - 1)]}里的玉米，也可以按住不放`);
    setClass(this.hint, 'is-gone', learned);

    const index = Math.min(sim.state.stage, STAGES.length - 1);
    const stage = STAGES[index]!;
    this.stageLabel.set(sim.state.ended ? '全世界都是爆米花' : `当前：${stage.name}`);
    this.stageGoal.set(sim.state.ended ? '' : `再爆 ${formatAmount(Math.max(0, stage.threshold - sim.state.totalEarned))}`);
    const progress = Math.round(sim.stageProgress * 400) / 400;
    if (progress !== this.lastProgress) {
      this.lastProgress = progress;
      this.stageFill.style.transform = `scaleX(${progress})`;
    }
    this.stageDots.forEach((dot, i) => {
      setClass(dot, 'is-done', i < sim.state.stage);
      setClass(dot, 'is-now', i === sim.state.stage);
    });

    const lines = NEWS_LINES[Math.min(sim.state.stage, 4)];
    setClass(this.news, 'is-on', Boolean(lines));
    if (lines) {
      this.newsTimer -= deltaSeconds;
      if (this.newsTimer <= 0) {
        this.newsTimer = 7.5;
        this.newsText.set(lines[this.newsIndex % lines.length]!);
        this.newsIndex += 1;
      }
    }

    this.gauge.update(deltaSeconds);
    this.shopTimer -= deltaSeconds;
    if (this.shopTimer <= 0) {
      this.shopTimer = SHOP_REFRESH_SECONDS;
      this.shop.update();
    }
  }
}
