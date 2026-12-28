import { expect, test, type Page } from '@playwright/test';
import type { QaApi } from '../../src/debug/index.ts';

type QaWindow = Window & { __pop: QaApi };

const ready = (page: Page): Promise<unknown> => page.waitForFunction(() => Boolean((window as unknown as Partial<QaWindow>).__pop));
const qa = <T>(page: Page, body: (api: QaApi) => T): Promise<Awaited<T>> => page.evaluate(`(${body.toString()})(window.__pop)`) as Promise<Awaited<T>>;

async function open(page: Page): Promise<void> {
  await page.goto('/?play=1');
  await ready(page);
}

/** How far the first pan has got into its entrance (negative while it waits), and tickets in the air. */
const panArrival = (page: Page) =>
  qa(page, (api) => {
    const runtime = api.game.world.current as unknown as { rigs: Map<string, { states: Array<{ age: number }> }> };
    return { age: runtime.rigs.get('pan')?.states[0]?.age ?? 1, flying: document.querySelectorAll('.flyin-ticket').length };
  });

/** The pan rig's hover glow: which copy, and how strong. */
const panGlow = (page: Page) =>
  qa(page, (api) => {
    const runtime = api.game.world.current as unknown as { rigs: Map<string, { rig: { materials: { body: { uniforms: { uHover: { value: { x: number; y: number } } } } } } }> };
    const value = runtime.rigs.get('pan')!.rig.materials.body.uniforms.uHover.value;
    return { copy: value.x, amount: value.y };
  });

test('a bought machine’s ticket flies from the shop to its place, and the machine arrives as it lands', async ({ page }) => {
  await open(page);
  await qa(page, (api) => {
    api.set({ popcorn: 1000, totalEarned: 1000 });
    api.advance(0.5);
  });
  await page.locator('.ticket[data-unit="0"]').click();
  const during = await panArrival(page);
  expect(during.flying).toBe(1);
  // The pan waits for its ticket.
  expect(during.age).toBeLessThan(0);
  await expect(page.locator('.flyin-ticket')).toHaveCount(0);
  expect((await panArrival(page)).age).toBeGreaterThan(0);
});

test('the first pan lands with its rim inside the picture on a narrow desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/?capture=1');
  await ready(page);
  await qa(page, api => { api.earn(14); api.advance(1.3); });
  await page.locator('.ticket[data-unit="0"]').click();
  const left = await qa(page, api => {
    api.advance(1.02);
    const stove = api.game.world.current!;
    const burner = stove.spec.slots.pan![0]!;
    const rim = stove.root.position.clone().set(burner.x - 0.84, burner.y + 0.62, burner.z);
    return rim.project(api.game.stage.camera).x;
  });
  expect(left).toBeGreaterThan(-0.98);
  expect(left).toBeLessThan(0);
});

test('with reduced motion the ticket only fades where it is, and the machine does not wait for it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await qa(page, (api) => {
    api.set({ popcorn: 1000, totalEarned: 1000 });
    api.advance(0.5);
  });
  const stub = (await page.locator('.ticket[data-unit="0"] .ticket-stub').boundingBox())!;
  await page.locator('.ticket[data-unit="0"]').click();
  const ticket = page.locator('.flyin-ticket');
  const box = await ticket.boundingBox();
  if (box) {
    // Still over the stub it came from.
    expect(Math.abs(box.x + box.width / 2 - (stub.x + stub.width / 2))).toBeLessThan(4);
    expect(Math.abs(box.y + box.height / 2 - (stub.y + stub.height / 2))).toBeLessThan(4);
  }
  // Only the usual short drop delay, not the flight.
  expect((await panArrival(page)).age).toBeGreaterThan(-0.3);
  await expect(ticket).toHaveCount(0);
});

test('simultaneous discoveries and awards slide into place without covering each other', async ({ page }) => {
  await page.goto('/?capture=1');
  await ready(page);
  const gaps = await qa(page, api => {
    const stack = document.querySelector<HTMLElement>('.toasts')!;
    for (const title of ['第一锅', '发现彩蛋：放映机', '砰！', '金光一闪']) api.game.hud.toast('', title, '爆米花');
    const transitions = stack.getAnimations({ subtree: true });
    return [32, 64, 96, 128, 180, 320].map(time => {
      for (const transition of transitions) {
        transition.pause();
        transition.currentTime = time;
      }
      const rows = [...stack.children].map(node => node.getBoundingClientRect());
      return Math.min(rows[1]!.top - rows[0]!.bottom, rows[2]!.top - rows[1]!.bottom);
    });
  });
  expect(Math.min(...gaps)).toBeGreaterThan(0);
  await expect(page.locator('.toast b')).toHaveText(['发现彩蛋：放映机', '砰！', '金光一闪']);
});

test('each combo tier lights the marquee in its own color, and stepping up streams popcorn into the counter', async ({ page }) => {
  await open(page);
  await qa(page, (api) => {
    api.set({ popcorn: 0, totalEarned: 50 });
    api.advance(1);
  });
  const ring = page.locator('.marquee-combo');
  await qa(page, (api) => {
    const director = api.game.world.current!.director!;
    for (let i = 0; i < 40 && director.comboCount < 24; i += 1) api.click(640, 420);
  });
  await expect(ring).toHaveAttribute('data-tier', '2');
  await expect(ring).toHaveClass(/is-on/);
  await expect(page.locator('.flyin-crumb').first()).toBeAttached();
  // Every piece reaches the counter and goes.
  await expect(page.locator('.flyin-crumb')).toHaveCount(0, { timeout: 5000 });
});

test('a golden burst streams into the rim without covering either row of numbers', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/?play=1&capture=1');
  await ready(page);
  const result = await qa(page, (api) => {
    api.advance(0.5);
    Object.assign(api.game.sim.derived, { goldenChance: 1 });
    api.click(422, 185);
    const bottom = document.querySelector('.marquee')!.getBoundingClientRect().bottom;
    let seen = 0, highest = innerHeight;
    for (let i = 0; i < 15; ++i) {
      api.advance(0.1);
      for (const node of document.querySelectorAll<HTMLElement>('.flyin-crumb')) {
        if (Number(node.style.opacity) < 0.1) continue;
        const rect = node.getBoundingClientRect();
        highest = Math.min(highest, rect.y + rect.height / 2);
        seen++;
      }
    }
    return { clearance: highest - bottom, seen, remaining: document.querySelectorAll('.flyin-crumb').length };
  });
  expect(result.seen).toBeGreaterThan(5);
  expect(result.clearance).toBeGreaterThanOrEqual(0);
  expect(result.remaining).toBe(0);
});

test('rapid gains reuse their flight and stay readable in reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const result = await qa(page, (api) => {
    const labels = [...document.querySelectorAll<HTMLElement>('.float')];
    const show = () => api.game.hud.floatGain(420, 380, 14);
    labels.forEach(show);
    const first = labels[0]!.getAnimations()[0]!;
    const frames = (first.effect as KeyframeEffect).getKeyframes();
    first.finish();
    show();
    return {
      reused: first === labels[0]!.getAnimations()[0],
      columns: new Set(labels.map((el) => el.style.translate)).size,
      poses: new Set(frames.map((frame) => frame.transform)).size,
      label: labels[0]!.textContent,
    };
  });
  expect(result).toEqual({ reused: true, columns: 3, poses: 1, label: '+14' });
});

test('a saturated fountain cannot leave the counter permanently behind', async ({ page }) => {
  await page.goto('/?capture=1');
  await ready(page);
  const result = await qa(page, (api) => {
    api.advance(0.75);
    const { world, sim } = api.game;
    const director = world.current!.director!;
    for (let i = 0; i < 360; i++) director.launch(0, 2, 0, { silent: true });
    const before = sim.state.popcorn;
    const expected = sim.clickValue * 32;
    for (let i = 0; i < 32; i++) api.click(500, 360);
    const paid = sim.state.popcorn - before;
    api.advance(2);
    return { paid, expected, pending: world.pendingGain };
  });
  expect(result.paid).toBeCloseTo(result.expected);
  expect(result.pending).toBe(0);
});

test('the machine under the pointer glows warm round its edges, and lets go when the pointer leaves', async ({ page }) => {
  await open(page);
  await qa(page, (api) => {
    api.set({ popcorn: 1000, totalEarned: 1000 });
    api.buy(0, 3);
    api.advance(2.5);
  });
  const pan = (await qa(page, (api) => api.machinePoint(0)))!;
  await page.mouse.move(pan.x, pan.y);
  await qa(page, (api) => api.advance(0.4));
  const on = await panGlow(page);
  expect(on.copy).toBeGreaterThanOrEqual(0);
  expect(on.amount).toBeGreaterThan(0.5);
  await page.mouse.move(5, 5);
  await qa(page, (api) => api.advance(0.6));
  expect((await panGlow(page)).amount).toBeLessThan(0.05);
});
