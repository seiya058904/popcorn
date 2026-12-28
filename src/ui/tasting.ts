import { FLAVORS, PLAIN_FLAVOR, recipeFrom, taste, type Recipe } from '../content/flavors.ts';
import { el, Text } from './dom.ts';
import { pressable } from './press.ts';

// Little enamel pins on the tasting card, in the same order as the recipes.
const PINS = [
  '<path fill="#ffde60" d="M3 13 19 6l10 5v10l-16 6-10-5Z"/><path fill="#fff69a" d="m3 13 10 5 16-7-10-5Z"/><path d="M13 18v9M10 10l9 5"/>',
  '<path fill="#97d4fc" d="M4 19 9 8l9-4 9 8 1 9-13 7Z"/><path fill="#fcfeff" d="M4 19 9 8l9-4 2 10L15 28Z"/><path d="M10 9l10 5 7-2"/><path fill="#fff" d="m23 21 3-2 4 6-5 3Z"/>',
  '<g fill="#db7c2c"><rect x="3" y="14" width="17" height="12" rx="4"/><rect x="12" y="5" width="15" height="14" rx="5"/></g><path stroke="#fff39e" d="M7 19q0-2 2-2m7-6q0-2 3-2h2"/><path fill="#ffb441" d="M26 20q-7 8 0 8 6 0 0-8Z"/>',
  '<path fill="#ff4767" d="M5 15C3 7 12 6 16 9c10-4 17 6 3 18q-3 3-6 0Z"/><path fill="#69b84a" d="m16 12-6 2 1-5-3-4 6 1 2-4 3 5 6-1-3 5 1 4Z"/><path stroke="#ffe7a0" d="m11 17 1 1m6-1 1 1m-4 4 1 1"/>',
  '<path fill="#8fc249" d="M15 25Q1 24 4 8q10 1 12 10Q16 7 28 3q2 22-13 22Z"/><path d="M8 15q6 5 8 13 0-10 7-17"/>',
  '<g transform="rotate(24 16 16)"><rect x="6" y="3" width="20" height="26" rx="3" fill="#804121"/><path d="M16 4v24M6 12h20M6 20h20"/><path stroke="#fab979" d="M10 9V7h2m7 2V7h3m-12 9v-1h2m7 1v-1h3"/></g>',
  '<path fill="#ffb428" d="M3 15 20 5q9 3 9 11v9H3Z"/><path fill="#ffe972" d="m3 15 17-10q8 2 9 10Z"/><g fill="#d5781a" stroke="none"><circle cx="9" cy="20" r="2"/><circle cx="22" cy="20" r="3"/><circle cx="18" cy="11" r="2"/></g>',
  '<path fill="#f53b24" d="M3 26q13-5 13-15c2-6 12-4 11 3-2 12-14 15-24 12Z"/><path fill="#7caf39" d="m15 10 5-5 6 1 3 8-6-2-4 3v-4Z"/><path d="M23 6q0-3 5-4"/><path stroke="#ffb57a" d="m14 22 3-3"/>',
  '<path d="M3 23a13 13 0 0 1 26 0Z" fill="#ff536b"/><path d="M7 23a9 9 0 0 1 18 0Z" fill="#ffdc4d"/><path d="M11 23a5 5 0 0 1 10 0Z" fill="#7aceed"/><path fill="#fff" d="M2 25q1-10 10-2l-1 3H3Zm18 0q1-10 10-2l-1 3h-8Z"/>',
  '<circle fill="#413585" cx="16" cy="16" r="13"/><path fill="#ffea82" stroke="#ffe45b" d="m14 8 1 5 6 2-6 2-1 5-2-5-5-2 5-1Z"/><path stroke="#fff5d1" d="M21 8v4m-2-2h4m-2 10v4m-2-2h4"/>',
  '<circle fill="#ffb429" cx="16" cy="16" r="13"/><circle fill="#ffdc4d" stroke="#c27313" cx="16" cy="16" r="10"/><path stroke="#ad6614" fill="#fffba3" d="m16 9 2 5 5 1-4 3 1 4-4-2-5 2 1-5-3-3 5-1Z"/>',
  '<path fill="#996af4" d="M16 3q-11 15 11 17-8 14-20 5Q-4 11 16 3Z"/><path fill="#94fafa" d="m23 3 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z"/><path d="m8 15 2 1m3 5 2 1" stroke="#fff"/>',
];

// Pre-mix sRGB hex colors in JS rather than CSS color-mix(in srgb, ...) inside linear-gradient:
// CSS Color 4 color(srgb ...) gradient stops trigger a ~140 ms Skia Graphite/Dawn shader compile on first paint.
function mixHex(a: string, b: string, weight: number): string {
  const n1 = parseInt(a.slice(1), 16);
  const n2 = parseInt(b.slice(1), 16);
  const ch = (shift: number): number => Math.round(((n1 >> shift) & 255) * weight + ((n2 >> shift) & 255) * (1 - weight));
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}

export class TastingCard {
  private readonly label: Text;
  private readonly hint: Text;
  private readonly pair: HTMLButtonElement;
  private readonly pills: HTMLButtonElement[];
  private selected: Recipe = [];
  private latest = -1;
  private discovered = -1;
  onPick?: (pick: Recipe) => void;

  constructor(parent: HTMLElement) {
    const head = el('div', 'taste-head', parent);
    this.label = new Text(el('span', 'taste-label', head));
    const plain = el('button', 'taste-mode', head, PLAIN_FLAVOR.name);
    plain.dataset.taste = '-1';
    pressable(plain, { action: () => this.choose(-1) });
    this.pair = el('button', 'taste-mode', head, '双拼');
    this.pair.dataset.action = 'pair';
    pressable(this.pair, { action: () => {
      const last = this.selected.at(-1) ?? this.latest;
      this.commit(this.selected.length === 2 ? [last] : [last < 0 ? this.discovered - 1 : -1, last]);
    } });
    const grid = el('div', 'album', parent);
    grid.setAttribute('aria-label', '口味图鉴');
    grid.setAttribute('role', 'group');
    this.pills = [plain];
    for (const flavor of FLAVORS) {
      const pill = el('button', 'taste', grid);
      pill.dataset.taste = String(flavor.id);
      pill.style.setProperty('--taste-tint', mixHex(flavor.bottle, '#fffaef', 0.31));
      pill.style.setProperty('--taste-active', mixHex(flavor.bottle, '#fffaef', 0.47));
      pill.style.setProperty('--taste-lip', mixHex(flavor.bottle, '#9f5724', 0.82));
      pill.innerHTML = `<svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="#552a1d" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${PINS[flavor.id]}</svg>`;
      el('span', '', pill, flavor.name);
      pressable(pill, { action: () => this.choose(flavor.id) });
      this.pills.push(pill);
    }
    this.hint = new Text(el('div', 'taste-note', parent));
  }

  private choose(id: number): void {
    const [a, b] = this.selected;
    if (a === undefined || b === undefined) this.commit([id]);
    else if (a === id || b === id) this.commit([id]);
    else this.commit([b, id]);
  }

  private commit(pick: Recipe): void {
    this.restore(pick);
    this.onPick?.(this.selected);
  }

  restore(pick: Recipe): void {
    this.selected = recipeFrom(pick, this.discovered);
    this.paint();
  }

  update(owned: number, album: number): void {
    const known = Math.max(owned, album);
    if (known === this.discovered && owned - 1 === this.latest) return;
    this.latest = owned - 1;
    this.discovered = known;
    this.restore(this.selected);
  }

  private paint(): void {
    const [a = this.latest, b] = this.selected;
    this.label.set(b === undefined ? taste(a).name : `${taste(a).name} + ${taste(b).name}`);
    this.pair.disabled = this.discovered <= 0;
    this.pair.setAttribute('aria-pressed', String(b !== undefined));
    this.pills.forEach((pill, i) => {
      const id = i - 1;
      pill.disabled = id >= this.discovered;
      pill.title = pill.disabled ? '还没收集' : taste(id).blurb;
      pill.setAttribute('aria-pressed', String(id === a || id === b));
    });
    this.hint.set(this.discovered <= 0 ? '收集第一味，开启双拼' : b !== undefined
      ? '点新口味加入双拼，点已选口味只留这一种'
      : '点图鉴换口味，产量加成全部保留');
  }
}
