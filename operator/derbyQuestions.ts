// Two disjoint, reproducible draws. Level is fixed before any model answers.
export const seriesSeed = 261227;
export const types = ['sprint', 'cups', 'cube', 'deck', 'ledger', 'logic'] as const;
export type Question = {
  id: string;
  pool: 'history' | 'race';
  type: number;
  difficulty: number;
  en: string;
  zh: string;
  data: string;
  answer: number;
};
export function questions(seed = seriesSeed, challenge = false): Question[] {
  let state = seed;
  function rand(n: number) {
    state = (state * 16807) % 2147483647;
    return Math.floor((state / 2147483647) * n);
  }
  const roll = (n: number) => 1 + rand(n);
  const seq = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
  const deck = (n: number) => seq(n, (i) => i + 1);
  const questions: Question[] = [];
  for (let wave = 0; wave < (challenge ? 4 : 8); wave++) {
    const pool = wave % 2 === 0 ? 'history' : 'race';
    const d = (challenge ? [5, 6] : [1, 3, 2, 4])[Math.floor(wave / 2)];
    function add(type: number, en: string, zh: string, data: string, answer: number) {
      questions.push({ id: [seed, pool, types[type], d].join('-'), pool, type, difficulty: d, en, zh, data, answer });
    }
    // Short, independent mental arithmetic.
    const terms = seq(1 + d, () => [roll(8 + 8 * d), roll(8 + 4 * d)]);
    add(
      0,
      'Find the total chip value. Add these products.',
      '将每组筹码的数量乘以面值，再把各组相加。',
      terms.map(([a, b]) => a + ' × ' + b).join(' + '),
      terms.reduce((n, [a, b]) => n + a * b, 0),
    );
    // Keep track of two tokens. Encode both positions in a single integer.
    const cups = deck(9);
    const swaps = seq(6 + d * 5, () => {
      const a = rand(9),
        b = (a + roll(8)) % 9;
      [cups[a], cups[b]] = [cups[b], cups[a]];
      return a + 1 + '↔' + (b + 1);
    });
    add(
      1,
      'Nine cups in slots 1–9. Gold starts in slot 2 and silver in slot 7. Swap the contents of each pair of slots in order. Return 10 × final gold slot + final silver slot.',
      '九个杯位，金币在 2，银币在 7。按顺序交换各对杯位的内容。求最终金币位 × 10 + 银币位。',
      swaps.join(', '),
      10 * (cups.indexOf(2) + 1) + cups.indexOf(7) + 1,
    );
    let [u, b, n, s, e, w] = [1, 6, 2, 5, 3, 4];
    let last = '';
    const path = seq(challenge ? (d === 5 ? 42 : 62) : 6 + 5 * d, () => {
      const options = 'NESW'.replace(({ N: 'S', S: 'N', W: 'E', E: 'W' } as Record<string, string>)[last] ?? '', '');
      last = options[rand(options.length)];
      if (last === 'N') [u, b, n, s] = [s, n, u, b];
      if (last === 'S') [u, b, n, s] = [n, s, b, u];
      if (last === 'E') [u, b, e, w] = [w, e, u, b];
      if (last === 'W') [u, b, e, w] = [e, w, b, u];
      return last;
    });
    add(
      2,
      'Cube faces top 1, bottom 6, north 2, south 5, east 3, west 4. Roll one square per compass step. Return 10 × final top + final east face.',
      '骰子上 1 下 6 北 2 南 5 东 3 西 4。按给出的方向逐步滚动，每步一格（东 E、西 W、南 S、北 N）。求最终顶面 × 10 + 东面。',
      path.join(' '),
      10 * u + e,
    );
    const cards = deck(12);
    const actions = seq(challenge ? (d === 5 ? 24 : 36) : 3 + d * 3, (i) => {
      const a = rand(10),
        len = 3 + rand(10 - a);
      const part = cards.splice(a, len);
      if (i % 2) part.unshift(part.pop()!);
      else part.reverse();
      cards.splice(a, 0, ...part);
      return (i % 2 ? 'R' : 'F') + (a + 1) + '-' + (a + len);
    });
    add(
      3,
      'Cards 1 to 12 start in ascending order. Apply operations in order on inclusive ranges of 1-based positions. F reverses a range. R rotates only that range right by one, moving its last card to its first slot. Return 100 × card at position 4 + card at position 9.',
      '牌 1 到 12 升序排列，位置从 1 开始。依次处理指定区间，含两端。F 翻转区间，R 把区间最后一张移到区间开头，其余右移一位。求第 4 张 × 100 + 第 9 张。',
      actions.join(', '),
      100 * cards[3] + cards[8],
    );
    let a = roll(80),
      c = roll(80);
    const start = [a, c];
    const ops = seq(3 + 4 * d, () => {
      const amount = roll(30);
      if (a >= c) {
        a -= amount;
        c += amount;
      } else {
        a += amount;
        c -= amount;
      }
      if (a % 3 === 0) [a, c] = [c, a];
      return amount;
    });
    add(
      4,
      'For each number, transfer that many chips from the larger balance to the smaller (from A if tied). Negative balances are allowed. After each transfer, if the new A is divisible by 3 (including zero), swap A and B once. Final A?',
      '依次按给定数额从余额大的一方转给小的一方，平手由 A 转出，允许负数。每次转账后若 A 是 3 的倍数（含零），交换两人余额一次。求最终 A。',
      'A=' + start[0] + ', B=' + start[1] + ' | ' + ops.join(', '),
      a,
    );
    const size = challenge ? (d === 5 ? 15 : 18) : 4 + 2 * d;
    const bets = seq(size, () => roll(15));
    const edges: string[] = [];
    let best = 0;
    const pairs: number[][] = [];
    for (let x = 0; x < size; x++)
      for (let y = x + 1; y < size; y++)
        if (rand(100) < 34) {
          pairs.push([x, y]);
          edges.push(x + 1 + '-' + (y + 1));
        }
    for (let subset = 0; subset < 2 ** size; subset++) {
      const has = (i: number) => subset & (1 << i);
      if (pairs.some(([x, y]) => has(x) && has(y))) continue;
      best = Math.max(
        best,
        bets.reduce((sum, v, i) => sum + (has(i) ? v : 0), 0),
      );
    }
    add(
      5,
      'Choose any subset of tickets numbered from 1 in the given order. No listed pair may both be chosen. Each ticket can be taken once. What is the maximum possible total value?',
      '票券从 1 起按顺序编号。可任选若干张，每张限选一次。列出的每对票券不能同时选。最大总价值是多少？',
      'Values = [' + bets.join(', ') + '] | Conflicts = ' + edges.join(', '),
      best,
    );
  }
  return challenge ? questions.filter((q) => [2, 3, 5].includes(q.type)) : questions;
}

export function seasonQuestions() {
  return [...questions(), ...questions(seriesSeed + 1, true), ...questions(seriesSeed + 2, true)];
}
