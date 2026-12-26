import fs from 'node:fs';
import { exactOpening } from './blackjackExact';
import assert from 'node:assert/strict';
import { done, visible, opponent, resolve, type Move } from '../src/blackjack';
import { testDeals, models as candidates, metrics, parseMove, prompt } from './blackjackPilot';

const root = 'output/blackjack-neon/';
const { prices, deals } = JSON.parse(fs.readFileSync(root + 'manifest.json', 'utf8'));
assert.deepEqual(deals, testDeals());
const models = candidates.filter(({ id }) => fs.existsSync(root + id + '/B32-0.result.json'));
assert(models.length >= 2);
const seats = models.map(({ id, short }) => ({ name: prices.find((p: any) => p.id === id).name, short }));
const ids = new Set<string>();
const tags = ['要', '停', '倍'];
const options: Move[] = ['hit', 'stand', 'double'];
const label = (m: Move) => tags[options.indexOf(m)];
const exact = testDeals().map((d) => exactOpening(d.lane.slice(0, 2), d.dealer[0]));
const lines = [
  'deal,cards,up,model,moves,dealer,netUnits,evBotOpening,approxOpeningEvGapUnits,singleDeckBest,singleDeckGapUnits',
];
const hands = testDeals().map((deal, index) => {
  const moves = models.map(({ id, returned }) => {
    const moves: Move[] = [];
    while (!done(deal, moves)) {
      const file = root + id + '/' + deal.id + '-' + moves.length + '.result.json';
      const r = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(r.model, id);
      assert.equal(r.returned, returned);
      assert.equal(r.stop, 'stop');
      assert(r.id && !ids.has(r.id));
      ids.add(r.id);
      const cards = visible(deal, moves);
      assert.equal(r.content, prompt(cards, deal.dealer[0]));
      const move = parseMove(r.answer, cards.length);
      assert(move && move === r.move);
      moves.push(move);
    }
    const { net, ref, loss } = metrics(deal, moves);
    lines.push(
      [
        deal.id,
        deal.lane.slice(0, 2).join(' '),
        deal.dealer[0],
        id,
        moves.join(' '),
        resolve(deal, moves).dealer.join(' '),
        net,
        ref,
        loss.toFixed(6),
        exact[index].move,
        (exact[index].ev[exact[index].move] - exact[index].ev[moves[0]]).toFixed(6),
      ].join(','),
    );
    return moves;
  });
  return { ...deal, moves, best: exact[index].move };
});
const sorted = hands
  .slice()
  .sort((a, b) => Number(new Set(b.moves.map((m) => m[0])).size) - Number(new Set(a.moves.map((m) => m[0])).size));
const compare = sorted.filter((d) => new Set(d.moves.map((m) => m[0])).size > 1);
const different = sorted.filter((d) => new Set(d.moves.map((m) => m.join())).size > 1);
const report = [
  '# Neon 21 点同牌对照',
  '',
  `${models.length} 款模型在同一组 ${hands.length} 手中完成 ${hands.length * models.length} 次独立牌局，共 ${ids.size} 个有效决策。其中 ${compare.length} 手首步有分歧，${different.length} 手完整打法有分歧。`,
  '',
  '| 模型 | 要牌 | 停牌 | 加倍 | 首步同 EV Bot | 同单副牌最优 | 胜 / 平 / 负 | 净收益（注） | 平均首步预期差（注） |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...[...seats, { name: 'EV Bot' }].map(({ name }, i) => {
    const rows = hands.map((d) => metrics(d, d.moves[i] ?? opponent(d, true)));
    const counts = options.map((m) => rows.filter((r) => r.open === m).length);
    const wdl = [1, 0, -1].map((s) => rows.filter((r) => Math.sign(r.net) === s).length);
    return (
      '| ' +
      [
        name,
        ...counts,
        rows.filter((r) => r.open === r.ref).length,
        rows.filter((r, j) => r.open === exact[j].move).length,
        wdl.join(' / '),
        rows.reduce((a, r) => a + r.net, 0),
        (rows.reduce((a, r, j) => a + exact[j].ev[exact[j].move] - exact[j].ev[r.open], 0) / hands.length).toFixed(4),
      ].join(' | ') +
      ' |'
    );
  }),
  '',
  '每手底注 1，按对庄家的实际结果结算。预期差为单副牌精算的最佳首步与模型所选首步的期望收益之差。EV Bot 按无限牌堆近似，实际发牌为单副牌。单副牌精算只使用双方起手可见信息和庄家已排除天生 21 点这一条件，枚举无放回补牌，并假设后续最优行动。特选了策略边界和加倍局，排除了起手 21 点。实测收益受牌序影响，不能推算日常胜率或模型总体排名。',
  '',
  '## 每手动作与净收益',
  '',
  '| 编号 | 手牌 | 庄家明牌 | ' + seats.map((s) => s.short).join(' | ') + ' | EV Bot |',
  '|' + '---|'.repeat(seats.length + 4),
  ...sorted.map(
    (d) =>
      '| ' +
      [
        d.id,
        d.lane.slice(0, 2).join(' '),
        d.dealer[0],
        ...[...d.moves, opponent(d, true)].map((m) => m.map(label).join('→') + ' (' + resolve(d, m).net + ')'),
      ].join(' | ') +
      ' |',
  ),
  '',
  '## 方法与记录',
  '',
  '固定牌型后按种子 20261225 抽取花色、暗牌和后续牌。每次仅发送规则、当前手牌与庄家明牌。庄家软 17 停牌，只能起手加倍，不可分牌。每个动作独立请求，使用 Neon Chat Completions 的 high 档。只有模型标识匹配、正常结束且输出单一合法动作的记录才参与回放。Fast 是请求端点的名称，返回标识不含加速信息。',
  ...models.map((m) => '- ' + m.id + ' → ' + m.returned),
  '',
  '[逐手数据](results.csv) · [牌序与零价核对](manifest.json)',
];
console.log(report.slice(0, 21).join('\n'));
if (process.argv.includes('--preview')) process.exit(0);
fs.writeFileSync(root + 'results.csv', lines.join('\n') + '\n');
fs.writeFileSync(root + 'report.md', report.join('\n') + '\n');
// Only deal data and actual legal moves ship to the browser.
fs.writeFileSync('src/neonHands.json', JSON.stringify({ models: seats, hands }) + '\n');
