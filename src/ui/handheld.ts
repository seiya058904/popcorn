import { el, setClass } from './dom.ts';
import { feedback } from './feedback.ts';
import { motionPrefs } from './motion.ts';
import { cancelPresses, pressable } from './press.ts';

/** Keep the same shop, tickets, progress and tabs through rotation and resize.
 * On a narrow screen the tabs alone form a thumb-height dock. */
export class ShopDrawer {
  private readonly media = matchMedia('(max-width: 889px), (max-height: 500px), (pointer: coarse) and (max-width: 1100px)');
  private readonly ui: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private readonly body: HTMLElement;
  private readonly veil: HTMLElement;
  private readonly shop: HTMLElement;
  private opened = false;
  private wide = false;
  /** Offset the projection while shopping, without measuring layout every frame. */
  readonly shift = { x: 0, y: 0 };
  private readonly watch = new ResizeObserver(([entry]) => {
    if (!entry || !this.opened) return;
    const wide = window.innerWidth > window.innerHeight && window.innerWidth >= 550 && window.innerHeight <= 560;
    // A portrait scroll position can put the current shop completely below
    // the fold in the short side drawer. Re-anchor once when the dock moves.
    if (wide !== this.wide) {
      this.wide = wide;
      this.lastGroup = null;
      this.reveal();
    }
    const size = entry.borderBoxSize[0];
    const width = size?.inlineSize ?? entry.contentRect.width;
    const height = size?.blockSize ?? entry.contentRect.height;
    this.shift.x = wide ? 0.48 * width / window.innerWidth : 0;
    this.shift.y = wide ? 0 : Math.max(0, Math.min(0.251, 0.5 * height / window.innerHeight - 0.053));
  });
  private lastGroup: HTMLElement | null = null;

  constructor(ui: HTMLElement, shop: HTMLElement, head: HTMLElement, body: HTMLElement) {
    this.ui = ui;
    this.shop = shop;
    this.body = body;
    this.veil = el('div', 'drawer-veil', ui);
    this.veil.addEventListener('pointerdown', event => {
      event.preventDefault();
      this.close();
    });
    body.id = 'shop-pages';
    this.toggle = el('button', 'drawer-toggle', head);
    this.toggle.dataset.action = 'drawer';
    this.toggle.setAttribute('aria-controls', body.id);
    pressable(this.toggle, { action: () => this.opened ? this.close() : this.open() });
    this.media.addEventListener('change', this.sync);
    this.sync();
  }

  get compact(): boolean {
    return this.media.matches;
  }

  get isOpen(): boolean {
    return this.opened;
  }

  open(): void {
    if (this.compact && !this.opened) this.set(true);
  }

  /** Start on the equipment for this stop. Reopening the same list keeps a deliberate scroll. */
  reveal(): void {
    if (!this.opened) return;
    const group = this.body.querySelector<HTMLElement>('section.is-active .shop-group.is-current');
    if (this.lastGroup === group) return;
    this.lastGroup = group;
    const bulk = this.body.querySelector<HTMLElement>('.bulk');
    if (!group || !bulk) return;
    this.body.scrollTop += group.getBoundingClientRect().top - this.body.getBoundingClientRect().top - bulk.offsetHeight - 4;
  }

  close(): boolean {
    if (!this.opened) return false;
    this.set(false);
    return true;
  }

  private readonly sync = (): void => {
    setClass(this.ui, 'is-compact', this.compact);
    this.set(false, true);
  };

  private set(open: boolean, resize = false): void {
    if (!open) cancelPresses(this.shop);
    this.opened = open;
    setClass(this.ui, 'is-shopping', open);
    this.toggle.setAttribute('aria-expanded', String(open));
    this.toggle.setAttribute('aria-label', open ? '收起商店' : '展开商店');
    if (!open && this.compact && this.body.contains(document.activeElement)) this.toggle.focus({ preventScroll: true });
    this.body.inert = this.compact && !open;
    if (open) this.watch.observe(this.shop);
    else {
      this.watch.disconnect();
      this.shift.x = this.shift.y = 0;
    }
    if (resize) this.lastGroup = null;
    else if (open) this.reveal();
    this.shop.getAnimations().forEach(a => a.cancel());
    if (resize) return;
    feedback.toggle(open);
    if (!motionPrefs.reduced) {
      this.shop.animate([{ translate: '0 1.6rem', opacity: 0.64 }, { translate: '0 0', opacity: 1 }], { duration: 168, easing: 'ease-out' });
    }
  }
}
