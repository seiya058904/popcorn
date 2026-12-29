import { formatAmount } from '../content/format.ts';
import { STAGES } from '../content/stages.ts';
import { SHOW_SPEEDS, type QualityChoice, type Settings } from '../platform/settings.ts';
import type { ImportError, LoadOutcome, RetryOutcome, SaveConflict } from '../platform/saves.ts';
import { migrationResetsRun, parseSave } from '../sim/save.ts';
import { el, setClass } from './dom.ts';
import { feedback } from './feedback.ts';
import { glide, MOTION, motionPrefs, play } from './motion.ts';
import { pressable } from './press.ts';
import { Segmented } from './segmented.ts';
import { closeSheet, isSheetOpen, openSheet } from './sheet.ts';
import './menu.css';

export interface MenuHost {
  readonly settings: Settings;
  settingsChanged(): void;
  setPaused(paused: boolean): void;
  showAchievements(): void;
  /** Closes an open HUD dialog (achievements, offline report, notice, credits) if any. */
  closeOverlay?(): boolean;
  exportSave(): string;
  importSave(text: string): Promise<ImportError | null>;
  wipeSave(): Promise<boolean>;
  isWriteProtected(): boolean;
  canImport(): boolean;
  retryLoadSave(choice?: SaveConflict): Promise<RetryOutcome>;
  reload(): void;
  unlockAudio(): void;
  /** Hands the screen over to photo mode. */
  enterPhoto(): void;
}

const LOAD_ERRORS: Record<ImportError, string> = {
  storage: '写入失败，原进度已保留。请检查存储空间或浏览器权限。',
  'not-json': '这不是有效的存档内容。',
  'wrong-format': '这不是《砰！爆米花失控了》的存档。',
  'bad-checksum': '存档内容不完整，或者被改动过。',
  'future-version': '这份存档来自更新的版本。',
  'invalid-data': '存档里的数据无法读取。',
};

const QUALITY_LABELS: ReadonlyArray<readonly [QualityChoice, string]> = [
  ['auto', '自动'],
  ['low', '低'],
  ['medium', '中'],
  ['high', '高'],
  ['ultra', '极高'],
];

const CHEVRON_BACK = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
const CHEVRON = '<svg class="menu-chevron" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>';
/** How long "clear save" has to be held, so it never happens by accident. */
const WIPE_HOLD_MS = 1200;
const SAVE_WARNINGS = {
  ok: '',
  temporary: '关闭或刷新页面会丢失进度，请下载存档。',
  failed: '自动保存失败，请下载存档。',
  protected: '旧存档尚未确认，已暂停自动保存以防覆盖。离开前请下载存档。',
};

export function retryMessage(outcome: LoadOutcome): string {
  if (outcome.status === 'incompatible') return '存档来自更新的版本，已暂停保存和清空。请使用新版游戏。';
  if (outcome.status === 'corrupted') return '存档损坏且无可用备份，已保留当前进度。';
  if (outcome.writeProtected) return '仍然无法读取原存档。当前进度已保留，旧存档仍处于保护状态。';
  return outcome.status === 'empty' ? '已确认无旧存档，自动保存已恢复。' : '存档已重新读取，自动保存已恢复。';
}

function downloadSave(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  link.click();
}

/** Preview only. The import still validates the exact text again before writing. */
function savePreview(text: string): string {
  if (!text.trim()) return '';
  const parsed = parseSave(text.trim());
  if (!parsed.ok) return LOAD_ERRORS[parsed.error];
  if (migrationResetsRun(parsed.migratedFrom)) return '旧版存档，导入后会从头开始，保留成就和图鉴。';
  const { stage, totalEarned } = parsed.state;
  return `${STAGES[stage]?.name ?? '月亮'} · 累计 ${formatAmount(totalEarned)} 粒。导入将替换当前进度。`;
}

type Direction = 'push' | 'pop';

/** Title screen, pause menu, settings and save management. */
export class Menus {
  private readonly host: MenuHost;
  private readonly veil: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly menuButton: HTMLButtonElement;
  private warning = '';
  private cancelWipe?: () => void;
  private conflict?: SaveConflict;
  private playing = false;
  private locked = false;
  private heightAnimation: Animation | null = null;
  private titleLine: HTMLElement | null = null;
  private titleStart: HTMLButtonElement | null = null;

  constructor(root: HTMLElement, host: MenuHost) {
    this.host = host;
    this.veil = el('div', 'dialog-veil menu-veil', root);
    this.panel = el('div', 'dialog menu', this.veil);
    this.veil.addEventListener('pointerdown', (event) => {
      if (event.target === this.veil) this.close();
    });
    window.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (this.isOpen) {
        event.preventDefault();
        this.close();
      } else if (this.host.closeOverlay?.()) {
        event.preventDefault();
      } else if (this.playing) {
        event.preventDefault();
        this.showPause();
      }
    });
    const button = el('button', 'menu-button', root);
    this.menuButton = button;
    button.setAttribute('aria-label', '菜单');
    button.dataset.action = 'menu';
    button.innerHTML = '<svg viewBox="0 0 48 48" stroke="currentColor" stroke-width="4" stroke-linecap="round" fill="none"><path d="M10 14h28M10 24h28M10 34h28"/></svg>';
    pressable(button, { scale: 0.9, action: () => this.showPause() });
  }

  get isOpen(): boolean {
    return isSheetOpen(this.veil);
  }

  setSaveStatus(status: keyof typeof SAVE_WARNINGS): void {
    if (this.warning === SAVE_WARNINGS[status]) return;
    this.warning = SAVE_WARNINGS[status];
    this.menuButton.title = this.warning;
    this.menuButton.setAttribute('aria-label', this.warning ? `菜单，${this.warning}` : '菜单');
    setClass(this.menuButton, 'has-warning', !!this.warning);
    const note = this.panel.querySelector<HTMLElement>('[data-save-note]');
    if (note) note.textContent = this.warning || note.dataset.saveNote!;
    if (this.titleLine) this.titleLine.textContent = this.warning || '从一粒玉米开始，一路爆到月亮。';
  }

  refreshTitle(hasProgress: boolean): void {
    if (this.titleStart) this.titleStart.textContent = hasProgress ? '继续这一锅' : '开锅';
    if (this.titleLine) this.titleLine.textContent = this.warning || '从一粒玉米开始，一路爆到月亮。';
  }

  private saveNote(text: string): void {
    const note = el('p', 'menu-sub', this.panel, this.warning || text);
    note.dataset.saveNote = text;
    note.setAttribute('role', 'status');
  }

  /** Resolves when the player chooses to start. */
  showTitle(root: HTMLElement, hasProgress: boolean): Promise<void> {
    return new Promise((resolve) => {
      const title = el('div', 'title', root);
      const stack = el('div', 'title-stack', title);
      const logo = el('h1', 'title-logo', stack);
      const big = el('span', 'title-pop', logo);
      for (const [index, char] of [...'砰！'].entries()) {
        const letter = el('span', '', big, char);
        letter.style.animationDelay = `${0.1 + index * 0.09}s`;
      }
      const rest = el('span', 'title-rest', logo);
      for (const [index, char] of [...'爆米花失控了'].entries()) {
        const letter = el('span', '', rest, char);
        letter.style.animationDelay = `${0.32 + index * 0.05}s`;
      }
      this.titleLine = el('p', 'title-line', stack, this.warning || '从一粒玉米开始，一路爆到月亮。');
      const start = el('button', 'btn is-large title-start', stack, hasProgress ? '继续这一锅' : '开锅');
      this.titleStart = start;
      start.dataset.action = 'start';
      const row = el('div', 'title-row', stack);
      pressable(el('button', 'btn is-glass', row, '设置'), { action: () => this.showSettings(false) });
      pressable(el('button', 'btn is-glass', row, '存档'), { action: () => this.showSaves(false) });
      // The controls, each with the key or action it needs shown as a little key cap.
      const hints = el('div', 'title-hints', stack);
      const keys = [
        ['点击', '爆玉米，按住连爆'],
        ['空格', '按住蓄压，松手开炮'],
        ['Esc', '菜单'],
      ] as const;
      const taps = [['按住', '连续爆米花'], ['轻触', '展开底部商店']] as const;
      // Keep both layouts available when a tablet rotates or a window changes size.
      for (const [layout, items] of [['for-keys', keys], ['for-touch', taps]] as const) {
        for (const [key, text] of items) {
          const hint = el('span', `title-hint ${layout}`, hints);
          el('kbd', '', hint, key);
          el('span', '', hint, text);
        }
      }
      // The entrance: the column rises in after the logo letters have landed.
      for (const [index, node] of [stack.querySelector('.title-line'), start, row, hints].entries()) {
        play(node as HTMLElement, [{ opacity: 0, transform: 'translateY(1.2rem)' }, { opacity: 1, transform: 'none' }], { ...MOTION.appear, duration: MOTION.appear.duration + index * 90 });
      }
      pressable(start, {
        action: () => {
          this.host.unlockAudio();
          this.playing = true;
          // The fading title must not swallow the player's first clicks.
          title.inert = true;
          const out = title.animate(
            [
              { opacity: 1, transform: 'scale(1)' },
              { opacity: 0, transform: motionPrefs.reduced ? 'scale(1)' : 'scale(1.06)' },
            ],
            { duration: 360, easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'forwards' },
          );
          out.onfinish = () => {
            this.titleLine = null;
            this.titleStart = null;
            title.remove();
          };
          resolve();
        },
      });
    });
  }

  /** Skips the title for saved test sessions and captures. */
  startImmediately(): void {
    this.playing = true;
  }

  /**
   * Shows a page. Opening rises in; moving between pages slides the new one in from the right
   * (going deeper) or the left (going back), while the card eases to its new height.
   */
  private page(direction: Direction, build: () => void): void {
    this.conflict?.cancel();
    this.conflict = undefined;
    this.cancelWipe?.();
    this.cancelWipe = undefined;
    const wasOpen = this.isOpen;
    const before = wasOpen ? this.panel.getBoundingClientRect().height : 0;
    this.heightAnimation?.cancel();
    this.heightAnimation = null;
    this.panel.replaceChildren();
    build();
    openSheet(this.veil, this.panel);
    if (this.playing && !wasOpen) this.host.setPaused(true);
    if (!wasOpen) return;
    feedback.select();
    if (motionPrefs.reduced) {
      play(this.panel, [{ opacity: 0.4 }, { opacity: 1 }], MOTION.fade);
      return;
    }
    const after = this.panel.getBoundingClientRect().height;
    if (Math.abs(after - before) > 1) {
      const animation = this.panel.animate(
        [{ height: `${before}px`, overflow: 'hidden' }, { height: `${after}px`, overflow: 'hidden' }],
        { duration: MOTION.slide.duration, easing: MOTION.slide.easing },
      );
      this.heightAnimation = animation;
      const clear = (): void => {
        if (this.heightAnimation === animation) this.heightAnimation = null;
      };
      animation.onfinish = clear;
      animation.oncancel = clear;
    }
    const shift = direction === 'push' ? 4 : -4;
    for (const child of this.panel.children) {
      play(child as HTMLElement, [{ opacity: 0, transform: `translateX(${shift}rem)` }, { opacity: 1, transform: 'none' }], MOTION.fade);
    }
  }

  close(): void {
    if (this.locked) return;
    this.conflict?.cancel();
    this.conflict = undefined;
    this.cancelWipe?.();
    this.heightAnimation?.cancel();
    this.heightAnimation = null;
    closeSheet(this.veil, this.panel);
    if (this.playing) this.host.setPaused(false);
  }

  /** Title bar of a menu page: a back key on the left, the title in the middle. */
  private head(title: string, back: { label: string; action: () => void } | null): void {
    const head = el('div', 'menu-head', this.panel);
    if (back) {
      const button = el('button', 'menu-back', head);
      button.innerHTML = CHEVRON_BACK;
      el('span', '', button, back.label);
      pressable(button, { scale: 0.94, action: back.action });
    } else {
      el('span', 'menu-back is-empty', head);
    }
    el('h2', '', head, title);
    el('span', 'menu-back is-empty', head);
  }

  private back(fromPause: boolean): { label: string; action: () => void } {
    return fromPause ? { label: '返回', action: () => this.showPause('pop') } : { label: '关闭', action: () => this.close() };
  }

  /** A titled group of rows, like a section of a settings screen. */
  private group(title: string | null): HTMLElement {
    if (title) el('h3', 'menu-group-title', this.panel, title);
    return el('div', 'menu-group', this.panel);
  }

  showPause(direction: Direction = 'pop'): void {
    this.page(direction, () => {
      this.head('暂停一下', null);
      this.saveNote('锅还在，爆米花也不会跑。');
      pressable(el('button', 'btn is-large menu-resume', this.panel, '继续'), { scale: 0.98, action: () => this.close() });
      const list = this.group(null);
      list.classList.add('menu-list');
      const add = (label: string, action: () => void): void => {
        const item = el('button', 'menu-item', list);
        el('span', '', item, label);
        item.insertAdjacentHTML('beforeend', CHEVRON);
        // A row darkens under the finger rather than shrinking, as list rows do.
        pressable(item, { scale: 1, action });
      };
      add('拍照模式', () => {
        this.close();
        this.host.enterPhoto();
      });
      add('成就', () => {
        this.close();
        this.host.showAchievements();
      });
      add('设置', () => this.showSettings(true));
      add('存档管理', () => this.showSaves(true));
    });
  }

  /** A slider: the thumb grows under the finger, a bubble shows the value, and each tenth ticks. */
  private slider(parent: HTMLElement, label: string, get: () => number, set: (value: number) => void): void {
    const row = el('label', 'menu-row', parent);
    el('span', 'menu-label', row, label);
    const wrap = el('span', 'slider-wrap', row);
    const input = el('input', 'slider', wrap);
    const bubble = el('span', 'slider-bubble num', wrap);
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.value = String(Math.round(get() * 100));
    input.setAttribute('aria-label', label);
    let tenth = Math.floor(Number(input.value) / 10);
    const paint = (): void => {
      wrap.style.setProperty('--value', `${input.value}%`);
      wrap.style.setProperty('--fraction', String(Number(input.value) / 100));
      bubble.textContent = input.value;
    };
    paint();
    input.addEventListener('input', () => {
      set(Number(input.value) / 100);
      paint();
      const now = Math.floor(Number(input.value) / 10);
      if (now !== tenth) {
        tenth = now;
        feedback.tick(Number(input.value) / 100);
      }
      this.host.settingsChanged();
    });
    const lift = (on: boolean) => () => setClass(wrap, 'is-dragging', on);
    input.addEventListener('pointerdown', lift(true));
    for (const type of ['pointerup', 'pointercancel', 'blur'] as const) input.addEventListener(type, lift(false));
  }

  private chips<T>(parent: HTMLElement, label: string, options: ReadonlyArray<readonly [T, string]>, get: () => T, set: (value: T) => void): void {
    const row = el('div', 'menu-row', parent);
    el('span', 'menu-label', row, label);
    const control = new Segmented(
      row,
      'is-small menu-chips',
      options.map(([, text]) => text),
      (index) => {
        set(options[index]![0]);
        this.host.settingsChanged();
      },
      (button, text) => {
        button.classList.add('menu-chip');
        button.textContent = text;
      },
    );
    control.select(Math.max(0, options.findIndex(([value]) => value === get())), false);
  }

  /** An on/off switch: the thumb slides on a spring, the track turns green, and it clicks. */
  private toggle(parent: HTMLElement, label: string, get: () => boolean, set: (value: boolean) => void): void {
    const row = el('div', 'menu-row', parent);
    el('span', 'menu-label', row, label);
    const button = el('button', 'switch', row);
    button.setAttribute('role', 'switch');
    button.setAttribute('aria-label', label);
    const thumb = el('i', 'switch-thumb', button);
    const refresh = (): void => {
      button.setAttribute('aria-checked', String(get()));
      setClass(button, 'is-on', get());
    };
    pressable(button, {
      quiet: true,
      scale: 0.94,
      action: () => {
        set(!get());
        feedback.toggle(get());
        glide(thumb, refresh);
        this.host.settingsChanged();
      },
    });
    refresh();
  }

  showSettings(fromPause: boolean): void {
    this.page('push', () => {
      const s = this.host.settings;
      this.head('设置', this.back(fromPause));
      const sound = this.group('声音');
      this.slider(sound, '总音量', () => s.master, (v) => (s.master = v));
      this.slider(sound, '音乐', () => s.music, (v) => (s.music = v));
      this.slider(sound, '音效', () => s.effects, (v) => (s.effects = v));
      this.slider(sound, '界面音效', () => s.ui, (v) => (s.ui = v));
      const picture = this.group('画面');
      this.chips(picture, '画质', QUALITY_LABELS, () => s.quality, (v) => (s.quality = v));
      this.chips(picture, '演出速度', SHOW_SPEEDS.map((v) => [v, `${v}×`] as const), () => s.showSpeed, (v) => (s.showSpeed = v));
      const comfort = this.group('舒适');
      this.toggle(comfort, '减少镜头运动', () => s.reduceMotion, (v) => (s.reduceMotion = v));
      this.toggle(comfort, '屏幕震动', () => s.screenShake, (v) => (s.screenShake = v));
      this.toggle(comfort, '触感反馈', () => s.haptics, (v) => (s.haptics = v));
      const language = this.group('语言');
      this.chips(language, '语言', [['zh-CN', '简体中文']] as const, () => s.language, (v) => (s.language = v));
    });
  }

  showSaveConflict(fromPause: boolean, choice: SaveConflict, changed = false): void {
    this.page('push', () => {
      this.conflict = choice;
      this.head('当前进度尚未保存', null);
      const format = ({ stage, totalEarned, popcorn }: SaveConflict['current']) =>
        `${STAGES[stage]?.name ?? '月亮'} · 累计 ${formatAmount(totalEarned)} 粒 · 剩余 ${formatAmount(popcorn)} 粒`;
      const source = choice.source === 'backup' ? '备份' : choice.source === 'rescue' ? '退出时的存档' : '原存档';
      el('p', 'menu-sub', this.panel, `当前进度　${format(choice.current)}`);
      el('p', 'menu-sub', this.panel, `${source}　${format(choice.stored)}`);
      if (choice.migrated) el('p', 'menu-sub', this.panel, '旧版存档会从头开始，保留成就和图鉴。');
      el('p', 'menu-sub', this.panel, '恢复会替换当前进度。保留当前进度可继续游玩，自动保存仍暂停。');
      const note = el('p', 'menu-status', this.panel, changed ? '进度已变化，请重新核对并下载。' : '恢复前请先下载当前进度。');
      note.setAttribute('role', 'status');
      const row = el('div', 'dialog-actions', this.panel);
      const keep = el('button', 'btn', row, '保留当前进度');
      keep.dataset.action = 'keep-session';
      pressable(keep, { action: () => this.showSaves(fromPause, '已保留当前进度。离开前请下载存档。') });
      const download = el('button', 'btn is-quiet', row, '下载当前进度');
      download.dataset.action = 'backup-session';
      const restore = el('button', 'btn is-quiet is-danger', row, '已备份，确认恢复');
      restore.dataset.action = 'restore-save';
      restore.disabled = true;
      pressable(download, {
        action: () => {
          restore.disabled = true;
          const backup = choice.exportBackup();
          if (!backup) {
            note.textContent = '未能备份当前进度，请保留进度并重新读取。';
            return false;
          }
          try {
            downloadSave(backup, 'popcorn-session.txt');
            note.textContent = '请确认已收到备份文件，再恢复存档。';
            restore.disabled = false;
          } catch {
            note.textContent = '下载失败，请保留当前进度。';
            return false;
          }
        },
      });
      pressable(restore, {
        action: () => {
          if (this.locked || restore.disabled || this.conflict !== choice) return false;
          this.locked = keep.disabled = download.disabled = restore.disabled = true;
          note.textContent = '正在核对存档…';
          void this.host.retryLoadSave(choice).then((result) => {
            this.locked = false;
            if (result.status === 'conflict') this.showSaveConflict(fromPause, result, true);
            else this.showSaves(fromPause, retryMessage(result));
          });
        },
      });
    });
  }

  showSaves(fromPause: boolean, message = ''): void {
    this.page('push', () => {
      this.head('存档管理', this.back(fromPause));
      this.saveNote('游戏会自动保存。下载存档可在其他浏览器继续。');
      const box = el('textarea', 'menu-text', this.panel);
      box.spellcheck = false;
      box.placeholder = '粘贴存档文本或选择文件，核对后点“导入”。';
      box.setAttribute('aria-label', '存档文本');
      const status = el('p', 'menu-status', this.panel, message);
      status.setAttribute('role', 'status');
      let edit = 0;
      box.addEventListener('input', () => {
        edit += 1;
        status.textContent = savePreview(box.value);
      });
      const say = (text: string): void => {
        status.textContent = text;
        play(status, [{ opacity: 0, transform: 'translateY(-0.4rem)' }, { opacity: 1, transform: 'none' }], MOTION.fade);
      };
      const row = el('div', 'menu-actions', this.panel);
      const add = (label: string, quiet: boolean, action: () => boolean | void): HTMLButtonElement => {
        const button = el('button', `btn${quiet ? ' is-quiet' : ''}`, row, label);
        pressable(button, { action });
        return button;
      };
      add('导出', false, () => {
        const current = ++edit;
        box.value = this.host.exportSave();
        box.select();
        say('存档已显示在上方。');
        void navigator.clipboard?.writeText(box.value).then(
          () => current === edit && say('存档已复制到剪贴板。'),
          () => current === edit && say('存档已显示在上方，可以手动复制。'),
        );
      }).dataset.action = 'export';
      add('下载文件', true, () => downloadSave(this.host.exportSave(), 'popcorn-save.txt'));
      const picker = el('input', '', this.panel);
      picker.type = 'file';
      picker.accept = '.txt,text/plain';
      picker.hidden = true;
      add('选择文件', true, () => picker.click());
      picker.addEventListener('change', async () => {
        const file = picker.files?.[0];
        if (!file) return;
        picker.value = '';
        const current = ++edit;
        // Never leave the previous file ready for import while a new selection is being read.
        box.value = '';
        status.textContent = '';
        // A complete save is a few KB. Don't read an unrelated large file into the text area.
        if (file.size > 1024 * 1024) return say('文件太大，请选择下载的存档文件。');
        try {
          const text = await file.text();
          if (current !== edit) return;
          box.value = text;
          say(savePreview(text) || '文件里没有存档。');
        } catch {
          if (current === edit) say('无法读取文件，请重新选择。');
        }
      });
      const importButton = add('导入', true, () => {
        edit += 1;
        if (!box.value.trim()) {
          say('请粘贴存档文本或选择文件。');
          return false;
        }
        busy(true);
        void this.host.importSave(box.value).then((error) => {
          if (error) {
            busy(false);
            say(LOAD_ERRORS[error]);
            feedback.deny();
          } else this.host.reload();
        });
      });
      importButton.dataset.action = 'import';
      if (this.host.isWriteProtected()) {
        const retryButton = add('重新读取', true, () => {
          edit += 1;
          busy(true);
          say('正在重新读取存档…');
          void this.host.retryLoadSave().then((outcome) => {
            busy(false);
            if (outcome.status === 'conflict') return this.showSaveConflict(fromPause, outcome);
            if (!outcome.writeProtected) retryButton.remove();
            else feedback.deny();
            say(retryMessage(outcome));
          });
        });
        retryButton.dataset.action = 'retry-save';
      }
      // The one thing here that cannot be undone sits apart, in red, and has to be held.
      const danger = el('div', 'menu-danger', this.panel);
      const wipe = el('button', 'btn is-quiet is-danger is-hold', danger, '按住清空存档');
      wipe.dataset.action = 'wipe';
      const busy = (on: boolean): void => {
        this.locked = on;
        box.readOnly = on;
        for (const button of this.panel.querySelectorAll('button')) button.disabled = on;
        importButton.disabled = on || !this.host.canImport();
        const protectedSave = this.host.isWriteProtected();
        wipe.disabled = on || protectedSave;
        wipe.textContent = protectedSave ? '旧存档未确认，无法清空' : '按住清空存档';
        row.setAttribute('aria-busy', String(on));
      };
      busy(false);
      this.cancelWipe = pressable(wipe, {
        holdMs: WIPE_HOLD_MS,
        action: () => {
          if (this.locked || this.host.isWriteProtected()) return false;
          busy(true);
          feedback.heavy();
          void this.host.wipeSave().then((cleared) => {
            if (cleared) this.host.reload();
            else {
              busy(false);
              say('清空失败，进度仍在。请检查浏览器权限后重试。');
              feedback.deny();
            }
          });
        },
        onHoldProgress: (progress) => {
          wipe.style.setProperty('--hold', String(progress));
          if (progress > 0 && progress < 1) status.textContent = '清空后无法恢复，包括成就和图鉴。';
          if (progress === 0) status.textContent = savePreview(box.value);
        },
      });
    });
  }
}
