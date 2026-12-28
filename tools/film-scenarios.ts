import type { Page } from '@playwright/test';
import { STAGES } from '../src/content/stages.ts';
import { advance, qa, totalAt } from './shot-presets.ts';

export interface FilmScenario {
  query?: string;
  size?: { width: number; height: number };
  clip: { x: number; y: number; width: number; height: number };
  frames: number;
  columns?: number;
  setup(page: Page): Promise<void>;
  beforeFrame?(page: Page, frame: number): Promise<void>;
  step(page: Page, frame: number): Promise<void>;
}

const FRAME = 1 / 60;
const POT_CLIP = { x: 340, y: 180, width: 400, height: 300 };
const POT_X = 540;
const POT_Y = 390;

const nearBreak = (stage: number, flavors: number): { stage: number; total: number; flavors: number } => ({
  stage,
  total: STAGES[stage]!.threshold * 0.98,
  flavors,
});

const warmedUp = async (page: Page, amount: number): Promise<void> => {
  await qa(
    page,
    (api, value: number) => {
      api.earn(value);
      api.advance(1.2);
    },
    amount,
  );
};

const click = (page: Page, x: number, y: number): Promise<void> =>
  qa(page, (api, value: { x: number; y: number }) => api.click(value.x, value.y), { x, y });

/** Scene and shop position of every machine, for watching each one arrive. */
const MACHINE_HOMES: Array<[string, number, number]> = [
  ['pan', 0, 0],
  ['microwave', 1, 0],
  ['cart', 2, 1],
  ['cannon', 3, 1],
  ['cinema', 4, 2],
  ['truck', 5, 2],
  ['factory', 6, 3],
  ['airship', 7, 3],
  ['volcano', 8, 4],
  ['orbital', 9, 4],
];

const arrivals = Object.fromEntries(
  MACHINE_HOMES.map(([kind, unit, stage]): [string, FilmScenario] => [
    `arrive-${kind}`,
    {
      clip: { x: 0, y: 0, width: 1280, height: 720 },
      frames: 24,
      columns: 6,
      setup: async (page) => {
        await qa(
          page,
          (api, value: { stage: number; total: number; unit: number }) => {
            api.set({ stage: value.stage, totalEarned: value.total, popcorn: 1e24 });
            api.advance(1.5);
            api.buy(value.unit);
          },
          { stage, total: totalAt(stage, 0.02), unit },
        );
      },
      step: (page) => advance(page, FRAME * 6),
    },
  ]),
);

export const filmScenarios: Record<string, FilmScenario> = {
  ...arrivals,
  /** A golden kernel from the click to the ring on the heap, every other frame. */
  golden: {
    clip: { x: 200, y: 60, width: 880, height: 600 },
    frames: 24,
    columns: 6,
    setup: async (page) => {
      await qa(page, (api, total: number) => {
        api.set({ stage: 1, totalEarned: total, popcorn: 1e9, upgrades: ['craft-1', 'craft-2', 'craft-3'] });
        (api.game.sim as unknown as { derived: { goldenChance: number } }).derived.goldenChance = 1;
        api.advance(2);
      }, totalAt(1, 0.4));
    },
    beforeFrame: async (page, frame) => {
      if (frame === 1) await click(page, 640, 400);
    },
    step: (page) => advance(page, FRAME * 2),
  },
  /** A machine bought in the kitchen: its ticket flies from the shop, and the cart arrives as it lands. */
  flyin: {
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 24,
    columns: 6,
    setup: async (page) => {
      await qa(page, (api, total: number) => {
        api.set({ stage: 1, totalEarned: total, popcorn: 1e9 });
        api.advance(2);
      }, totalAt(1, 0.3));
    },
    beforeFrame: async (page, frame) => {
      if (frame === 1) await qa(page, (api) => api.buy(2), null);
    },
    step: (page) => advance(page, FRAME * 3),
  },
  /** The burst at each combo tier on its own: 24 (gold), 48 (peach) and 96 (rainbow), ten frames apart. */
  combo: {
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 30,
    columns: 6,
    setup: (page) => warmedUp(page, 60),
    beforeFrame: async (page, frame) => {
      const tier = [23, 47, 95][frame / 10];
      if (frame % 10 !== 0 || tier === undefined) return;
      // The run is set one short of the tier, so a single click reaches it.
      await qa(page, (api, value: { combo: number; x: number; y: number }) => {
        // A first click keeps the run alive; the second one reaches the tier.
        api.click(value.x, value.y);
        (api.game.world.current!.director as unknown as { combo: number }).combo = value.combo;
        api.click(value.x, value.y);
      }, { combo: tier, x: POT_X, y: POT_Y });
    },
    step: (page) => advance(page, FRAME * 3),
  },
  /** From the title screen into the game, the way a player starts. */
  start: {
    query: 'title',
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 24,
    columns: 6,
    setup: async (page) => {
      await page.waitForFunction(() => document.querySelector('.title-start'));
      await advance(page, 1);
    },
    beforeFrame: async (page, frame) => {
      // The button keeps breathing on the title screen, so it never counts as still.
      if (frame === 1) await page.locator('.title-start').click({ force: true });
    },
    step: (page) => advance(page, FRAME * 5),
  },
  /** The last second of a frenzy and the way back to the scene's own look. */
  'frenzy-end': {
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 12,
    columns: 6,
    setup: async (page) => {
      await qa(page, (api, total: number) => {
        api.set({ stage: 2, totalEarned: total, popcorn: 1e12, frenzy: 1 });
        api.advance(0.6);
      }, totalAt(2, 0.5));
    },
    step: (page) => advance(page, 0.2),
  },
  /** A frenzy: the warm wash and the glow pulsing in from the edges. */
  frenzy: {
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 12,
    columns: 4,
    setup: async (page) => {
      await qa(page, (api, total: number) => {
        api.set({ stage: 2, totalEarned: total, popcorn: 1e12, frenzy: 30 });
        api.advance(2);
      }, totalAt(2, 0.5));
    },
    step: (page) => advance(page, 0.12),
  },
  /** The town at night, a quarter second apart: trees in the wind, fireflies, flakes tumbling down the heap. */
  'town-life': {
    clip: { x: 200, y: 150, width: 880, height: 520 },
    frames: 16,
    columns: 4,
    setup: async (page) => {
      await qa(page, (api, total: number) => {
        api.set({ stage: 3, totalEarned: total, popcorn: 1e24, flavors: 6 });
        api.advance(3);
      }, totalAt(3, 0.9));
    },
    step: (page) => advance(page, 0.25),
  },
  /** Every frame of one pop, from press to the flake settling into the heap. */
  click: {
    clip: POT_CLIP,
    frames: 48,
    setup: (page) => warmedUp(page, 30),
    beforeFrame: async (page, frame) => {
      if (frame === 2) await click(page, POT_X, POT_Y);
    },
    step: (page) => advance(page, FRAME),
  },
  /** A newly bought pan dropping onto its burner, then its first machine pop. */
  pan: {
    clip: { x: 0, y: 200, width: 520, height: 420 },
    frames: 32,
    setup: async (page) => {
      await warmedUp(page, 100);
      await qa(page, (api) => api.buy(0), null);
    },
    step: (page) => advance(page, FRAME * 2),
  },
  /** The first breakout, from the rattling lid to the kitchen settling into place. */
  breakout: {
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 30,
    columns: 6,
    setup: async (page) => {
      await qa(
        page,
        (api) => {
          api.earn(1900);
          api.buy(0, 3);
          api.advance(2.5);
          api.earn(300);
        },
        null,
      );
    },
    step: (page) => advance(page, FRAME * 6),
  },
  /** The close look at a machine bought for the first time. */
  spotlight: {
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 24,
    columns: 6,
    setup: async (page) => {
      await qa(
        page,
        (api) => {
          api.earn(300);
          api.advance(1);
          api.buy(1);
        },
        null,
      );
    },
    step: (page) => advance(page, FRAME * 7),
  },
  /** Cannon charge and a perfect shot, in the kitchen. */
  cannon: {
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 24,
    columns: 6,
    setup: async (page) => {
      await qa(
        page,
        (api, total: number) => {
          api.set({ stage: 1, totalEarned: total, popcorn: total });
          api.advance(2.5);
        },
        totalAt(1, 0.64),
      );
    },
    beforeFrame: async (page, frame) => {
      await qa(
        page,
        (api, f: number) => {
          if (f < 10) api.setCharge((f + 1) / 11);
          if (f === 10) {
            api.setCharge(0);
            api.fireCannon(1.02);
          }
        },
        frame,
      );
    },
    step: (page) => advance(page, FRAME * 4),
  },
  /** The kitchen bursting into the cinema. */
  breakoutKitchen: {
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 30,
    columns: 6,
    setup: async (page) => {
      await qa(
        page,
        (api, value: { stage: number; total: number; flavors: number }) => {
          api.set({ stage: value.stage, totalEarned: value.total, popcorn: value.total, flavors: value.flavors });
          api.advance(3);
          api.earn(value.total * 0.05);
        },
        nearBreak(1, 3),
      );
    },
    step: (page) => advance(page, FRAME * 6),
  },
  /** The cinema tearing open into the town. */
  breakoutCinema: {
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 30,
    columns: 6,
    setup: async (page) => {
      await qa(
        page,
        (api, value: { stage: number; total: number; flavors: number }) => {
          api.set({ stage: value.stage, totalEarned: value.total, popcorn: value.total, flavors: value.flavors });
          api.advance(3);
          api.earn(value.total * 0.05);
        },
        nearBreak(2, 6),
      );
    },
    step: (page) => advance(page, FRAME * 6),
  },
  /** Town giving way to the planet. */
  breakoutTown: {
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 30,
    columns: 6,
    setup: async (page) => {
      await qa(
        page,
        (api, value: { stage: number; total: number; flavors: number }) => {
          api.set({ stage: value.stage, totalEarned: value.total, popcorn: value.total, flavors: value.flavors });
          api.advance(3);
          api.earn(value.total * 0.05);
        },
        nearBreak(3, 9),
      );
    },
    step: (page) => advance(page, FRAME * 6),
  },
  /** The whole ending, about two frames per second. */
  finale: {
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 42,
    columns: 7,
    setup: async (page) => {
      await qa(
        page,
        (api, value: { stage: number; total: number; flavors: number }) => {
          api.set({ stage: value.stage, totalEarned: value.total, popcorn: value.total, flavors: value.flavors });
          api.advance(3);
          api.earn(value.total * 0.05);
        },
        nearBreak(4, 12),
      );
    },
    step: (page) => advance(page, FRAME * 29),
  },
  /** All three orbital beams, postmarks, the pause, the pop and the grip. */
  'last-reel': {
    clip: { x: 0, y: 0, width: 1280, height: 720 },
    frames: 12,
    columns: 3,
    setup: async (page) => {
      await qa(page, (api, total) => {
        api.set({ stage: 4, totalEarned: total, popcorn: total, flavors: 12,
          owned: [6, 5, 8, 8, 5, 5, 4, 3, 8, 3, 5, 4, 4, 3, 3],
          upgrades: ['decor-ring', 'decor-aurora'] });
        api.advance(0.5);
        api.earn(total * 0.05);
      }, nearBreak(4, 12).total);
    },
    step: (page, frame) => {
      const times = [1.39, 3.352, 6.8, 7.98, 8.423, 9.025, 11.074, 14.236, 15.706, 16.734, 17.97, 19.87];
      return advance(page, times[frame]! - (times[frame - 1] ?? 0));
    },
  },
  /** The shovel taking payment out of the heap. */
  shovel: {
    clip: { x: 180, y: 120, width: 640, height: 480 },
    frames: 24,
    columns: 6,
    setup: async (page) => {
      await warmedUp(page, 1500);
      await advance(page, 2);
      await qa(page, (api) => api.buy(0), null);
    },
    step: (page) => advance(page, FRAME * 2),
  },
  /** Seasoning bottle, sprinkle and the color spreading through the heap. */
  flavor: {
    clip: { x: 180, y: 60, width: 640, height: 540 },
    frames: 28,
    columns: 7,
    setup: async (page) => {
      await warmedUp(page, 1600);
      await advance(page, 2);
      await qa(page, (api) => api.game.sim.buyFlavor(), null);
    },
    step: (page) => advance(page, FRAME * 4),
  },
  /** Ten clicks per second, sampled every second frame. */
  rapid: {
    clip: POT_CLIP,
    frames: 40,
    setup: (page) => warmedUp(page, 60),
    beforeFrame: async (page, frame) => {
      if (frame % 3 === 0) await click(page, POT_X + (frame % 7) * 8 - 24, POT_Y);
    },
    step: (page) => advance(page, FRAME * 2),
  },
};
