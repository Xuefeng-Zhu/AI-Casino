import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { hedraModels } from '../src/hedraRoster';
import Derby from '../src/DerbyTable';
import { drawField, lanesFor, guessFor, type DerbyRun } from '../src/derbyField';
import { liveLegs, raceTasks } from '../src/hedraDerby';
import { draw, preview, standings } from '../src/derby';

vi.mock('../src/parlor', async (original) => ({
  ...(await original<typeof import('../src/parlor')>()),
  usePurse: () => ({ chips: 1000 }),
}));
afterEach(() => vi.unstubAllGlobals());

function render(saved?: DerbyRun, lang: 'zh' | 'en' = 'en') {
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => (key === 'casino:arcade:2:derby' && saved ? JSON.stringify(saved) : null),
  });
  return renderToStaticMarkup(createElement(Derby, { lang, mode: 'derby', toggle: () => {}, again: () => {} }));
}
const field = {
  blind: true,
  lanes: [
    { model: 2, silk: 1 },
    { model: 0, silk: 2 },
    { model: 1, silk: 0 },
  ],
};
const ids = draw(4, () => 0.2);
const odds = preview(ids).runners.map((r) => r.odds);
const hedra = raceTasks(ids).map((t) => ({
  ...t,
  model: t.modelId,
  ms: 100,
  move: '1',
  tool: 'example',
  evidence: 'required 1',
}));
const race: DerbyRun = { hedra, id: 'derby-a', ids, course: 4, stake: 10, pick: 2, guess: 2, pos: 2, odds, field };

it('defaults to blind and keeps model names out of pre-race markup including labels, hidden rules and tooltips', () => {
  for (const lang of ['en', 'zh'] as const) {
    const markup = render(undefined, lang);
    expect(markup).not.toMatch(/DS Flash|Nemotron|Kimi/);
    for (const lane of lanesFor(field, lang)) expect(markup).toContain(lane.name);
    expect(markup).toContain(lang === 'zh' ? '明牌赛' : 'Open Race');
  }
});

it('draws every model and silk permutation independently, with one of each in a race', () => {
  const seen = new Set<string>();
  const draws = [0.1, 0.4, 0.8].flatMap((a) => [0.1, 0.8].map((b) => [a, b]));
  for (const models of draws)
    for (const silks of draws) {
      const rand = [...models, ...silks];
      const { lanes, blind } = drawField(true, () => rand.shift() ?? 0.5);
      expect(blind).toBe(true);
      expect(lanes.map((l) => l.model).sort()).toEqual([0, 1, 2]);
      expect(lanes.map((l) => l.silk).sort()).toEqual([0, 1, 2]);
      seen.add(JSON.stringify(lanes));
    }
  expect(seen.size).toBe(36);
});

it('restores the chosen horse, colors, odds and score by model, including a guess on lane 1 for model 3', () => {
  const run: DerbyRun = JSON.parse(JSON.stringify(race));
  const scores = standings(liveLegs(ids, hedra).slice(0, run.pos)).scores;
  const aliases = lanesFor(field, 'en');
  expect(aliases.map((l) => l.name)).toEqual(['Phantom', 'Flash', 'Crimson']);
  expect(lanesFor(field, 'zh').map((l) => l.name)).toEqual(['幻影', '闪电', '赤焰']);
  expect(lanesFor(field, 'en', true).map((l) => l.name)).toEqual(['Nemotron', 'DS Flash', 'Kimi Pro']);
  expect(guessFor(run)).toEqual({ actual: 2, guess: 2 });
  for (const lang of ['en', 'zh'] as const) {
    const markup = render(run, lang);
    expect(markup).not.toMatch(/DS Flash|Nemotron|Kimi|dr-options|dr-modes/);
    const rows = markup
      .split('class="ac-lane"')
      .slice(1)
      .map((r) => r.split('</button>')[0]);
    expect(rows).toHaveLength(3);
    lanesFor(field, lang).forEach(({ name, model }, index) => {
      expect(rows[index]).toContain('aria-pressed="' + (model === run.pick) + '"');
      expect(rows[index]).toContain(name);
      expect(rows[index]).toContain(odds[model].toFixed(1) + '×');
      expect(rows[index]).toContain(scores[model] + (lang === 'zh' ? ' 分' : ' pts'));
    });
  }
  expect(render({ ...run, pos: 4 })).not.toMatch(/DS Flash|Nemotron|Kimi/);
});

it('keeps legacy and open races identified and rejects stale or skipped guesses for bonuses', () => {
  for (const lineup of [undefined, drawField(false)]) {
    const saved = { ...race, field: lineup };
    const markup = render(saved);
    for (const name of ['DS Flash', 'Kimi Pro', 'Nemotron']) expect(markup).toContain(name);
    expect(markup).not.toContain('dr-options');
    expect(guessFor(saved)).toBeUndefined();
  }
  expect(guessFor({ ...race, guess: undefined })).toBeUndefined();
  expect(guessFor({ ...race, guess: 0 })).toEqual({ actual: 2, guess: 0 });
});

it('shows the saved Derby settings and refuses mixed or mislabelled receipts', () => {
  const replies = hedra.map((r) => ({ ...r, derbyProfile: 'reasoning' as const, status: 'limit' as const, move: '' }));
  expect(render(race)).toContain('Legacy');
  expect(render(race, 'zh')).toContain('旧版');
  expect(render({ ...race, hedra: replies, derbyProfile: 'reasoning' })).toContain('Reasoning');
  expect(render({ ...race, hedra: replies, derbyProfile: 'reasoning' }, 'zh')).toContain('超限');
  expect(render({ ...race, hedra: replies })).toContain('dr-modes');
  expect(render({ ...race, hedra: [{ ...hedra[0], move: '' }, ...hedra.slice(1)] })).toContain('dr-modes');
  expect(render({ ...race, derbyProfile: 'reasoning' })).toContain('dr-modes');
  expect(render({ ...race, hedra: [hedra[0], ...replies.slice(1)] })).toContain('dr-modes');
});

it.each([4, 5, 6])(
  'resumes all %i entrants using the locked identities and quote, not the current defaults',
  (count) => {
    const models = hedraModels.slice(-count).reverse();
    const field = drawField(true, Math.random, count);
    const answers = raceTasks(ids, models).map((task) => ({
      ...task,
      derbyProfile: 'reasoning' as const,
      ms: 10,
      move: '1',
      model: task.modelId,
      tool: 'test',
      evidence: 'public',
    }));
    const saved: DerbyRun = {
      ...race,
      hedra: answers,
      derbyProfile: 'reasoning',
      field,
      pick: count - 1,
      guess: count - 1,
      odds: Array(count).fill(count),
    };
    expect(guessFor(saved)).toEqual({ actual: count - 1, guess: count - 1, count });
    const markup = render(saved);
    expect(markup.match(/class="ac-lane"/g)).toHaveLength(count);
    expect(markup.match(new RegExp(count + '[.]0×', 'g'))).toHaveLength(count);
    expect(new Set(lanesFor(field, 'en').map((l) => l.name)).size).toBe(count);
    expect(new Set(field.choices).size).toBe(count);
    for (const model of models) expect(markup).not.toContain(model.short);
    const open = render({ ...saved, field: { ...field, blind: false } });
    for (const model of models) expect(open).toContain(model.short);
    expect(render({ ...saved, hedra: answers.slice(1) })).toContain('dr-modes');
    expect(render({ ...saved, field: { ...field, lanes: field.lanes.slice(1) } })).toContain('dr-modes');
    expect(render({ ...saved, pick: count })).toContain('dr-modes');
  },
);
