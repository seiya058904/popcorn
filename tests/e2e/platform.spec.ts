import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { parseSave, serializeSave } from '../../src/sim/save.ts';
import { createState } from '../../src/sim/state.ts';
import { STAGES } from '../../src/content/stages.ts';
import type { Game } from '../../src/game.ts';
import type { QaApi } from '../../src/debug/index.ts';

type QaWindow = Window & { __pop: QaApi };
/** The few private members these tests need to drive directly. */
type GameInternals = Pick<Game, 'stop' | 'settings' | 'stage' | 'simSteps'> & { watchPerformance(seconds: number): void; lastTimestamp: number };
type TestWindow = QaWindow & { clockShift: number; pageVisibility: DocumentVisibilityState };

const ready = (page: Page): Promise<unknown> => page.waitForFunction(() => Boolean((window as unknown as Partial<QaWindow>).__pop));
const qa = <T>(page: Page, body: (api: QaApi) => T): Promise<Awaited<T>> =>
  page.evaluate(`(${body.toString()})(window.__pop)`) as Promise<Awaited<T>>;

const open = async (page: Page, query = 'play=1'): Promise<void> => {
  await page.goto(`/?${query}`);
  await ready(page);
};

const earnAndBuy = (page: Page): Promise<void> =>
  qa(page, (api) => {
    api.earn(900);
    api.buy(0, 5);
    return api.game.saves.save();
  });

/** Writes garbage into the given slots, and stops the page from saving over it on the way out. */
const corrupt = (page: Page, slots: string[]): Promise<void> =>
  page.evaluate(
    (names) =>
      new Promise<void>((resolve, reject) => {
        (window as unknown as QaWindow).__pop.game.saves.disable();
        localStorage.removeItem('pop-popcorn:rescue');
        const request = indexedDB.open('pop-popcorn', 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const tx = request.result.transaction('saves', 'readwrite');
          for (const slot of names) tx.objectStore('saves').put('{"broken', slot);
          tx.oncomplete = () => {
            request.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    slots,
  );

test('recovering the first backup after Earth still allows restarting', async ({ page }) => {
  await open(page);
  const backup = await page.evaluate(async (threshold) => {
    const api = (window as unknown as QaWindow).__pop;
    api.game.stop();
    api.set({ stage: 4, totalEarned: threshold, flavors: 12 });
    api.game.sim.step(1 / 60);
    await api.game.saves.save();
    return new Promise<string>((resolve, reject) => {
      const request = indexedDB.open('pop-popcorn', 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const read = request.result.transaction('saves').objectStore('saves').get('backup');
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
        request.result.close();
      };
    });
  }, STAGES.at(-1)!.threshold);
  expect(JSON.parse(JSON.parse(backup).body)).toMatchObject({ stage: STAGES.length, ended: true, flavors: 12 });
  await corrupt(page, ['main']);
  await page.reload();
  await ready(page);
  await expect(page.getByRole('dialog', { name: '存档出了点状况' })).toContainText('已从备份恢复');
  await page.getByRole('button', { name: '知道了' }).click();
  await expect(page.locator('[data-action="restart"]')).toBeVisible();
  expect(await qa(page, ({ game }) => game.sim.nextRunState()?.legacy.runs)).toBe(1);
});

test('a put that succeeds but whose transaction aborts keeps the rescue copy', async ({ page }) => {
  await open(page);
  const rescue = await qa(page, async ({ game }) => {
    game.stop();
    await game.saves.save();
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      performance.mark('idb-reopen');
      return open.apply(this, args);
    };
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (key === 'main') request.addEventListener('success', () => this.transaction.abort());
      return request;
    };
    try {
      game.saves.saveForExit();
      await game.saves.save();
      return localStorage.getItem('pop-popcorn:rescue');
    } finally {
      IDBObjectStore.prototype.put = put;
    }
  });
  expect(rescue).toContain('pop-popcorn-save');
  await expect(page.locator('.menu-button')).toHaveAttribute('title', /自动保存失败/);
  await qa(page, ({ game }) => game.saves.save());
  await expect(page.locator('.menu-button')).not.toHaveClass(/has-warning/);
  expect(await page.evaluate(() => performance.getEntriesByName('idb-reopen').length)).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('pop-popcorn:rescue'))).toBeNull();
});

test('a space charge ignores unrelated releases and cancels when the camera takes over', async ({ page }) => {
  await open(page);
  await qa(page, (api) => api.set({ stage: 1, totalEarned: 5000 }));
  await page.keyboard.down('Space');
  expect(await qa(page, (api) => api.game.sim.cannonHeld)).toBe(true);
  await page.mouse.click(420, 400);
  expect(await qa(page, (api) => api.game.sim.cannonHeld)).toBe(true);
  await page.keyboard.press('p');
  await expect(page.locator('#ui')).toHaveClass(/is-photo/);
  await page.keyboard.up('Space');
  expect(await qa(page, (api) => [api.game.sim.cannonHeld, api.game.sim.state.stats.cannonShots])).toEqual([false, 0]);
});

test('Enter operates the focused gauge and only its own release fires', async ({ page }) => {
  await open(page);
  await qa(page, (api) => { api.set({ stage: 1, totalEarned: 5000 }); api.advance(0.21); });
  const gauge = page.getByRole('button', { name: /爆米花炮，按住/ });
  await gauge.focus();
  await page.keyboard.down('Enter');
  await qa(page, api => api.advance(0.38));
  await page.keyboard.press('Space');
  expect(await qa(page, api => api.game.sim.cannonHeld)).toBe(true);
  await page.keyboard.up('Enter');
  expect(await qa(page, api => api.game.sim.state.stats.cannonShots)).toBe(1);
});

test('the system reduced-motion preference starts the game calm', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const state = await qa(page, (api) => ({
    reduce: api.game.settings.reduceMotion,
    shake: api.game.settings.screenShake,
    flash: api.game.impact.prefs.flash,
    world: api.game.world.reduceMotion,
  }));
  expect(state).toEqual({ reduce: true, shake: false, flash: 0.35, world: true });
});

test('automatic quality softens the picture, then steps down, and respects an explicit choice', async ({ page }) => {
  await open(page);
  const result = await page.evaluate(() => {
    const game = (window as unknown as QaWindow).__pop.game as unknown as GameInternals;
    game.stop();
    const look = (): string => `${game.stage.quality.tier}@${game.stage.dynamicScale}`;
    game.settings.quality = 'auto';
    game.stage.setQuality('high');
    const slow: string[] = [];
    // Each step needs two slow windows of 120 frames.
    for (let step = 0; step < 3; step += 1) {
      for (let i = 0; i < 240; i += 1) game.watchPerformance(0.05);
      slow.push(look());
    }
    // A long smooth stretch earns the sharper picture back, one step at a time.
    game.stage.setDynamicScale(0.85);
    for (let i = 0; i < 120 * 40; i += 1) game.watchPerformance(1 / 60);
    const recovered = look();
    game.stage.setQuality('high');
    game.settings.quality = 'high';
    for (let i = 0; i < 480; i += 1) game.watchPerformance(0.05);
    return { slow, recovered, explicit: look() };
  });
  expect(result).toEqual({ slow: ['high@0.85', 'high@0.72', 'medium@1'], recovered: 'medium@1', explicit: 'high@1' });
});

test('a hidden tab saves, and coming back pays for the time away exactly once', async ({ page }) => {
  await open(page);
  await earnAndBuy(page);
  const result = await page.evaluate(async () => {
    const win = window as unknown as TestWindow;
    const { game } = win.__pop;
    const realNow = Date.now.bind(Date);
    win.clockShift = 0;
    win.pageVisibility = 'visible';
    Date.now = () => realNow() + win.clockShift;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => win.pageVisibility });
    const change = (state: DocumentVisibilityState): void => {
      win.pageVisibility = state;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    const savedBefore = game.sim.state.savedAt;
    await new Promise((resolve) => setTimeout(resolve, 20));
    change('hidden');
    const savedOnHide = game.sim.state.savedAt > savedBefore;
    win.clockShift = 3_600_000;
    const before = game.sim.state.totalEarned;
    change('visible');
    const paid = game.sim.state.totalEarned - before;
    const steady = game.sim.state.totalEarned;
    change('hidden');
    change('visible');
    return { savedOnHide, paid, again: game.sim.state.totalEarned - steady };
  });
  expect(result.savedOnHide).toBe(true);
  expect(result.paid).toBeGreaterThan(0);
  expect(result.again).toBeLessThan(result.paid / 100);
});

test('two returns while paused pay straight away but leave the keyboard and one receipt for later', async ({ page }) => {
  await open(page);
  await earnAndBuy(page);
  await page.keyboard.press('Escape');
  const pause = page.getByRole('dialog', { name: '暂停一下' });
  await expect(pause).toBeVisible();
  const result = await qa(page, ({ game }) => {
    let now = Date.now();
    Date.now = () => now;
    const change = (value: string) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    const before = game.sim.state.stats.offlineCollected;
    for (const seconds of [90, 120]) {
      change('hidden');
      now += seconds * 1000;
      change('visible');
    }
    return {
      paid: game.sim.state.stats.offlineCollected - before,
      due: 210 * game.sim.derived.baseRate * game.sim.derived.offlineRate,
    };
  });
  expect(result.paid).toBeCloseTo(result.due);
  const receipt = page.getByRole('dialog', { name: '欢迎回来' });
  await expect(receipt).toHaveCount(0);
  await page.keyboard.press('Tab');
  expect(await pause.evaluate(el => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(receipt).toBeVisible();
  await expect(receipt).toContainText('3 分钟');
  await page.keyboard.press('Escape');
  await expect(receipt).toBeHidden();
  await expect(pause).toBeHidden();
  expect(await qa(page, ({ game }) => game.sim.state.stats.offlineCollected)).toBeCloseTo(result.due);
});

test('automatic quality can recover a whole tier and a manual selection clears a temporary downscale', async ({ page }) => {
  await open(page);
  const result = await qa(page, ({ game }) => {
    game.stop();
    const observed = game as unknown as GameInternals & { autoTier: string };
    game.stage.setQuality('medium');
    observed.autoTier = 'high';
    game.settings.quality = 'auto';
    for (let i = 0; i < 120 * 80; i++) observed.watchPerformance(1 / 60);
    const tier = game.stage.quality.tier;
    for (let i = 0; i < 245; i++) observed.watchPerformance(1 / 15);
    const temporary = game.stage.dynamicScale;
    game.settings.quality = 'high';
    game.applySettings();
    return { tier, temporary, manual: game.stage.dynamicScale };
  });
  expect(result).toEqual({ tier: 'high', temporary: 0.85, manual: 1 });
});

test('a cold cut waits for the driver without blocking play and honours a queued skip', async ({ page }) => {
  await open(page, 'play=1&quality=low');
  const during = await qa(page, (api) => {
    const { stage, world, sim } = api.game;
    api.set({ stage: 2, totalEarned: 100e9 });
    world.update(0);
    const ready = stage.programsReady;
    const preload = stage.preload;
    let synchronousUploads = 0;
    stage.programsReady = () => false;
    stage.preload = () => { synchronousUploads++; };
    api.earn(250e9);
    sim.step(1 / 60);
    for (let i = 0; i < 80; i++) world.update(1 / 60);
    api.skipTransition();
    const waiting = world.inTransition;
    stage.programsReady = ready;
    stage.preload = preload;
    return { synchronousUploads, waiting, stage: sim.state.stage };
  });
  expect(during).toEqual({ synchronousUploads: 0, waiting: true, stage: 3 });
  await page.waitForFunction(() => {
    const { world } = (window as unknown as QaWindow).__pop.game;
    return world.current?.spec.id === 3 && !world.inTransition;
  });
  expect(await qa(page, ({ game }) => game.world.current!.probe.started)).toBe(false);
});

test('a timed-out cut leaves the reflection views for later frames', async ({ page }) => {
  await open(page, 'play=1&quality=high');
  const cut = await qa(page, api => {
    const { stage, world, sim } = api.game;
    api.set({ stage: 2, totalEarned: 100e9 });
    world.update(0);
    const ready = stage.programsReady;
    stage.programsReady = () => false;
    try {
      api.earn(250e9);
      sim.step(1 / 60);
      api.skipTransition();
      // Outlast the driver's grace period with the scene still compiling.
      for (let i = 0; i < 200 && world.inTransition; i++) world.update(1 / 60);
      const room = world.current!;
      return { stage: room.spec.id, started: room.probe.started, waiting: world.inTransition };
    } finally {
      stage.programsReady = ready;
    }
  });
  expect(cut).toEqual({ stage: 3, started: false, waiting: false });
  await page.waitForFunction(() => (window as unknown as QaWindow).__pop.game.world.current?.probe.ready);
});

test('closing a background tab preserves the whole absence through the next load', async ({ page }) => {
  await open(page);
  await earnAndBuy(page);
  const { later, expected } = await qa(page, ({ game }) => {
    const now = Date.now();
    let time = now;
    Date.now = () => time;
    Object.defineProperty(document, 'visibilityState', { value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    time += 600_000;
    const { baseRate, offlineRate } = game.sim.derived;
    return { later: time, expected: baseRate * offlineRate * 600 };
  });
  // Real pagehide follows visibilitychange ten minutes later, with no intervening return.
  await page.goto('about:blank');
  await page.addInitScript((now) => { Date.now = () => now; }, later);
  await open(page);
  await expect(page.locator('.dialog h2')).toHaveText('欢迎回来');
  expect(await qa(page, ({ game }) => game.sim.state.stats.offlineCollected)).toBeCloseTo(expected);
  await page.reload();
  await ready(page);
  expect(await qa(page, ({ game }) => game.sim.state.stats.offlineCollected)).toBeCloseTo(expected);
  await expect(page.locator('.dialog h2')).toHaveCount(0);
});

test('coming back to a busy late scene after ten minutes away is smooth: one welcome back, no long frames', async ({ page }, testInfo) => {
  await open(page);
  await qa(page, (api) => {
    api.set({ stage: 3, totalEarned: 5e13, popcorn: 1e15 });
    for (const unit of [0, 10, 1, 2, 11, 3, 4, 12, 5, 6, 13, 7]) api.buy(unit, 40);
    api.set({ frenzy: 30 });
    return api.game.saves.save();
  });
  // Let the scene settle in before leaving.
  await page.waitForFunction(() => !(window as unknown as QaWindow).__pop.game.world.inTransition);
  await page.waitForTimeout(1500);
  const result = await page.evaluate(async () => {
    const win = window as unknown as TestWindow;
    const { game } = win.__pop;
    const realNow = Date.now.bind(Date);
    win.clockShift = 0;
    win.pageVisibility = 'visible';
    Date.now = () => realNow() + win.clockShift;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => win.pageVisibility });
    const change = (state: DocumentVisibilityState): void => {
      win.pageVisibility = state;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    change('hidden');
    win.clockShift = 10 * 60_000;
    const before = game.sim.state.totalEarned;
    change('visible');
    const paid = game.sim.state.totalEarned - before;
    const frames = await win.__pop.sampleFrames(3);
    return { paid, long: frames.filter((ms) => ms > 50) };
  });
  expect(result.paid).toBeGreaterThan(0);
  // Timing is judged on the GPU-backed run, as in feel.spec.ts: elsewhere this scene is slow throughout.
  if (testInfo.project.name === 'chromium') expect(result.long).toEqual([]);
  // The time away is paid in one sum and said in one dialog.
  await expect(page.locator('.dialog h2', { hasText: '欢迎回来' })).toHaveCount(1);
  await expect(page.locator('.dialog h2', { hasText: '欢迎回来' })).toBeVisible();
});

test('a long stall between frames does not fast-forward the simulation', async ({ page }) => {
  await open(page);
  const steps = await page.evaluate(async () => {
    const game = (window as unknown as QaWindow).__pop.game as unknown as GameInternals;
    const before = game.simSteps;
    game.lastTimestamp = performance.now() - 120_000;
    await new Promise((resolve) => setTimeout(resolve, 200));
    return game.simSteps - before;
  });
  expect(steps).toBeLessThan(30);
});

test('with both saves damaged the game explains itself and stays playable', async ({ page }) => {
  await open(page);
  await earnAndBuy(page);
  await corrupt(page, ['main', 'backup']);
  await page.reload();
  await ready(page);
  await expect(page.locator('.dialog h2')).toHaveText('存档出了点状况');
  expect(await qa(page, (api) => api.game.sim.state.owned[0])).toBe(0);
  expect(await qa(page, (api) => api.game.saves.isWriteProtected)).toBe(true);
  await qa(page, (api) => api.click(400, 300));
  expect(await qa(page, (api) => api.game.sim.state.stats.clicks)).toBe(1);
});

test('transient IndexedDB read failure blocks overwrites across all save paths until retry recovers the original save', async ({ page, context }) => {
  await open(page);
  await earnAndBuy(page);
  await page.evaluate(() => {
    (window as unknown as QaWindow).__pop.game.saves.disable();
    localStorage.removeItem('pop-popcorn:rescue');
  });

  // Inject a toggleable IndexedDB read failure on main and backup slots for the next load.
  await page.addInitScript(() => {
    const win = window as unknown as { __failSaveReads?: boolean };
    win.__failSaveReads = true;
    const origGet = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key: IDBValidKey) {
      const request = origGet.call(this, key);
      if (win.__failSaveReads && (key === 'main' || key === 'backup')) {
        request.addEventListener('success', () => {
          try {
            this.transaction.abort();
          } catch {
            // Transaction may already be aborting.
          }
        });
      }
      return request;
    };
  });

  // Load the real title screen (no play=1): must prompt instead of silently opening a writable new game.
  await page.goto('/');
  await ready(page);
  await expect(page.getByRole('dialog', { name: '存档读取失败' })).toBeVisible();
  await expect(page.locator('[data-action="confirm-overwrite"]')).toHaveCount(0);
  expect(await qa(page, ({ game }) => ({ owned: game.sim.state.owned[0], protected: game.saves.isWriteProtected }))).toEqual({
    owned: 0,
    protected: true,
  });
  await page.locator('[data-action="play-protected"]').click();
  await page.locator('[data-action="start"]').click();

  // Storage recovers, and timer / event / pause / exit saves all run while still write-protected.
  const duringProtected = await qa(page, async ({ game }) => {
    (window as unknown as { __failSaveReads?: boolean }).__failSaveReads = false;
    game.sim.state.popcorn = 1;
    game.saves.tick(35);
    await game.saves.save();
    game.setPaused(true);
    game.setPaused(false);
    game.saves.saveForExit();
    await game.saves.save();
    return {
      protected: game.saves.isWriteProtected,
      rescue: localStorage.getItem('pop-popcorn:rescue'),
    };
  });
  expect(duringProtected).toEqual({ protected: true, rescue: null });

  // The temporary game owns the same lock as a healthy session.
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.locator('.boot-note')).toContainText('原来的标签页');
  await second.close();
  await page.bringToFront();
  await page.keyboard.press('Escape');
  await page.locator('.menu-item', { hasText: '存档管理' }).click();
  await expect(page.locator('.menu-sub')).toContainText('已暂停自动保存');
  const action = (name: string) => page.locator(`.dialog.menu [data-action="${name}"]`);
  const snapshot = () => qa(page, ({ game }) => game.sim.state);
  const current = await snapshot();
  await expect(action('wipe')).toBeDisabled();
  await expect(action('import')).toBeDisabled();
  await action('retry-save').click();
  await expect(page.locator('.dialog.menu h2')).toHaveText('当前进度尚未保存');
  await expect(action('restore-save')).toBeDisabled();
  await action('keep-session').click();
  await expect(action('wipe')).toBeDisabled();
  expect(await snapshot()).toEqual(current);
  await action('retry-save').click();
  const [file] = await Promise.all([page.waitForEvent('download'), action('backup-session').click()]);
  expect(file.suggestedFilename()).toBe('popcorn-session.txt');
  const exported = parseSave(readFileSync(await file.path(), 'utf8'));
  if (!exported.ok) throw Error('Invalid session export');
  expect(exported.state).toEqual({ ...current, savedAt: exported.state.savedAt });
  expect(await snapshot()).toEqual(current);
  await action('restore-save').click();
  await expect(page.locator('.menu-status')).toContainText('存档已重新读取');
  await expect(action('wipe')).toBeEnabled();
  expect(await qa(page, ({ game }) => ({ owned: game.sim.state.owned[0], protected: game.saves.isWriteProtected }))).toEqual({
    owned: 5,
    protected: false,
  });

  // Subsequent normal save works and persists across a clean reload.
  await page.keyboard.press('Escape');
  await qa(page, (api) => {
    api.earn(500);
    api.buy(0, 1);
    return api.game.saves.save();
  });
  await page.reload();
  await ready(page);
  await page.evaluate(() => { (window as unknown as { __failSaveReads?: boolean }).__failSaveReads = false; });
  await page.locator('.dialog-veil.is-open [data-action="retry-save"]').click();
  await expect(page.locator('[data-action="start"]')).toHaveText('继续这一锅');
  expect(await qa(page, ({ game }) => game.sim.state.owned[0])).toBe(6);
});

test('progress survives leaving the page and closing the tab', async ({ page, context }) => {
  await open(page);
  await earnAndBuy(page);
  // Leaving by navigation relies on the save made as the page goes away.
  await qa(page, (api) => api.buy(0, 1));
  await page.goto('about:blank');
  await open(page);
  expect(await qa(page, (api) => api.game.sim.state.owned[0])).toBe(6);
  await qa(page, (api) => api.game.saves.save());
  await page.close();
  const reopened = await context.newPage();
  await open(reopened);
  expect(await qa(reopened, (api) => api.game.sim.state.owned[0])).toBe(6);
});

test('an older local fallback never hides the primary database or undoes a wipe', async ({ page }) => {
  await open(page);
  await qa(page, ({ game }) => {
    localStorage.setItem('pop-popcorn:main', game.saves.exportText());
    localStorage.removeItem('pop-popcorn:source'); // profile from before source tracking
  });
  await earnAndBuy(page);
  await qa(page, ({ game }) => game.saves.disable());
  await page.reload();
  await ready(page);
  expect(await qa(page, ({ game }) => game.sim.state.owned[0])).toBe(5);
  expect(await qa(page, ({ game }) => game.saves.wipe())).toBe(true);
  await page.reload();
  await ready(page);
  expect(await qa(page, ({ game }) => game.sim.state.owned[0])).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('pop-popcorn:source'))).toBe('db');
});

const blockDbOnDemand = (page: Page) =>
  page.addInitScript(() => {
    if (location.search.includes('blockDb')) {
      Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('blocked', 'SecurityError'); } });
    }
  });

test('a known local replacement while IndexedDB is blocked survives access returning on reload', async ({ page }) => {
  await blockDbOnDemand(page);
  await page.addInitScript(() => {
    if (location.search.includes('blockDb')) localStorage.setItem('pop-popcorn:source', 'local');
  });
  await open(page, 'play=1&blockDb');
  await earnAndBuy(page);
  expect(await qa(page, ({ game }) => game.saves.importText(game.saves.exportText()))).toBeNull();
  await open(page);
  expect(await qa(page, ({ game }) => game.sim.state.owned[0])).toBe(5);
  expect(await qa(page, ({ game }) => game.saves.wipe())).toBe(true);
  await page.reload();
  await ready(page);
  expect(await qa(page, ({ game }) => game.sim.state.owned[0])).toBe(0);
});

test('a blocked primary database cannot fork a saved game into empty fallback slots', async ({ page }) => {
  await blockDbOnDemand(page);
  await open(page);
  await earnAndBuy(page);
  await open(page, 'play=1&blockDb');
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu-sub')).toContainText('请下载存档');
  expect(await qa(page, ({ game }) => game.saves.wipe())).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('pop-popcorn:main'))).toBeNull();
  await open(page);
  expect(await qa(page, ({ game }) => game.sim.state.owned[0])).toBe(5);
});

test('an unmarked, inaccessible database cannot be mistaken for an empty game', async ({ page }) => {
  await blockDbOnDemand(page);
  await open(page, 'play=1&blockDb');
  expect(await qa(page, ({ game }) => game.saves.isWriteProtected)).toBe(true);
  await earnAndBuy(page);
  expect(await page.evaluate(() => localStorage.getItem('pop-popcorn:main'))).toBeNull();
});

test('unexpected IndexedDB records stay protected even when they read as undefined', async ({ page }) => {
  await open(page);
  await qa(page, ({ game }) => game.saves.disable());
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('pop-popcorn', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const tx = request.result.transaction('saves', 'readwrite');
      tx.objectStore('saves').put(undefined, 'main');
      tx.oncomplete = () => { request.result.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }));
  await page.goto('/');
  await ready(page);
  await expect(page.getByRole('dialog', { name: '存档读取失败' })).toBeVisible();
  expect(await qa(page, ({ game }) => game.saves.wipe())).toBe(false);
  await page.locator('[data-action="retry-save"]').click();
  await expect(page.locator('[data-action="play-protected"]')).toBeEnabled();
  expect(await qa(page, ({ game }) => game.saves.isWriteProtected)).toBe(true);
});

test('a known local save stays exportable when quota runs out', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.addInitScript(() => {
    if (!localStorage.getItem('pop-popcorn:source')) localStorage.setItem('pop-popcorn:source', 'local');
    Object.defineProperty(navigator, 'locks', { get() { throw new DOMException('blocked', 'SecurityError'); } });
    Object.defineProperty(window, 'indexedDB', {
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
  });
  await open(page);
  await earnAndBuy(page);
  expect(await page.evaluate(() => localStorage.getItem('pop-popcorn:main') !== null)).toBe(true);
  await page.reload();
  await ready(page);
  expect(await qa(page, (api) => api.game.sim.state.owned[0])).toBe(5);

  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('blocked', 'QuotaExceededError');
    };
  });
  await page.reload();
  await ready(page);
  await qa(page, (api) => {
    api.earn(100);
    return api.game.saves.save();
  });
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu-sub')).toContainText('请下载存档');
  await page.locator('.menu-item', { hasText: '存档管理' }).click();
  await expect(page.locator('.menu-sub')).toContainText('请下载存档');
  await page.locator('[data-action="export"]').click();
  await expect(page.locator('.menu-text')).toHaveValue(/pop-popcorn-save/);
  expect(problems).toEqual([]);
});

test('a main-only read abort leaves writable slots, rescue and the current run untouched on hold and retry', async ({ page }) => {
  await open(page);
  await earnAndBuy(page);
  await qa(page, ({ game }) => game.saves.disable());
  const rescue = serializeSave({ ...createState(), popcorn: 33, savedAt: Date.now() });
  await page.evaluate(text => localStorage.setItem('pop-popcorn:rescue', text), rescue);
  await page.addInitScript(() => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      const request = get.call(this, key);
      if (key === 'main') request.addEventListener('success', () => this.transaction.abort());
      return request;
    };
    const tx = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      if (args[1] === 'readwrite') performance.mark('save-mutation');
      return tx.apply(this, args);
    };
  });
  await page.goto('/');
  await ready(page);
  await page.locator('[data-action="play-protected"]').click();
  await page.locator('[data-action="start"]').click();
  await page.mouse.click(420, 400);
  await page.keyboard.press('Escape');
  await page.locator('.menu-item', { hasText: '存档管理' }).click();
  const wipe = page.locator('[data-action="wipe"]');
  await expect(wipe).toBeDisabled();
  await expect(wipe).toContainText('无法清空');
  const before = await qa(page, ({ game }) => game.sim.state);
  expect(before.popcorn).toBeGreaterThan(33);
  await wipe.hover();
  await page.mouse.down();
  await page.waitForTimeout(1300);
  await page.mouse.up();
  expect(await qa(page, ({ game }) => game.saves.wipe())).toBe(false);
  await page.locator('.dialog.menu [data-action="retry-save"]').click();
  await expect(page.locator('.menu-status')).toContainText('仍然无法读取');
  await expect(wipe).toBeDisabled();
  expect(await qa(page, ({ game }) => game.sim.state)).toEqual(before);
  expect(await page.evaluate(() => localStorage.getItem('pop-popcorn:rescue'))).toBe(rescue);
  expect(await page.evaluate(() => performance.getEntriesByName('save-mutation').length)).toBe(0);
});

test('a failed GPU readback still completes the three room reflections', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    // Three rejects its asynchronous pixel read when the GPU fence fails.
    const gl = WebGL2RenderingContext.prototype;
    const wait = gl.clientWaitSync;
    gl.clientWaitSync = function () {
      gl.clientWaitSync = wait;
      performance.mark('failed-fence');
      return this.WAIT_FAILED;
    };
  });
  await open(page, 'play=1&quality=ultra');
  await page.waitForFunction(() => (window as unknown as QaWindow).__pop.game.world.current?.probe.maps[2]);
  expect(await page.evaluate(() => performance.getEntriesByName('failed-fence').length)).toBe(1);
  expect(await qa(page, ({ game }) => game.world.current?.probe.ready)).toBe(true);
  expect(errors).toEqual([]);
});

test('losing the graphics context reloads into the same game', async ({ page }) => {
  await open(page);
  await earnAndBuy(page);
  const reloaded = page.waitForEvent('load');
  await page.evaluate(() => {
    const gl = (window as unknown as QaWindow).__pop.game.stage.renderer.getContext();
    const lose = gl.getExtension('WEBGL_lose_context')!;
    lose.loseContext();
    setTimeout(() => lose.restoreContext(), 100);
  });
  await reloaded;
  await ready(page);
  expect(await qa(page, (api) => api.game.sim.state.owned[0])).toBe(5);
});

test('a browser without WebGL 2 gets a clear message instead of a blank page', async ({ page }) => {
  const crashes: string[] = [];
  page.on('pageerror', (error) => crashes.push(error.message));
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type === 'webgl2' ? null : (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  await page.goto('/');
  // The loading screen turns into the message; reloading would not help, so it offers no retry.
  await expect(page.locator('#boot.is-failed .boot-title')).toHaveText('这口锅点不着火');
  await expect(page.locator('#boot .boot-note')).toContainText('WebGL 2');
  await expect(page.locator('#boot .boot-retry')).toBeHidden();
  expect(crashes).toEqual([]);
});

test('a corrupted main save recovers a newer backup instead of rolling back to an older rescue copy', async ({ page }) => {
  await open(page);
  await earnAndBuy(page);
  await qa(page, ({ game }) => game.saves.disable());
  const now = Date.now();
  const newerBackup = serializeSave({ ...createState(), popcorn: 5555, totalEarned: 5555, owned: [9, ...createState().owned.slice(1)], savedAt: now });
  const staleRescue = serializeSave({ ...createState(), popcorn: 12, totalEarned: 12, owned: [1, ...createState().owned.slice(1)], savedAt: now - 60_000 });
  await page.evaluate(async ({ backup, rescue }) => {
    localStorage.setItem('pop-popcorn:rescue', rescue);
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('pop-popcorn', 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const tx = req.result.transaction('saves', 'readwrite');
        tx.objectStore('saves').put('{"corrupt', 'main');
        tx.objectStore('saves').put(backup, 'backup');
        tx.oncomplete = () => { req.result.close(); resolve(); };
        tx.onabort = () => reject(tx.error);
      };
    });
  }, { backup: newerBackup, rescue: staleRescue });
  await page.goto('/?play=1');
  await ready(page);
  expect(await qa(page, ({ game }) => ({ owned0: game.sim.state.owned[0], writeProtected: game.saves.isWriteProtected }))).toEqual({
    owned0: 9,
    writeProtected: false,
  });
});

test('wiping an IndexedDB save still succeeds when localStorage is full and source is already db', async ({ page }) => {
  await open(page);
  await earnAndBuy(page);
  expect(await page.evaluate(() => localStorage.getItem('pop-popcorn:source'))).toBe('db');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('quota', 'QuotaExceededError');
    };
  });
  expect(await qa(page, ({ game }) => game.saves.wipe())).toBe(true);
  await page.reload();
  await ready(page);
  expect(await qa(page, ({ game }) => game.sim.state.owned[0])).toBe(0);
});
