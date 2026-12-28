import { ACHIEVEMENTS } from '../content/achievements.ts';
import { formatAmount } from '../content/format.ts';
import { EGGS, isLetter, LETTERS } from '../content/props.ts';
import { STAGES } from '../content/stages.ts';
import type { Simulation } from '../sim/simulation.ts';
import { el } from './dom.ts';
import { ICONS } from './icons.ts';
import { postBook } from './postbook.ts';
import { pressable } from './press.ts';

function ticket(grid: HTMLElement, got: boolean, icon: string, name: string, description: string): HTMLElement {
  const card = el('div', got ? 'achievement' : 'achievement is-locked', grid);
  el('span', 'achievement-icon', card).innerHTML = icon;
  const text = el('div', '', card);
  el('b', '', text, name);
  el('small', '', text, description);
  return text;
}

function trophies(parent: HTMLElement, sim: Simulation): void {
  const earned = sim.state.legacy.achievements;
  const view = sim.achievementView();
  const sorted = ACHIEVEMENTS.map((def) => {
    const index = earned.indexOf(def.id);
    const { goal } = def;
    const count = goal?.count(view) ?? 0;
    // Lead with the nearest unfinished goals, then the latest tickets. No spoilers for secrets.
    const visible = goal && (count > 0 || goal.target === 1);
    const weight = index >= 0 ? 1 + index / ACHIEVEMENTS.length : visible ? 2 + count / goal.target : 0;
    return { def, count, index, weight };
  }).sort((a, b) => b.weight - a.weight);
  const grid = el('div', 'achievement-grid', parent);
  const hints = new Set<string>();
  for (const { def, count, index, weight } of sorted) {
    const { goal } = def;
    if (index >= 0) ticket(grid, true, ICONS.trophy, def.name, def.blurb);
    else if (goal && weight && !hints.has(goal.hint)) {
      hints.add(goal.hint);
      const text = ticket(grid, false, ICONS.trophy, goal.hint, `${formatAmount(count)} / ${formatAmount(goal.target)}`);
      text.parentElement!.classList.add('in-progress');
      el('i', '', el('div', 'meter', text)).style.width = `${Math.min(100, count / goal.target * 100)}%`;
    }
  }
  const secrets = sorted.length - earned.length - hints.size;
  if (secrets > 0) el('div', 'secrets', parent, `还有 ${secrets} 个成就等你发现`);
}

function album(parent: HTMLElement, sim: Simulation): void {
  const { found } = sim.state.legacy;
  const received = new Set(found);
  const latest = found.findLast(isLetter);
  const initial = latest ? LETTERS.findIndex((item) => item.id === latest) : Math.min(sim.state.stage, LETTERS.length - 1);
  postBook(parent, received, initial);
  const grid = el('div', 'achievement-grid', parent);
  for (const egg of EGGS) {
    if (isLetter(egg.id)) continue;
    const got = received.has(egg.id);
    const where = STAGES[egg.stage]!.name;
    ticket(grid, got, got ? ICONS.find : ICONS.lock, got ? egg.name : `${where} · 线索`, got ? egg.blurb : egg.hint);
  }
}

/** Keep the page switch and close key reachable while the roll of tickets scrolls. */
export function collection(dialog: HTMLElement, sim: Simulation, showMail: boolean, dismiss: () => void): () => void {
  dialog.classList.add('collection');
  const head = el('div', 'dialog-head', dialog);
  const title = el('h2', '', head);
  const chip = el('span', 'count-chip num', head);
  const swap = el('button', 'collection-switch', head);
  const close = el('button', 'collection-close', head);
  close.setAttribute('aria-label', '关闭');
  close.innerHTML = '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="3" stroke-linecap="round" fill="none"><path d="m6 6 12 12M6 18 18 6"/></svg>';
  pressable(close, { action: dismiss });
  const progress = el('i', '', el('div', 'meter', dialog));
  const paper = el('div', 'collection-paper', dialog);
  paper.tabIndex = 0;
  const render = (): void => {
    const { found, achievements } = sim.state.legacy;
    head.classList.toggle('album-head', showMail);
    title.textContent = showMail ? '彩蛋图鉴' : '成就';
    dialog.setAttribute('aria-label', title.textContent);
    const current = showMail ? found.length : achievements.length;
    const total = showMail ? EGGS.length : ACHIEVEMENTS.length;
    chip.textContent = `${current} / ${total}`;
    progress.style.width = `${current / total * 100}%`;
    swap.innerHTML = showMail ? ICONS.trophy + '成就' : ICONS.mail + '彩蛋图鉴';
    paper.replaceChildren();
    if (showMail) album(paper, sim);
    else trophies(paper, sim);
  };
  pressable(swap, { action: () => {
    showMail = !showMail;
    render();
    paper.scrollTop = 0;
  } });
  render();
  return () => { if (!showMail) render(); };
}
