import { PRODUCERS_IN_ORDER } from './producers.ts';

export interface StageDef {
  readonly id: number;
  readonly name: string;
  /** Cumulative popcorn that breaks out of this scene. */
  readonly threshold: number;
  /** Production multiplier granted permanently (for this run) when the scene is broken. */
  readonly reward: number;
  readonly rewardText: string;
  readonly breakLine: string;
}

export const CANNON_UNLOCK_STAGE = 1;

/** Take the list from the same catalog as the shop, including machines added to earlier rooms. */
function nextRoom(id: number, name: string, threshold: number, breakLine: string): StageDef {
  const reward = 1.1;
  const names = PRODUCERS_IN_ORDER.filter((item) => item.unlockStage === id + 1).map((item) => item.name);
  if (id + 1 === CANNON_UNLOCK_STAGE) names.push('大炮“砰！”');
  const rewardText = `产量 ×${reward}，解锁${names.slice(0, -1).join('、')}和${names.at(-1)}`;
  return { id, name, threshold, reward, rewardText, breakLine };
}

export const STAGES: readonly StageDef[] = [
  nextRoom(0, '灶台', 2_000, '锅盖飞了。它不会回来了。'),
  nextRoom(1, '厨房', 33e6, '冰箱门被顶开，窗户也放弃了抵抗。'),
  nextRoom(2, '电影院', 300e9, '银幕撑破了。观众说这段特效不错。'),
  nextRoom(3, '小城', 250e12, '今日路况：全城爆米花河，请绕行。'),
  { id: 4, name: '地球', threshold: 130e15, reward: 1, rewardText: '进入结局', breakLine: '全球下起了爆米花雪。' },
];
