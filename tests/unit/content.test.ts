import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS } from '../../src/content/achievements.ts';
import { FLAVORS } from '../../src/content/flavors.ts';
import { CREDITS, NEWS_LINES } from '../../src/content/news.ts';
import { PRODUCERS } from '../../src/content/producers.ts';
import { EGGS, LETTERS } from '../../src/content/props.ts';
import { CANNON_UNLOCK_STAGE, STAGES } from '../../src/content/stages.ts';
import { UPGRADES } from '../../src/content/upgrades.ts';

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? (name === 'fonts' ? [] : walk(path)) : [path];
  });

const allCopy = (): string[] => [
  ...PRODUCERS.flatMap((item) => [item.name, item.blurb]),
  ...FLAVORS.flatMap((item) => [item.name, item.blurb]),
  ...STAGES.flatMap((item) => [item.name, item.rewardText, item.breakLine]),
  ...UPGRADES.flatMap((item) => [item.name, item.blurb]),
  ...ACHIEVEMENTS.flatMap((item) => [item.name, item.blurb]),
  ...EGGS.flatMap((item) => [item.name, item.blurb, item.hint]),
  ...ACHIEVEMENTS.flatMap((item) => item.goal ? [item.goal.hint] : []),
  ...Object.values(NEWS_LINES).flat(),
  ...CREDITS.flat(),
];

describe('game copy', () => {
  it('has one stamp per stop and a distinct clue for each prop', () => {
    expect(LETTERS.map((letter) => letter.stage)).toEqual(STAGES.map((stage) => stage.id));
    for (const egg of EGGS) expect(egg.hint, egg.id).toBeTruthy();
    expect(new Set(EGGS.map((egg) => egg.hint)).size).toBe(EGGS.length);
  });
  it('announces every next-room machine and the cannon when they actually unlock', () => {
    for (const room of STAGES.slice(0, -1)) {
      const upcoming = PRODUCERS.filter((p) => p.unlockStage === room.id + 1);
      expect(upcoming).toHaveLength(3);
      for (const def of upcoming) expect(room.rewardText).toContain(def.name);
      expect(room.rewardText.includes('大炮')).toBe(room.id + 1 === CANNON_UNLOCK_STAGE);
      expect(room.rewardText).toContain(`×${room.reward}`);
    }
  });

  it('has no empty or placeholder text', () => {
    for (const line of allCopy()) {
      expect(line.trim().length, line).toBeGreaterThan(0);
      expect(line).not.toMatch(/TODO|TBD|FIXME|占位|待定|xxx|lorem/i);
    }
  });

  it('does not repeat a joke word for word', () => {
    const blurbs = [...PRODUCERS, ...FLAVORS, ...UPGRADES, ...ACHIEVEMENTS, ...EGGS].map((item) => item.blurb);
    const lines = [...blurbs, ...Object.values(NEWS_LINES).flat()];
    expect(new Set(lines).size).toBe(lines.length);
  });

  it('can draw every character it shows with the bundled font', () => {
    const charset = new Set(readFileSync('src/ui/fonts/charset.txt', 'utf8'));
    const files = [...walk('src/content'), ...walk('src/ui')].filter((file) => /\.(ts|css)$/.test(file));
    const missing = new Set<string>();
    for (const file of files) {
      for (const char of readFileSync(file, 'utf8')) {
        if (char.codePointAt(0)! > 0x2000 && !charset.has(char)) missing.add(char);
      }
    }
    expect([...missing].join('')).toBe('');
  });
});
