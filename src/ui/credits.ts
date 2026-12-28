import { NEW_POT, newestSkin, POT_SKINS } from '../content/skills.ts';
import { el, setClass } from './dom.ts';
import { pressable } from './press.ts';

// Rolled rim, brass handles, enamel glint and the stove's little corn medallion.
const POT = `<svg viewBox="0 0 52 48" aria-hidden="true" stroke-linejoin="round">
  <g stroke="#492331" stroke-width="1.7">
    <path fill="#e8a034" d="M9 24H3v-5h46v5H9z"/>
    <path fill="var(--enamel)" d="M8 19h36l-2 16q-1 6-8 6H18q-7 0-8-6z"/>
    <path fill="var(--enamel)" d="M7 19q2-10 19-10t19 10z"/>
    <rect x="5" y="17" width="42" height="4" rx="2" fill="#ffda7f"/>
    <rect x="22" y="5" width="8" height="5" rx="2.4" fill="#483633"/>
    <circle cx="26" cy="30.5" r="7" fill="#f6c35d"/>
  </g>
  <path d="M14 15q3-3 7-3M13 25l1 7" fill="none" stroke="#fff7ee" opacity=".72" stroke-width="2.5" stroke-linecap="round"/>
  <path fill="#8d3c29" d="M26 25q6 5 0 8-6-3 0-8M21 30q4 0 5 5-4 0-5-5M31 30q-4 0-5 5 4 0 5-5"/>
</svg>`;

/** Selection is local until the save for the next run is successfully committed. */
export function potTray(parent: HTMLElement, runs: number): () => number {
  const last = newestSkin(runs);
  let selected = last;
  const panel = el('div', 'pot-tray', parent);
  const heading = el('div', 'pot-caption', panel);
  const name = el('span', '', heading);
  el('b', 'num', heading, `永久产量 +${Math.round(NEW_POT.bonusPerRun * 100 * (runs + 1))}%`);
  const row = el('div', 'pot-swatches', panel);
  row.role = 'group';
  row.ariaLabel = '下一锅的颜色';
  const buttons = POT_SKINS.map((skin, index) => {
    const button = el('button', 'pot-swatch', row);
    button.style.setProperty('--enamel', skin.color);
    button.innerHTML = POT;
    button.disabled = index > last;
    button.title = button.ariaLabel = index > last ? `${skin.name} · 第 ${index} 次通关解锁` : skin.name;
    pressable(button, { action: () => choose(index) });
    return button;
  });
  function choose(index: number): void {
    selected = index;
    name.textContent = `下一锅 · ${POT_SKINS[index]!.name}`;
    buttons.forEach((b, i) => {
      setClass(b, 'is-selected', selected === i);
      b.ariaPressed = String(selected === i);
    });
  }
  choose(last);
  return () => selected;
}
