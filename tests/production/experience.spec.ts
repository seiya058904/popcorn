import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STAGES } from '../../src/content/stages.ts';
import { parseSave, serializeSave } from '../../src/sim/save.ts';
import { createState } from '../../src/sim/state.ts';

/** Exercise only public controls, on a fresh profile. These cases also run against Pages. */
test('a v4 ticket holder can start by keyboard, mix two flavors, and photograph a restored train', async ({ page }) => {
  const fixture = fileURLToPath(new URL('../fixtures/save-v4.txt', import.meta.url));
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('./');
  const action = (id: string) => page.locator(`[data-action="${id}"]`);
  await page.locator('.title-row').getByText('存档').click();
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByText('选择文件').click()]);
  await picker.setFiles(fixture);
  await expect(page.locator('.menu-status')).toContainText('小城');
  await action('import').click();
  await expect(action('start')).toHaveText('继续这一锅', { timeout: 30000 });
  await expect(page.locator('#boot')).toHaveCount(0);
  // A migration receipt is waiting behind the title. It must not take the first Tab.
  await page.keyboard.press('Tab');
  await expect(action('start')).toBeFocused();
  await page.keyboard.press('Enter');
  const notice = page.getByRole('dialog', { name: '升级改版' });
  await expect(notice).toContainText('四栏');
  await notice.getByRole('button', { name: '知道了' }).click();
  await page.locator('.shop-tab', { hasText: '口味' }).click();
  await page.locator('[data-taste="4"]').click();
  await action('pair').click();
  await page.locator('[data-taste="3"]').click();
  await expect(page.locator('.taste-label')).toHaveText('抹茶 + 草莓');
  await page.keyboard.press('p');
  await action('photo-studio').click();
  const model = page.locator('.studio-model');
  await model.selectOption('13');
  await expect(page.locator('.studio-trim')).toHaveValue('1');
  const [photo] = await Promise.all([page.waitForEvent('download'), action('photo-shoot').click()]);
  expect(photo.suggestedFilename()).toMatch(/^popcorn-toy13-x1-\d{8}-\d{6}\.png$/);
  const image = readFileSync(await photo.path());
  expect(image.readUInt32BE()).toBe(0x89504e47);
  expect(image.length).toBeGreaterThan(20000);
  await action('photo-exit').click();
  await page.reload();
  await action('start').click({ timeout: 30000 });
  await page.locator('.shop-tab', { hasText: '口味' }).click();
  await expect(page.locator('.taste-label')).toHaveText('抹茶 + 草莓');
  expect(await page.evaluate(() => '__pop' in window)).toBe(false);
  expect(errors).toEqual([]);
});

test('a restored Earth reaches the film and carries a chosen enamel and the albums through a real reload', async ({ page }) => {
  // Stop a fraction of a second before the last payout. Use the same text file
  // import, indexed storage and restart path that a returning player uses.
  const state = createState();
  state.stage = 4;
  state.totalEarned = state.legacy.lifetimeEarned = STAGES[4]!.threshold - 256;
  state.popcorn = 1e13;
  state.owned.fill(1);
  state.flavors = state.legacy.flavorAlbum = 12;
  state.legacy.achievements = ['first-pop'];
  state.legacy.found = ['egg-post-0', 'egg-post-4'];
  state.stats.clicks = state.stats.pops = 3502;
  state.stats.purchases = state.owned.length;
  state.stats.playSeconds = 7060;

  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const action = (id: string) => page.locator(`[data-action="${id}"]`);
  await page.goto('./');
  await page.locator('.title-row').getByText('存档').click();
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByText('选择文件').click()]);
  await picker.setFiles({ name: 'earth.txt', mimeType: 'text/plain', buffer: Buffer.from(serializeSave(state)) });
  await expect(page.locator('.menu-status')).toContainText('地球');
  await action('import').click();
  await expect(action('start')).toHaveText('继续这一锅', { timeout: 30000 });
  await action('start').click();
  await expect(page.locator('#ui')).toHaveClass(/is-cinematic/, { timeout: 15000 });
  await page.keyboard.press('Escape');
  await expect(action('revisit')).toBeVisible();
  await action('revisit').click();
  await page.keyboard.press('p');
  await page.locator('.photo-locations').selectOption({ label: '小小邮差' });
  await action('photo-exit').click();
  await action('credits').click();
  await page.getByRole('button', { name: '经典红' }).click();
  // A slow navigation leaves the outgoing scene alive for several economy
  // ticks. Its pagehide must not replace the new pot with a partly played one.
  await page.route(page.url(), async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 650));
    await route.continue();
  }, { times: 1 });
  await action('restart').click();
  await expect(action('start')).toBeVisible({ timeout: 30000 });
  const opening = await action('start').textContent();
  await page.locator('.title-row').getByText('存档').click();
  const [ticket] = await Promise.all([page.waitForEvent('download'), page.getByText('下载文件').click()]);
  const fresh = parseSave(readFileSync(await ticket.path(), 'utf8'));
  if (!fresh.ok) throw new Error(fresh.error);
  expect(opening).toBe('开锅');
  expect(fresh.state).toMatchObject({
    stage: 0, ended: false, flavors: 0, totalEarned: 0,
    legacy: { runs: 1, potSkin: 0, flavorAlbum: 12, found: state.legacy.found },
  });
  expect(fresh.state.legacy.achievements).toEqual(expect.arrayContaining(['moon', 'first-pop']));
  expect(await page.evaluate(() => '__pop' in window)).toBe(false);
  expect(errors).toEqual([]);
});

test.describe('a new pocket-size player', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('tap, buy a pan, check the letters and rotate without losing the shop', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('./');
    await expect(page.locator('.title-hints')).toContainText('商店', { useInnerText: true });
    await page.locator('.title-start').tap();
    await expect(page.locator('.title')).toHaveCount(0);
    for (let i = 0; i < 13; i++) await page.touchscreen.tap(190, 390);
    const drawer = page.locator('[data-action="drawer"]');
    await drawer.tap();
    const ticket = page.locator('[data-unit="0"]');
    await ticket.tap();
    await expect(ticket.locator('.ticket-owned')).toHaveText('1');
    await expect(drawer).toHaveAttribute('aria-expanded', 'false');
    await page.locator('.corner button').tap();
    await page.locator('.collection-switch').tap();
    await expect(page.locator('.stamp')).toHaveCount(5);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.locator('.stamp').first().tap();
    await expect(page.locator('.post-note')).toContainText('灶台');
    await page.locator('.collection-close').tap();
    await drawer.tap();
    await expect(ticket.locator('.ticket-owned')).toHaveText('1');
    expect(errors).toEqual([]);
  });
});
