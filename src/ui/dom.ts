import { cancelPresses } from './press.ts';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  parent?: HTMLElement,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.append(node);
  return node;
}

/** Writes to the DOM only when the value actually changed. */
export class Text {
  private value: string | null = null;
  private readonly node: HTMLElement;

  constructor(node: HTMLElement) {
    this.node = node;
  }

  /** Returns true when the text actually changed. */
  set(value: string): boolean {
    if (value === this.value) return false;
    this.value = value;
    this.node.textContent = value;
    return true;
  }

  get element(): HTMLElement {
    return this.node;
  }
}

export function setClass(node: HTMLElement, name: string, on: boolean): void {
  if (node.classList.contains(name) !== on) node.classList.toggle(name, on);
}

/** A fade can run for almost a second. Let the keyboard change rooms immediately,
 * and leave the drawer and dialog bodies in charge of their own nested controls. */
export function setPresentation(root: HTMLElement, mode: 'photo' | 'cinematic', active: boolean): void {
  cancelPresses();
  setClass(root, 'is-' + mode, active);
  const camera = root.classList.contains('is-photo');
  const film = root.classList.contains('is-cinematic');
  for (const group of root.children) {
    if (!(group instanceof HTMLElement) || group.matches('.title')) continue;
    if (group.matches('.photo-studio, .photo-bar')) group.inert = !camera;
    else if (group.matches('.skip, .dialog-veil, .slate')) group.inert = camera;
    else group.inert = camera || film;
  }
}

