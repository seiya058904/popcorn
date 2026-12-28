import { expect, test, type Page } from '@playwright/test';
import type { QaApi } from '../../src/debug/index.ts';

type QaWindow = Window & { __pop: QaApi };

const ready = (page: Page): Promise<unknown> => page.waitForFunction(() => Boolean((window as unknown as Partial<QaWindow>).__pop));
const qa = <T>(page: Page, body: (api: QaApi) => T): Promise<Awaited<T>> => page.evaluate(`(${body.toString()})(window.__pop)`) as Promise<Awaited<T>>;

test.describe('thumb dock', () => {
  test.use({ hasTouch: true });

  test('a first tap clears the view for the machine, subsequent taps keep the list open', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?play=1');
    await ready(page);
    const drawer = page.locator('[data-action="drawer"]');
    const ticket = page.locator('[data-unit="10"]');
    await qa(page, api => { api.set({ popcorn: 480, totalEarned: 480 }); api.advance(0.5); });
    await drawer.tap();
    await ticket.tap();
    await expect(drawer).toHaveAttribute('aria-expanded', 'false');
    expect(await qa(page, api => api.game.sim.state.owned[10])).toBe(1);
    await drawer.tap();
    await ticket.tap();
    await expect(drawer).toHaveAttribute('aria-expanded', 'true');
    expect(await qa(page, api => api.game.sim.state.owned[10])).toBe(2);
  });

  test('at pocket width the keyboard keeps its place after a first purchase and all quality choices fit', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/?play=1');
    await ready(page);
    await qa(page, api => { api.set({ popcorn: 480, totalEarned: 480 }); api.advance(0.5); });
    await page.locator('.drawer-toggle').tap();
    const ticket = page.locator('[data-unit="10"]');
    await ticket.press('Enter');
    expect(await qa(page, api => api.game.sim.state.owned[10])).toBe(1);
    await expect(ticket).toBeFocused();
    await expect(page.locator('.drawer-toggle')).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await page.locator('.menu-button').tap();
    await page.locator('.menu-item', { hasText: '设置' }).tap();
    const quality = page.locator('.menu-row', { hasText: '画质' });
    const ultra = quality.getByRole('button', { name: '极高' });
    await expect(ultra).toBeVisible();
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 568 });
      await expect.poll(() => quality.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    }
    await page.setViewportSize({ width: 320, height: 568 });
    await ultra.tap();
    await expect(ultra).toHaveAttribute('aria-pressed', 'true');
  });

  test('late game hundred-machine prices leave room for the perforated edge', async ({ page }) => {
    await page.goto('/?capture=1');
    await ready(page);
    await qa(page, api => {
      api.set({ stage: 4, totalEarned: 4e15, popcorn: 4e15, owned: Array(15).fill(3) });
      api.advance(0.3);
    });
    await page.locator('.bulk .seg-item', { hasText: '×100' }).click();
    const prices = page.locator('[data-group="4"] .ticket-price');
    await expect(prices.filter({ hasText: '万亿亿' }).first()).toBeVisible();
    for (const width of [1280, 320]) {
      if (width === 320) {
        await page.setViewportSize({ width, height: 568 });
        await page.locator('.drawer-toggle').tap();
      }
      const gaps = await prices.evaluateAll(nodes => nodes.map(node => {
        const stub = node.parentElement!.getBoundingClientRect();
        const price = node.getBoundingClientRect();
        return Math.min(price.left - stub.left, stub.right - price.right);
      }));
      expect(Math.min(...gaps), String(width)).toBeGreaterThan(2);
    }
  });

  test('the tasting card makes room for the heap, leaving the photo centered', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?play=1');
    await ready(page);
    const shift = () => qa(page, ({ game }) => [game.stage.viewShiftX, game.stage.viewShiftY]);
    await page.locator('.shop-tab', { hasText: '口味' }).tap();
    await expect.poll(async () => (await shift())[1]).toBeGreaterThan(0.13);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(async () => (await shift())[0]).toBeGreaterThan(0.14);
    await expect.poll(async () => (await shift())[1]).toBe(0);
    await page.locator('.drawer-toggle').tap();
    await expect.poll(shift).toEqual([0, 0]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.shop-tab', { hasText: '口味' }).tap();
    await expect.poll(async () => (await shift())[1]).toBeGreaterThan(0.13);
    await page.keyboard.press('p');
    await expect(page.locator('#ui')).toHaveClass(/is-photo/);
    await expect.poll(shift).toEqual([0, 0]);
    await page.keyboard.press('Escape');
    await expect(page.locator('.drawer-toggle')).toHaveAttribute('aria-expanded', 'false');
  });

  for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    test(`${size.width}×${size.height} starts directly, earns, buys, rotates and fires`, async ({ page, browserName }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await ready(page);
      const ui = page.locator('#ui');
      const dock = page.locator('.shop');
      const switcher = page.locator('[data-action="drawer"]');
      const first = page.locator('[data-unit="0"]');
      const tabs = dock.locator('.shop-tab');
      const fits = async (selector: string) => {
        const bounds = await page.locator(selector).boundingBox();
        expect(bounds, selector).toBeTruthy();
        const viewport = page.viewportSize()!;
        expect(Math.min(bounds!.x, bounds!.y), selector).toBeGreaterThanOrEqual(-1);
        expect(bounds!.x + bounds!.width, selector).toBeLessThanOrEqual(viewport.width + 1);
        expect(bounds!.y + bounds!.height, selector).toBeLessThanOrEqual(viewport.height + 1);
      };
      await expect(ui).toHaveClass(/is-compact/);
      await expect(page.locator('.title-hints')).toContainText('商店', { useInnerText: true });
      await page.locator('.title-start').tap();
      await expect(page.locator('.title')).toHaveCount(0);
      await expect(switcher).toHaveAttribute('aria-expanded', 'false');
      await expect(first).toBeHidden();
      for (const sel of ['.shop', '.marquee', '.menu-button', '.corner', '.stagebar']) await fits(sel);
      for (let i = 0; i < 11; ++i) await page.touchscreen.tap(size.width / 2, size.height / 2);
      expect(await qa(page, api => api.game.sim.state.stats.clicks)).toBeGreaterThanOrEqual(10);
      await tabs.first().tap();
      await expect(switcher).toHaveAttribute('aria-expanded', 'true');
      await first.tap();
      await expect.poll(() => qa(page, api => api.game.sim.state.owned[0])).toBe(1);
      await expect(switcher).toHaveAttribute('aria-expanded', 'false');
      await tabs.nth(1).tap();
      await expect(page.locator('[data-flavor="next"]')).toBeVisible();
      await tabs.nth(2).tap();
      await expect(dock.locator('[data-track]').first()).toBeVisible();
      await tabs.nth(2).tap();
      await expect(first).toBeHidden();
      await expect(switcher).toHaveAttribute('aria-expanded', 'false');

      await qa(page, api => { api.set({ stage: 4, totalEarned: 4e14, popcorn: 1e11 }); api.advance(1); });
      await tabs.first().tap();
      await fits('.shop');
      await fits('.marquee');
      await expect(page.locator('[data-group="4"] [data-unit]').first()).toBeInViewport({ ratio: 0.79 });
      await page.setViewportSize({ width: size.height, height: size.width });
      await fits('.shop');
      await fits('.marquee');
      await expect(page.locator('[data-group="4"] [data-unit]').first()).toBeInViewport({ ratio: 0.79 });
      await page.keyboard.press('Escape');
      await expect(ui).not.toHaveClass(/is-shopping/);
      await expect(page.locator('.menu-veil')).not.toHaveClass(/is-open/);
      await switcher.tap();
      const clicks = await qa(page, api => api.game.sim.state.stats.clicks);
      await page.touchscreen.tap(6, 70);
      await expect(switcher).toHaveAttribute('aria-expanded', 'false');
      expect(await qa(page, api => api.game.sim.state.stats.clicks)).toBe(clicks);
      for (const sel of ['.gauge', '.stagebar', '.menu-button']) await fits(sel);
      const cannon = page.locator('.gauge');
      await cannon.tap();
      await expect(page.locator('.gauge-result')).toHaveText('到绿区再松手');
      expect(await qa(page, api => api.game.sim.state.stats.cannonShots)).toBe(0);
      const box = (await cannon.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      // Playwright's touchscreen API only has a tap. Use a native long touch in Chromium.
      if (browserName === 'chromium') {
        const session = await page.context().newCDPSession(page);
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await qa(page, api => api.advance(0.42));
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await session.detach();
      } else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await qa(page, api => api.advance(0.42));
        await page.mouse.up();
      }
      expect(await qa(page, api => api.game.sim.state.stats.cannonShots)).toBe(1);
      await page.locator('.menu-button').tap();
      await expect(page.locator('.menu-resume')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.height);
    });
  }
});

test('a desktop window goes straight to the title and the live hints follow rotation', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.title-logo')).toBeVisible();
  await expect(page.locator('.handheld')).toHaveCount(0);
  const hints = page.locator('.title-hints');
  for (const [width, height] of [[390, 844], [568, 320], [920, 1080], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await expect(hints).toContainText(width < 890 ? '商店' : 'Esc', { useInnerText: true });
    await expect(hints).not.toContainText(width < 890 ? 'Esc' : '商店', { useInnerText: true });
    if (width < height) {
      const opening = await page.evaluate(() => {
        const start = document.querySelector('.title-start')!.getBoundingClientRect();
        const line = document.querySelector('.title-line')!.getBoundingClientRect();
        return (start.top - line.bottom) / innerHeight;
      });
      expect(opening).toBeGreaterThan(0.34);
    }
  }
});

test('the first hint names what holds the kernels, and goes once the player has bought something', async ({ page }) => {
  await page.goto('/?play=1');
  await ready(page);
  const hint = page.locator('.hint');
  await qa(page, (api) => api.advance(0.2));
  await expect(hint).toHaveText('点一下锅里的玉米，也可以按住不放');
  await expect(hint).not.toHaveClass(/is-gone/);
  await qa(page, (api) => {
    api.set({ stage: 1, totalEarned: 40000 });
    api.advance(0.2);
  });
  await expect(hint).toHaveText('点一下碗里的玉米，也可以按住不放');
  await qa(page, (api) => {
    api.set({ popcorn: 1e6 });
    api.buy(0, 1);
    api.advance(0.2);
  });
  await expect(hint).toHaveClass(/is-gone/);
});
