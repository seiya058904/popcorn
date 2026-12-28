import { feedback } from './feedback.ts';
import { MOTION, motionPrefs } from './motion.ts';
import { cancelPresses } from './press.ts';

/**
 * Dialog presentation shared by every pop-up: the world behind blurs and dims while the card rises
 * into place on a spring; closing is quicker and quieter. Reopening mid-close simply turns around.
 */
const closing = new WeakMap<HTMLElement, Animation[]>();
const releaseFocus = new WeakMap<HTMLElement, () => void>();

function containFocus(card: HTMLElement): void {
  const previous = document.activeElement;
  card.tabIndex = -1;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  const tab = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    const items = [...card.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href], [tabindex]')]
      .filter((item) => item.tabIndex >= 0 && !item.matches(':disabled') && !item.closest('[inert]') && item.getClientRects().length);
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (index >= 0 && (event.shiftKey ? index > 0 : index < items.length - 1)) return;
    event.preventDefault();
    (items[event.shiftKey ? items.length - 1 : 0] ?? card).focus();
  };
  window.addEventListener('keydown', tab);
  releaseFocus.set(card, () => {
    window.removeEventListener('keydown', tab);
    if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
  });
}

function stopClosing(veil: HTMLElement): void {
  for (const animation of closing.get(veil) ?? []) {
    animation.onfinish = null;
    animation.cancel();
  }
  closing.delete(veil);
}

export function isSheetOpen(veil: HTMLElement): boolean {
  return veil.classList.contains('is-open') && !closing.has(veil);
}

export function openSheet(veil: HTMLElement, card: HTMLElement): void {
  cancelPresses();
  const wasOpen = isSheetOpen(veil);
  stopClosing(veil);
  veil.classList.add('is-open');
  card.inert = false;
  if (!wasOpen) containFocus(card);
  // Some sheets fill in their heading and controls just after opening. Defer scrollTop/focus
  // past this frame so mutating the DOM inside an animation frame never forces a synchronous layout.
  queueMicrotask(() => {
    if (!isSheetOpen(veil)) return;
    card.setAttribute('aria-label', card.querySelector('h2')?.textContent ?? '');
  });
  requestAnimationFrame(() => {
    if (!isSheetOpen(veil)) return;
    card.scrollTop = 0;
    if (!card.contains(document.activeElement)) card.focus({ preventScroll: true });
  });
  if (wasOpen) return;
  feedback.open();
  veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION.fade.duration, easing: MOTION.fade.easing });
  const rise = motionPrefs.reduced
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [
        { opacity: 0, transform: 'translateY(1.6rem) scale(0.94)' },
        { opacity: 1, transform: 'none' },
      ];
  card.animate(rise, { duration: MOTION.appear.duration, easing: MOTION.appear.easing });
}

export function closeSheet(veil: HTMLElement, card: HTMLElement, after?: () => void): void {
  if (!veil.classList.contains('is-open') || closing.has(veil)) return;
  cancelPresses();
  feedback.close();
  card.inert = true;
  releaseFocus.get(card)?.();
  releaseFocus.delete(card);
  const exit = { duration: MOTION.exit.duration, easing: MOTION.exit.easing, fill: 'forwards' as const };
  const sink = motionPrefs.reduced ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.97)' }];
  const animations = [veil.animate([{ opacity: 1 }, { opacity: 0 }], exit), card.animate(sink, exit)];
  closing.set(veil, animations);
  animations[0]!.onfinish = () => {
    if (closing.get(veil) !== animations) return;
    closing.delete(veil);
    veil.classList.remove('is-open');
    for (const animation of animations) animation.cancel();
    after?.();
  };
}
