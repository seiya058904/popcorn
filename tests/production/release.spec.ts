import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { parseSave } from '../../src/sim/save.ts';

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });

/** A real mouse press at the element's center; several controls here never stop animating. */
const press = async (page: Page, target: Locator): Promise<void> => {
  await expect(target).toBeVisible();
  const box = (await target.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
};

/** Tests that read the local build's files only make sense when the build is local. */
const local = !process.env.E2E_BASE_URL;

async function buyFirstPan(page: Page): Promise<void> {
  for (let i = 0; i < 16; i += 1) await page.mouse.click(420, 400);
  const unit = page.locator('[data-unit="0"]');
  await expect(unit).toHaveClass(/is-ready/);
  await press(page, unit);
  await expect(unit.locator('.ticket-owned')).toHaveText('1');
}

test('the release build carries no debug tools and stays within budget', () => {
  test.skip(!local, 'reads the local build');
  const all = files('dist');
  const scripts = all.filter((file) => file.endsWith('.js'));
  for (const file of scripts) {
    const text = readFileSync(file, 'utf8');
    expect(text, file).not.toContain('动效调参');
    expect(text, file).not.toContain('__pop');
  }
  const total = all.reduce((sum, file) => sum + statSync(file).size, 0);
  console.log(`release size: ${(total / 1048576).toFixed(2)} MB in ${all.length} files`);
  expect(total).toBeLessThan(8 * 1048576);
});

test('a player can start, pop, buy, and come back to the same game', async ({ page, context }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('requestfailed', (request) => problems.push(`failed: ${request.url()}`));

  await page.goto('./');
  await expect(page.locator('.title-logo')).toBeVisible();
  expect(await page.evaluate(() => '__pop' in window)).toBe(false);
  await press(page, page.locator('[data-action="start"]'));
  await expect(page.locator('.title')).toHaveCount(0);

  // This second page used to keep a blank game and save it over the first one on exit.
  const duplicate = await context.newPage();
  await duplicate.goto('./');
  await expect(duplicate.locator('.boot-note')).toContainText('原来的标签页');
  await expect(duplicate.locator('.title')).toHaveCount(0);
  await page.bringToFront();
  await buyFirstPan(page);

  await page.keyboard.press('Escape');
  await expect(page.locator('.dialog.menu h2')).toHaveText('暂停一下');
  await press(page, page.locator('.menu-resume'));
  await page.waitForTimeout(300);

  await page.reload();
  await expect(page.locator('[data-action="start"]')).toHaveText('继续这一锅');
  await press(page, page.locator('[data-action="start"]'));
  await expect(page.locator('[data-unit="0"] .ticket-owned')).toHaveText('1');
  await page.close();
  await duplicate.bringToFront();
  await duplicate.locator('.boot-retry').click();
  await expect(duplicate.locator('[data-action="start"]')).toHaveText('继续这一锅');
  await press(duplicate, duplicate.locator('[data-action="start"]'));
  await expect(duplicate.locator('[data-unit="0"] .ticket-owned')).toHaveText('1');
  expect(problems).toEqual([]);
});

test('a downloaded file previews before import and restores the run in another profile', async ({ page, browser }) => {
  await page.goto('./');
  await press(page, page.locator('[data-action="start"]'));
  await expect(page.locator('.title')).toHaveCount(0);
  await buyFirstPan(page);
  await page.keyboard.press('Escape');
  await page.locator('.menu-item', { hasText: '存档管理' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByText('下载文件').click()]);
  expect(download.suggestedFilename()).toBe('popcorn-save.txt');
  const fresh = await browser.newPage();
  try {
    await fresh.goto(page.url());
    await expect(fresh.locator('[data-action="start"]')).toHaveText('开锅');
    await press(fresh, fresh.locator('[data-action="start"]'));
    await expect(fresh.locator('.title')).toHaveCount(0);
    await fresh.keyboard.press('Escape');
    await fresh.locator('.menu-item', { hasText: '存档管理' }).click();
    const [picker] = await Promise.all([fresh.waitForEvent('filechooser'), fresh.getByText('选择文件').click()]);
    await picker.setFiles(await download.path());
    await expect(fresh.locator('.menu-status')).toContainText('灶台 · 累计');
    // The active game's pagehide can write a rescue copy. Delay the incoming
    // document so a stale page has time to overwrite the import if unguarded.
    await fresh.route(fresh.url(), async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 650));
      await route.continue();
    }, { times: 1 });
    await fresh.locator('[data-action="import"]').click();
    await expect(fresh.locator('[data-action="start"]')).toHaveText('继续这一锅', { timeout: 30000 });
    await fresh.locator('.title-row').getByText('存档').click();
    const [copy] = await Promise.all([fresh.waitForEvent('download'), fresh.getByText('下载文件').click()]);
    const from = parseSave(readFileSync(await download.path(), 'utf8'));
    const to = parseSave(readFileSync(await copy.path(), 'utf8'));
    if (!from.ok || !to.ok) throw new Error('Invalid download');
    expect(to.state).toEqual({ ...from.state, savedAt: to.state.savedAt });
    await fresh.keyboard.press('Escape');
    await expect(fresh.locator('.menu-veil')).toBeHidden();
    await press(fresh, fresh.locator('[data-action="start"]'));
    await expect(fresh.locator('[data-unit="0"] .ticket-owned')).toHaveText('1');
  } finally {
    await fresh.close();
  }
});

test('the page can be shared: a card image, a description and an icon', async ({ page, request }) => {
  const response = await page.goto('./');
  const html = await response!.text();
  // The loading screen is in the page itself, so it is there on the very first paint.
  expect(html).toContain('id="boot"');
  // A CDN may still be serving a fully functional previous revision.
  if (process.env.E2E_BUILD_SHA) {
    await expect(page.locator('meta[name="build"]')).toHaveAttribute('content', process.env.E2E_BUILD_SHA);
  }
  const meta = (selector: string) => page.locator(selector).first().getAttribute('content');
  expect(await meta('meta[property="og:title"]')).toContain('砰！爆米花失控了');
  expect(await meta('meta[name="twitter:card"]')).toBe('summary_large_image');
  const image = (await meta('meta[property="og:image"]'))!;
  expect(image).toMatch(/^https:\/\/.+\/og-image\.jpg$/);
  // The card image and the touch icon ship with the build.
  for (const file of ['og-image.jpg', 'apple-touch-icon.png']) {
    const asset = await request.get(new URL(file, page.url()).href);
    expect(asset.status(), file).toBe(200);
  }
  await expect(page.locator('.title-logo')).toBeVisible();
  await expect(page.locator('#boot')).toHaveCount(0);
});

test('a failed download gets a message and a way to retry, not a blank page', async ({ page }) => {
  await page.route(/\/assets\/index-[^/]+\.js$/, (route) => route.abort());
  await page.goto('./');
  await expect(page.locator('#boot.is-failed .boot-title')).toHaveText('锅没点着');
  await expect(page.locator('#boot .boot-retry')).toBeVisible();
});
