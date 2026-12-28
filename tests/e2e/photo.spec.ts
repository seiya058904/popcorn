import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { QaApi } from '../../src/debug/index.ts';

type QaWindow = Window & { __pop: QaApi };

const ready = (page: Page): Promise<unknown> => page.waitForFunction(() => Boolean((window as unknown as Partial<QaWindow>).__pop));
const qa = <T>(page: Page, body: (api: QaApi) => T): Promise<Awaited<T>> => page.evaluate(`(${body.toString()})(window.__pop)`) as Promise<Awaited<T>>;

/** A stove with three pans at work, so the count keeps climbing while the game runs. */
async function open(page: Page): Promise<void> {
  await page.goto('/?play=1');
  await ready(page);
  await qa(page, (api) => {
    api.set({ popcorn: 1000, totalEarned: 1000 });
    api.buy(0, 3);
    api.advance(2.5);
  });
}

const popcorn = (page: Page) => qa(page, (api) => api.game.sim.state.popcorn);
const ui = (page: Page) => page.locator('#ui');

/** The camera's angle down from straight up, round what it looks at, and its distance. */
const orbit = (page: Page) =>
  qa(page, (api) => {
    const photo = (api.game as unknown as { photo: { controls: { target: { x: number; y: number; z: number } } | null } }).photo;
    const camera = api.game.stage.camera.position;
    const target = photo.controls!.target;
    const dx = camera.x - target.x;
    const dy = camera.y - target.y;
    const dz = camera.z - target.z;
    const distance = Math.hypot(dx, dy, dz);
    return { polar: Math.acos(dy / distance), distance };
  });

test('photo mode opens from the pause menu, holds the economy, and Esc gives everything back', async ({ page }) => {
  await open(page);
  await page.locator('[data-action="menu"]').click();
  await page.locator('.menu-item', { hasText: '拍照模式' }).click();
  await expect(ui(page)).toHaveClass(/is-photo/);
  await expect(page.locator('.photo-bar')).toHaveCSS('opacity', '1');
  await expect(page.locator('.marquee')).toHaveCSS('opacity', '0');

  const held = await popcorn(page);
  await page.waitForTimeout(800);
  expect(await popcorn(page)).toBe(held);
  // Space does not charge the cannon, and Esc leaves photo mode instead of opening the pause menu.
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await expect(ui(page)).not.toHaveClass(/is-photo/);
  await expect(page.locator('.menu-veil')).not.toHaveClass(/is-open/);
  await expect.poll(() => popcorn(page)).toBeGreaterThan(held);
});

test('P opens photo mode, H hides the toolbar, and the shutter saves a PNG of the scene', async ({ page }) => {
  await open(page);
  await page.keyboard.press('p');
  await expect(ui(page)).toHaveClass(/is-photo/);
  await page.keyboard.press('h');
  await expect(ui(page)).toHaveClass(/is-photo-bare/);
  await page.keyboard.press('h');
  await expect(ui(page)).not.toHaveClass(/is-photo-bare/);

  const download = page.waitForEvent('download');
  await page.locator('[data-action="photo-shoot"]').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^popcorn-stove-\d{8}-\d{6}\.png$/);
  const bytes = readFileSync((await file.path())!);
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  expect(bytes.length).toBeGreaterThan(20000);

  await page.keyboard.press('p');
  await expect(ui(page)).not.toHaveClass(/is-photo/);
});

test('the photo camera turns and zooms, but never under the floor or far out of the scene', async ({ page }) => {
  await open(page);
  const home = await qa(page, (api) => api.game.stage.camera.position.toArray());
  await page.keyboard.press('p');
  const before = await orbit(page);
  // Drag far downward: the camera would swing under the scene if nothing stopped it.
  await page.mouse.move(640, 300);
  await page.mouse.down();
  await page.mouse.move(640, 700, { steps: 12 });
  await page.mouse.up();
  // Over the picture, not the toolbar along the bottom.
  await page.mouse.move(640, 360);
  for (let i = 0; i < 12; i += 1) await page.mouse.wheel(0, 600);
  await page.waitForTimeout(600);
  const after = await orbit(page);
  expect(after.polar).toBeLessThanOrEqual(Math.PI * 0.48 + 0.01);
  expect(after.distance).toBeLessThanOrEqual(before.distance * 1.6 + 0.01);
  expect(after.distance).toBeGreaterThan(before.distance * 1.05);

  // Leaving, the camera glides home.
  await page.keyboard.press('Escape');
  await expect
    .poll(async () => {
      const now = await qa(page, (api) => api.game.stage.camera.position.toArray());
      return Math.hypot(now[0]! - home[0]!, now[1]! - home[1]!, now[2]! - home[2]!);
    })
    .toBeLessThan(0.5);
});

test('the photo studio holds the save, switches all fifteen toys and returns to the same crop', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page);
  await page.keyboard.press('p');
  const studio = page.locator('[data-action="photo-studio"]');
  const model = page.locator('.studio-model');
  const trim = page.locator('.studio-trim');
  const motion = page.locator('[data-action="photo-motion"]');
  await studio.click();
  await expect(model.locator('option')).toHaveCount(1);
  await expect(trim).toBeDisabled();
  await expect(motion).toHaveText('播放');
  await motion.click();
  await expect(motion).toHaveText('慢放');
  await motion.click();
  await expect(motion).toHaveText('定格');
  await studio.click();
  // With the economy already stopped, arrange an entire unlocked collection.
  await qa(page, api => api.set({ owned: Array(15).fill(100) }));
  const shot = () => qa(page, ({ game }) => ({
    cam: game.stage.camera.position.toArray().map(n => +n.toFixed(4)),
    fov: game.stage.camera.fov,
    saturation: game.stage.post.params.saturation,
    steps: game.simSteps, time: game.visualTime,
    counts: [...game.sim.state.owned], popcorn: game.sim.state.popcorn, pokes: game.sim.state.stats.pokes,
  }));
  await page.locator('.photo-filters .seg-item').last().click();
  const before = await shot();
  expect(before.saturation).toBe(0);
  await studio.click();
  await expect(model.locator('option')).toHaveCount(15);
  await expect(trim.locator('option')).toHaveCount(6);
  const calls = () => qa(page, ({ game }) => game.stage.renderer.info.memory.geometries);
  const initial = await calls();
  for (let index = 0; index < 15; index++) {
    await model.selectOption(String(index));
    await expect(trim).toHaveValue('100');
  }
  await expect(model).toHaveValue('14');
  await page.getByRole('button', { name: '下一台', exact: true }).click();
  await expect(model).toHaveValue('9');
  await page.getByRole('button', { name: '下一台', exact: true }).click();
  await expect(model).toHaveValue('0');
  await trim.selectOption('10');
  await expect(trim).toHaveValue('10');
  await page.locator('[data-action="photo-orbit"]').click();
  await expect(page.locator('[data-action="photo-orbit"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#stage').click();
  await expect(page.locator('[data-action="photo-orbit"]')).toHaveAttribute('aria-pressed', 'false');
  const download = page.waitForEvent('download');
  await page.locator('[data-action="photo-shoot"]').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^popcorn-toy0-x10-\d{8}-\d{6}\.png$/);
  expect(readFileSync((await file.path())!).length).toBeGreaterThan(20000);
  // Only the current toy remains, including when it has glass and a sign of its own.
  expect(await calls()).toBeLessThan(initial + 12);
  await studio.click();
  await expect(ui(page)).not.toHaveClass(/is-studio/);
  expect(await shot()).toEqual(before);
});

test('exiting before the photo glide starts leaves the first frame under the pointer', async ({ page }) => {
  await page.goto('/?play=1&capture=1');
  await ready(page);
  await qa(page, (api) => api.advance(1));
  const point = () => qa(page, (api) => api.eggPoint('egg-post-0')!);
  const before = await point();
  await page.keyboard.press('p');
  await expect(ui(page)).toHaveClass(/is-photo/);
  await page.keyboard.press('Escape');
  await qa(page, (api) => api.advance(1 / 60));
  const after = await point();
  expect(Math.abs(after.x - before.x)).toBeLessThan(3);
  await page.mouse.click(before.x, before.y);
  expect(await qa(page, (api) => api.game.sim.state.legacy.found)).toContain('egg-post-0');
});

test('a letter unlocks a portrait, and the macro lens survives a trip to the studio', async ({ page }) => {
  await page.goto('/?play=1');
  await ready(page);
  const locations = page.getByRole('combobox', { name: '取景位置' });
  await page.keyboard.press('p');
  await page.keyboard.press('Tab');
  await expect(locations).toBeFocused();
  await expect(locations.locator('option')).toHaveText(['场景全景', '小厨师', '锅中花']);
  await page.keyboard.press('Escape');
  const bird = await qa(page, api => api.eggPoint('egg-post-0'));
  await page.mouse.click(bird!.x, bird!.y);
  await page.keyboard.press('p');
  await expect(locations.locator('option')).toHaveCount(4);
  const lens = () => qa(page, ({ game }) => ({
    position: game.stage.camera.position.toArray().map(value => +value.toFixed(4)),
    focus: +game.stage.post.params.focusDistance.toFixed(4),
    range: +game.stage.post.params.focusRange.toFixed(4),
    fov: +game.stage.camera.fov.toFixed(4),
  }));
  const panorama = await lens();
  await locations.selectOption({ label: '小小邮差' });
  const portrait = await lens();
  expect(portrait.focus).toBeLessThan(panorama.focus);
  await page.locator('[data-action="photo-studio"]').click();
  await expect(locations).toBeHidden();
  await page.locator('[data-action="photo-studio"]').click();
  expect(await lens()).toEqual(portrait);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await lens()).fov).toBeGreaterThan(portrait.fov);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect.poll(async () => (await lens()).fov).toBeCloseTo(portrait.fov);
  await locations.selectOption('0');
  expect(await lens()).toEqual(panorama);
  await page.keyboard.press('Escape');
  await expect(ui(page)).not.toHaveClass(/is-photo/);
});

test('quality changes keep the output canvas and a resting photo wakes on a DPR change alone', async ({ page }) => {
  await open(page);
  const scaling = await qa(page, ({ game: { stage } }) => {
    const canvas = stage.renderer.domElement;
    const changes = new MutationObserver(() => {});
    changes.observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
    stage.setQuality('high');
    stage.setDynamicScale(0.85);
    const inner = stage.post.sceneTarget.width;
    stage.setQuality('ultra');
    const writes = changes.takeRecords().length;
    changes.disconnect();
    return { writes, inner, width: stage.outputWidth, full: stage.post.sceneTarget.width };
  });
  expect(scaling).toEqual({ writes: 0, inner: 1088, width: 1280, full: 1280 });
  await page.keyboard.press('p');
  await expect.poll(() => qa(page, ({ game }) => game.stage.viewShiftX)).toBe(0);
  for (const ratio of [1.25, 1]) {
    // A display swap need not resize the CSS viewport or dispatch a resize.
    await page.evaluate((value) => {
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value });
    }, ratio);
    await expect.poll(() => qa(page, ({ game: { stage } }) => [
      stage.outputWidth, stage.outputHeight, stage.post.sceneTarget.width, stage.post.sceneTarget.height,
    ])).toEqual([1280 * ratio, 720 * ratio, 1280 * ratio, 720 * ratio]);
  }
});

test('a still photo stops drawing, wakes on edits, and releases the camera for offline earnings', async ({ page }) => {
  await open(page);
  await page.keyboard.press('p');
  await expect.poll(() => qa(page, ({ game }) => game.stage.viewShiftX)).toBe(0);
  const frame = () => qa(page, ({ game }) => game.stage.renderer.info.render.frame);
  const settled = await frame();
  await page.waitForTimeout(300);
  expect(await frame()).toBe(settled);
  await page.locator('[data-action="photo-tilt"]').click();
  await expect.poll(frame).toBeGreaterThan(settled);
  await page.locator('[data-action="photo-studio"]').click();
  await expect(ui(page)).toHaveClass(/is-studio/);
  const paid = await qa(page, ({ game }) => {
    const real = Date.now.bind(Date);
    let elapsed = 0;
    Date.now = () => real() + elapsed;
    const visibility = (value: string) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    visibility('hidden');
    elapsed = 2 * 60000;
    const before = game.sim.state.totalEarned;
    visibility('visible');
    return game.sim.state.totalEarned - before;
  });
  expect(paid).toBeGreaterThan(0);
  await expect(ui(page)).not.toHaveClass(/is-photo|is-studio/);
  await expect(page.locator('.dialog-veil.is-open')).toBeVisible();
  await page.getByRole('button', { name: '收下', exact: true }).click();
  await expect.poll(() => qa(page, ({ game }) => game.world.root.visible)).toBe(true);
});
