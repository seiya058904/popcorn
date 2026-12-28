/**
 * Hidden things to find, including a letter per scene. Tapping one plays its gag; the first find goes into the
 * album, which survives "再来一锅". The scenes give them a shape and a gag; this is the list.
 */
export interface EggDef {
  readonly id: string;
  readonly stage: number;
  readonly name: string;
  readonly hint: string;
  /** The album line, shown once found. */
  readonly blurb: string;
}

export const EGGS: readonly EggDef[] = [
  { id: 'egg-clock', stage: 0, name: '挂钟', hint: '听听哪里在滴答。', blurb: '指针转得飞快，它也想早点下班。' },
  { id: 'egg-window-moon', stage: 0, name: '窗外的月亮', hint: '窗外有个圆客人。', blurb: '它好像往窗里看了一眼。' },
  { id: 'egg-pepper', stage: 0, name: '胡椒瓶', hint: '哪只瓶子让人打喷嚏？', blurb: '一个喷嚏，锅里又多了三粒。' },
  { id: 'egg-post-0', stage: 0, name: '小黄的信 · 灶台', hint: '点一下戴蓝帽子的小黄鸡，收下第一封信。', blurb: '寄给月亮。信封里装着第一颗爆米花。' },
  { id: 'egg-fridge', stage: 1, name: '冰箱', hint: '摸摸最凉快的门。', blurb: '门一开，里面也塞满了爆米花。' },
  { id: 'egg-lamp', stage: 1, name: '吊灯', hint: '头顶有盏小太阳。', blurb: '晃了两下，掉下来一粒。' },
  { id: 'egg-radio', stage: 1, name: '收音机', hint: '试试给厨房换个台。', blurb: '每个台都在播爆米花。' },
  { id: 'egg-post-1', stage: 1, name: '小黄的信 · 厨房', hint: '小黄戴上了厨师帽，点一下收信。', blurb: '黄油沾湿了邮票。用糖浆粘好了！' },
  { id: 'egg-projector', stage: 2, name: '放映机', hint: '顺着光束往回找。', blurb: '倒带之后，爆米花飞回了桶里。' },
  { id: 'egg-audience', stage: 2, name: '观众席的玩具小人', hint: '座位里藏着一位影迷。', blurb: '他站起来鼓掌，手里的桶洒了。' },
  { id: 'egg-curtain', stage: 2, name: '幕布拉绳', hint: '幕布旁垂下了什么？', blurb: '一拉，幕后也全是爆米花。' },
  { id: 'egg-post-2', stage: 2, name: '小黄的信 · 电影院', hint: '红帽子、双色眼镜，找到小黄收信。', blurb: '银幕上那个月亮，怎么不收信呀？' },
  { id: 'egg-pigeons', stage: 3, name: '鸽群', hint: '是谁在咕咕叫？', blurb: '受了惊一起飞走，嘴里的爆米花掉了一地。' },
  { id: 'egg-clocktower', stage: 3, name: '钟楼', hint: '抬头找找几点了。', blurb: '报时的不是钟声，是爆米花。' },
  { id: 'egg-fountain', stage: 3, name: '喷泉', hint: '往水里投一粒，许个愿。', blurb: '许个愿吧，投进去的是玉米。' },
  { id: 'egg-post-3', stage: 3, name: '小黄的信 · 小城', hint: '小黄的蓝帽子长出了翅膀，点一下收信。', blurb: '钟楼指了路。下一站，云层上面。' },
  { id: 'egg-satellite', stage: 4, name: '卫星', hint: '谁在绕着地球拍照？', blurb: '它拍下了一张爆米花自拍。' },
  { id: 'egg-cloud', stage: 4, name: '云', hint: '捏捏天上的棉花糖。', blurb: '捏一下，下起了爆米花雨。' },
  { id: 'egg-moon', stage: 4, name: '月亮', hint: '给夜空里的老朋友挠挠痒。', blurb: '戳了一下，它有点发烫。' },
  { id: 'egg-post-4', stage: 4, name: '小黄的信 · 地球', hint: '看看谁坐着飞碟来送信了。', blurb: '月亮回信了！它说，这香味好熟悉。' },
];

export const EGG_IDS: ReadonlySet<string> = new Set(EGGS.map((egg) => egg.id));
export const isLetter = (id: string): boolean => id.startsWith('egg-post-');
export const LETTERS = EGGS.filter((egg) => isLetter(egg.id));
