import treg from './tregSeason.json';
import season from './derbySeason.json';
import { form, legPoints } from './derbyForm';
import { shuffled, top } from './arcadeRules';

export const toolType = 6;
export const tracks = [
  {
    en: 'Grand Prix',
    zh: '混合大奖赛',
    types: [],
    min: 1,
    max: 6,
    hint: {
      zh: '从六种常规题型中随机抽四种。先看本场组合，再比各匹马的综合战绩。',
      en: 'Four different puzzles are drawn from six types. Check the lineup and compare form across all four.',
    },
  },
  {
    en: 'Sprint',
    zh: '闪电短跑',
    types: [0, 1, 4],
    min: 1,
    max: 2,
    hint: {
      zh: '心算、换杯、转账各一段，另加翻骰、倒牌或选票优化。答对后，用时越短得分越高。',
      en: 'Arithmetic, Cups and Balances plus one of Cube, Deck or Tickets. Faster correct answers score more.',
    },
  },
  {
    en: 'Hurdles',
    zh: '山地障碍赛',
    types: [2, 5, 2, 3],
    min: 2,
    max: 5,
    hint: {
      zh: '两段翻骰，另有倒牌和选票优化各一段。重点看翻骰的正确率。',
      en: 'Cube appears twice, alongside Deck and Tickets. Compare each horse’s accuracy on cube rolls.',
    },
  },
  {
    en: 'Marathon',
    zh: '耐力赛',
    types: [3, 5, 2, 5],
    min: 4,
    max: 6,
    hint: {
      zh: '两段选票优化，另有翻骰和倒牌各一段。重点看高难度题的正确率。',
      en: 'Tickets appears twice, alongside Cube and Deck. Look for consistent accuracy on harder puzzles.',
    },
  },
  {
    en: 'Treg Relay',
    zh: 'Treg 接力',
    types: [toolType, 2, 3, 5],
    min: 1,
    max: 6,
    hint: {
      zh: '工具查询、翻骰、倒牌和选票优化各一段。选工具和答题两次推理的用时相加。',
      en: 'One tool lookup plus Cube, Deck and Tickets. Both tool selection and the answer count toward the time.',
    },
  },
];
export const disciplines = [
  {
    en: 'Arithmetic',
    zh: '心算',
    hint: {
      zh: '每组筹码的数量乘以面值，再把各组金额相加，算出总值。',
      en: 'Multiply each chip count by its denomination, then add the values of all the stacks.',
    },
  },
  {
    en: 'Cups',
    zh: '换杯',
    hint: {
      zh: '九只杯子按顺序两两交换。追踪金币和银币，找出它们最后各在哪个位置。',
      en: 'Track the gold and silver coins as pairs of cups swap places. Find both final positions.',
    },
  },
  {
    en: 'Cube',
    zh: '翻骰',
    hint: {
      zh: '按东南西北的指令滚动骰子。停下时，朝上和朝东的两面各是几点？',
      en: 'Roll a die one step in each given direction. Which numbers end up on top and facing east?',
    },
  },
  {
    en: 'Deck',
    zh: '倒牌',
    hint: {
      zh: '把 12 张牌的指定区间翻转或循环右移一位。最后第 4 张和第 9 张各是几？',
      en: 'Reverse a section of a 12-card deck or rotate it one place right. After all moves, find the cards in positions 4 and 9.',
    },
  },
  {
    en: 'Balances',
    zh: '转账',
    hint: {
      zh: '从余额多的一方转给少的一方，平手由 A 转出。每次转完，若 A 的余额是 3 的倍数就交换余额。求 A 的最终余额。',
      en: 'The richer player pays the other. A pays on ties. After each transfer, swap balances if A’s is a multiple of 3. Find A’s final balance.',
    },
  },
  {
    en: 'Tickets',
    zh: '选票优化',
    hint: {
      zh: '有些票券不能同时选。避开所有冲突，选出总价值最高的一组票券。',
      en: 'Some tickets cannot be picked together. Choose the most valuable set without any conflicts.',
    },
  },
  {
    en: 'Treg',
    zh: '工具查询',
    hint: {
      zh: '模型先从 Treg 公开目录快照中选工具，再看参数说明答题。两步都计时，不执行工具。',
      en: 'Models choose a tool from a Treg catalog snapshot and answer using its input fields. Both steps are timed. The tool never runs.',
    },
  },
];
type Puzzle = (typeof season.questions)[number];
export type Question = Puzzle & {
  runs: { answer: number | null; ms: number; status: string; tool?: string; evidence?: string }[];
};
const bank: Puzzle[] = [...season.questions, ...treg.questions];
export const history = bank.filter((q) => q.pool === 'history');
export const competition = bank.filter((q) => q.pool === 'race');
const cardIndex = new Map(competition.map((q) => [q.id, q]));
export function legsFor(ids: string[]) {
  return ids.map((id) => {
    const q = cardIndex.get(id);
    if (!q) throw new Error('Unknown race leg');
    return q;
  });
}
// Select by metadata alone. The Sprint includes a random obstacle as its fourth leg.
export function draw(course: number, random = Math.random) {
  const track = tracks[course];
  const types =
    course === 0
      ? shuffled(
          disciplines.slice(0, toolType).map((_, i) => i),
          random,
        ).slice(0, 4)
      : [...track.types];
  if (course === 1) types.push(shuffled([2, 3, 5], random)[0]);
  const ids: string[] = [];
  for (const type of shuffled(types, random)) {
    const options = competition.filter(
      (q) => q.type === type && q.difficulty >= track.min && q.difficulty <= track.max && !ids.includes(q.id),
    );
    ids.push(options[Math.floor(random() * options.length)].id);
  }
  return ids;
}
export function preview(ids: string[], count = 3) {
  const legs = legsFor(ids).map(({ type, difficulty }) => ({ type, difficulty }));
  return { legs, runners: form([], legs, count) };
}
export function standings(revealed: Question[], count = revealed[0]?.runs.length ?? 3) {
  const scores = revealed.reduce((s, q) => legPoints(q).map((p, i) => s[i] + p), Array<number>(count).fill(0));
  const best = Math.max(...scores);
  return { scores, best, winners: best ? top(scores) : [] };
}
