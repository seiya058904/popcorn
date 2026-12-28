import { LETTERS } from '../content/props.ts';
import { STAGES } from '../content/stages.ts';
import { el } from './dom.ts';
import { ICONS } from './icons.ts';
import { pressable } from './press.ts';

// Five souvenir stamps. Keep the perforations outside the picture, even at pocket size.
const spark = '<path fill="#fff5ae" stroke="none" d="m17 16 2 7 6 2-6 2-2 7-2-7-6-2 6-2zM74 48l2 5 6 2-6 2-2 6-2-6-5-2 5-2z"/>';
const plates = [
  // A first-class chick.
  `<path fill="#53babd" d="M9 9H79V71H9z"/>${spark}
  <path fill="#ed3942" d="M31 65Q42 59 55 64L68 59 65 68 74 71H28z"/>
  <circle fill="#ffce34" cx="44" cy="46" r="20"/>
  <path fill="#f07021" d="M37 51Q44 43 51 51Q44 58 37 51Z"/>
  <path d="M33 44v2M54 44v2" stroke-width="4"/>
  <path fill="#214575" d="M27 32C13 14 54 7 62 21Q65 25 59 32Z"/>
  <ellipse fill="#2a6196" cx="43" cy="33" rx="20" ry="4"/>
  <path stroke="#ffc947" d="m39 24 5 2 4-3"/>`,
  // The cat under the kitchen window.
  `<path fill="#f68265" d="M9 9H79V71H9z"/>${spark}
  <path fill="#ffbd55" d="M25 41Q22 10 37 27Q44 24 51 27Q69 9 63 41C82 72 8 75 25 41Z"/>
  <path fill="#fff4d6" stroke="none" d="M27 55Q30 42 44 48Q57 41 62 55C56 65 33 65 27 55"/>
  <path fill="none" d="m37 28 2 5m5-6v6m7-5-2 5M30 43q4 5 8 0m12 0q4 5 8 0M38 52q3 4 6-2 3 6 6 2m-21 0-11 1m11 3-8 3m38-7 11 1m-11 3 8 3"/>
  <path fill="#ae532e" d="M42 48h4l-2 2z"/>`,
  // The moon, on film.
  `<path fill="#7764ad" d="M9 9H79V71H9z"/>${spark}
  <path fill="#ffe794" stroke="none" d="M57 43 79 21v28l-22 3z"/>
  <path d="m29 64 12-13 10 14"/>
  <g fill="#a2dbea"><circle cx="33" cy="30" r="9"/><circle cx="53" cy="27" r="11"/></g>
  <path d="M33 29v2m20-5v2" stroke-width="5"/>
  <path fill="#ffc847" d="M49 45 63 37v18l-14-5z"/>
  <rect fill="#e44547" x="23" y="38" width="31" height="19" rx="4"/>
  <path stroke="#ffeebb" d="M29 44h10m-10 5h6"/>`,
  // Last post at the clock tower.
  `<path fill="#7fccc7" d="M9 9H79V71H9z"/>${spark}
  <path fill="#f4ae47" d="M28 71V38H60V71"/>
  <path fill="#cf3c3a" d="M23 39 44 16 65 39z"/>
  <path stroke="#164966" fill="#267882" d="m10 60 8-8 12 8v10H10zM59 59 69 48l9 10v12H59z"/>
  <circle fill="#fff0c6" cx="44" cy="50" r="10"/>
  <path fill="none" d="m44 43v7l5 3m-10 17v-5m10 5v-5"/>
  <path stroke="#ffda45" d="M44 14v3" stroke-width="5"/>`,
  // A very long return address.
  `<path fill="#2e4382" d="M9 9H79V71H9z"/>${spark}
  <circle fill="#ffc64a" cx="44" cy="40" r="22"/>
  <path fill="#ffdf63" stroke="none" d="M30 24Q53 8 65 33Q67 54 40 55Q24 50 30 24"/>
  <path fill="#e99739" stroke="none" d="M37 28a5 4 -30 1 0 1 0M59 42a4 5 0 1 0 1 0M48 54a3 2 0 1 0 1 0"/>
  <path d="M32 39v1m16-3v1" stroke-width="4"/>
  <path fill="none" d="m37 43q4 5 7-1"/>
  <g transform="rotate(-16 58 56)"><rect fill="#fff0c9" x="44" y="48" width="26" height="17" rx="2"/><path fill="none" d="m46 50 11 8 11-8"/></g>`,
];

function postage(stage: number): string {
  return `<svg viewBox="0 0 88 80" aria-hidden="true" stroke="#382134" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5">
    <path fill="#fff9e9" stroke="#fff9e9" stroke-linecap="butt" stroke-width="6" stroke-dasharray="5 3" d="M4 4h80v72H4z"/>
    ${plates[stage]}
    <path d="M9 9H79V71H9z" stroke="#fff9e9" fill="none" stroke-width="2"/>
  </svg>`;
}

export function postBook(parent: HTMLElement, found: ReadonlySet<string>, start: number): void {
  const book = el('section', 'post-book', parent);
  const title = el('div', 'post-title', book);
  el('b', '', title, '小黄的信');
  const count = LETTERS.filter((letter) => found.has(letter.id)).length;
  el('span', 'num', title, `${count} / ${LETTERS.length}`);
  const row = el('div', 'stamp-row', book);
  const note = el('div', 'post-note', book);
  note.setAttribute('aria-live', 'polite');
  const origin = el('b', '', note);
  const message = el('span', '', note);
  const select = (index: number): void => {
    const letter = LETTERS[index]!;
    stamps.forEach((button, i) => button.setAttribute('aria-pressed', String(index === i)));
    origin.textContent = STAGES[letter.stage]!.name;
    message.textContent = found.has(letter.id) ? letter.blurb : letter.hint;
  };
  const stamps = LETTERS.map((letter, i) => {
    const got = found.has(letter.id);
    const button = el('button', got ? 'stamp' : 'stamp is-locked', row);
    button.setAttribute('aria-label', `${STAGES[letter.stage]!.name} · ${got ? '已收信' : '未收信'}`);
    button.innerHTML = got ? postage(letter.stage) : ICONS.mail;
    pressable(button, { action: () => select(i) });
    return button;
  });
  select(start);
}
