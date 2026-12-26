import { hedraEnabled } from '../src/hedraGames';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import Arcade from '../src/Arcade';
import { Table } from '../src/Table';
import { begin } from '../src/heist';
import { hedraHeistModels, hedraModels } from '../src/hedraRoster';
import { startSpy, word } from '../src/undercover';
import { lineup, lineupFor, type SpyView } from '../src/spyProtocol';
import { testLog } from './heistFixture';
import { replay } from '../src/heistRace';

vi.mock('../src/parlor', async (original) => ({
  ...(await original<typeof import('../src/parlor')>()),
  usePurse: () => ({ chips: 1000, history: [] }),
}));
afterEach(() => vi.unstubAllGlobals());

function render(mode: 'undercover' | 'heist' | 'heistRace', saved?: object, lang: 'en' | 'zh' = 'en') {
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) =>
      key === 'casino:arcade:1:' + mode && saved ? JSON.stringify({ id: 'example', stake: 10, ...saved }) : null,
  });
  return renderToStaticMarkup(createElement(Arcade, { mode, lang, toggle: () => {} }));
}

const models = /GLM Flash|DS Flash|Kimi|DeepSeek|Nemotron|k3.1/i;
it('keeps vault previews, simultaneous planning, board labels and in-flight replays anonymous', () => {
  const log = testLog;
  const paths = log.lanes.map((lane) => replay(log.level, log.clock, lane).path);
  const race = { run: begin(log.level), draw: 'demo', pick: 1, paths: [], pos: 0, source: 'hedra' };
  for (const lang of ['zh', 'en'] as const) {
    expect(render('heistRace', undefined, lang)).not.toMatch(models);
    const planning = render('heistRace', race, lang);
    expect(planning).toContain('vh-planning');
    expect(planning).not.toMatch(models);
    const mid = render('heistRace', { ...race, paths, pos: 4, source: 'hedra', log }, lang);
    expect(mid).not.toMatch(models);
    expect(mid).not.toContain('id-guess');
    expect(mid).not.toContain('vh-report');
  }
  expect(render('heistRace', { ...race, draw: undefined })).toContain(hedraHeistModels[0].short);
});

it('defaults to Hedra only when locally enabled', () => {
  const enabled = hedraEnabled;
  for (const mode of ['heistRace', 'undercover'] as const) {
    for (const lang of ['en', 'zh'] as const) {
      const page = render(mode, undefined, lang);

      expect(/Hedra[^<]*(?:Paid|付费)/.test(page)).toBe(enabled);
      expect(page.includes('Hedra Sandbox') || page.includes('Hedra 沙箱')).toBe(mode === 'heistRace');
      expect(page).not.toContain('type="password"');
      if (enabled) expect(page).toMatch(/aria-pressed="true"[^>]*>Hedra[^<]*(Paid|付费)/);
    }
  }
  expect(render('heist')).not.toContain('Hedra');
});

it('restores the paid table without revealing model identities', () => {
  const names = lineupFor('hedra').slice(0, 3);
  const raw = startSpy(0, 1, 0, 4);
  const state: SpyView = {
    ...raw,
    provider: 'hedra',
    id: 'example',
    revision: 1,
    spy: -1,
    phase: 'speak',
    names,
    mine: word(raw, 0).name,
    receipts: [],
  };
  const game = { run: begin(0), paths: [], pos: 0, pick: 1, source: 'hedra' };
  for (const lang of ['en', 'zh'] as const) {
    const heist = render('heistRace', { ...game, draw: 'paid' }, lang);
    const spy = render('undercover', { state, draw: 'paid' }, lang);
    expect(heist).toContain('vh-planning');
    expect(heist).toContain(lang === 'zh' ? '预付余额' : 'prepaid');
    for (const markup of [heist, spy]) {
      expect(markup).toContain('Hedra');

      for (const model of hedraModels) expect(markup).not.toContain(model.short);
    }
    const openHeist = render('heistRace', game, lang);
    const openSpy = render('undercover', { state }, lang);
    for (const model of hedraModels) {
      expect(openHeist.includes(model.short)).toBe(hedraHeistModels.includes(model));
      expect(openSpy.includes(model.short)).toBe(names.includes(model.short));
    }
  }
});

it('keeps solo play local without a recorded scout', () => {
  const html = render('heist');
  expect(html).not.toMatch(/id-guess|Guess the Model/);
  expect(html).not.toContain('vh-scout');
  const playing = render('heist', { run: begin(1), draw: 'demo', pick: -1, paths: [], pos: 0 });
  expect(playing).not.toContain('id-guess');
  expect(playing).not.toMatch(models);
  expect(playing).toContain('Crew hint');
});

it('masks live names in Undercover clues and activity until the ballot closes, without an extra guess on any ballot', () => {
  const raw = startSpy(0, 2, 0, 4);
  const state: SpyView = {
    ...raw,
    provider: 'hedra',
    id: 'test',
    revision: 1,
    spy: -1,
    phase: 'vote',
    mine: word(raw, 0).name,
    names: lineup.slice(0, 3),
    clues: [[], [{ en: 'GLM Flash thinks fast', zh: 'GLM Flash 反应快' }], [], []],
    receipts: [{ round: 1, seat: 1, kind: 'speak', ms: 100, model: 'glm-5.3-flash' }],
  };
  for (const lang of ['zh', 'en'] as const) {
    expect(render('undercover', undefined, lang)).not.toMatch(models);
    const during = render('undercover', { draw: 'demo', state }, lang);
    expect(during).toContain('100 ms');
    expect(during).not.toMatch(models);
    expect(during).not.toContain('id-guess');
  }
  const final = {
    ...state,
    spy: 2,
    out: 2,
    phase: 'won',
    votes: [2, 2, 1, 2],
    words: raw.clues.map((_, i) => word(raw, i).name),
  };
  const closed = render('undercover', { draw: 'demo', state: final });
  expect(closed).not.toContain('Guess the Model');
  expect(closed).not.toContain('Reveal identities');
  expect(closed).not.toContain('id-reveal');
  expect(closed).not.toContain('glm-5.3-flash');
  expect(closed).not.toContain(word(raw, 2).name.en);
});

it.each(['blind', 'showdown', 'trap'] as const)('keeps %s anonymous without a second house bet', (mode) => {
  for (const lang of ['zh', 'en'] as const) {
    const page = renderToStaticMarkup(createElement(Table, { mode, lang, toggle: () => {} }));
    expect(page).toContain('id-bar');
    expect(page).not.toMatch(/id-guess|id-bonus|Guess the house|猜角色|House [AB]/);
  }
});

it('shows only completed ballot reasons, keeping each vote anonymous until the reveal', () => {
  const raw = startSpy(0, 3, 0, 4);
  const state: SpyView = {
    ...raw,
    provider: 'hedra',
    id: 'secret',
    revision: 1,
    spy: -1,
    phase: 'speak',
    mine: word(raw, 0).name,
    names: lineup.slice(0, 3),
    receipts: [],
    ballots: [
      { round: 1, seat: 2, target: 0, reason: 'GLM Flash mentioned a different texture.' },
      { round: 1, seat: 1, target: 3, reason: 'The scent was different.' },
      { round: 2, seat: 3, target: 0, reason: 'Future clue' },
    ],
  };
  const page = (phase: SpyView['phase'], lang: 'en' | 'zh') =>
    render('undercover', { draw: 'vote', state: { ...state, phase } }, lang);
  for (const lang of ['zh', 'en'] as const) {
    const start = page('speak', lang);
    expect(start).toContain(lang === 'zh' ? '独立写线索' : 'Write independently');
    expect(start).not.toContain('ac-ballots');
    expect(page('vote', lang)).not.toContain('ac-ballots');
    const counted = page('count', lang);
    expect(counted).toContain(lang === 'zh' ? 'AI 投票理由' : 'Why they voted');
    const ballot = counted.split('class="ac-ballots"')[1];
    expect(ballot).toContain('mentioned a different texture.');
    expect(ballot).toContain(lang === 'zh' ? '你' : 'You');
    expect(ballot).toContain('The scent was different.');
    expect(ballot).not.toContain('Future clue');
    expect(ballot).not.toMatch(models);
    expect(ballot).not.toContain('id-guess');
  }
});

it('allows a direct vote after clues without exposing roles or reviving a saved discussion', () => {
  const raw = startSpy(0, 0, 0, 4);
  const state: SpyView = {
    ...raw,
    provider: 'hedra',
    id: 'direct-vote',
    revision: 1,
    spy: -1,
    phase: 'vote',
    mine: word(raw, 0).name,
    names: lineup.slice(0, 3),
    receipts: [{ round: 1, seat: 1, kind: 'speak', ms: 101, model: 'glm-5.3-flash' }],
  };
  for (const lang of ['zh', 'en'] as const) {
    expect(render('undercover', undefined, lang)).not.toMatch(/>平民<|>卧底<|>Citizen<|>Spy</);
    const retired = {
      draw: 'hidden',
      pending: { kind: 'reply', seat: 0, text: 'old message' },
      budgetBlocked: true,
      state: {
        ...state,
        receipts: [...state.receipts, { round: 1, seat: 1, kind: 'debate', ms: 100, model: 'glm-5.3-flash' }],
        debate: [{ round: 1, seat: 1, target: 0, text: 'old message' }],
      },
    };
    for (const saved of [{ draw: 'hidden', state }, retired]) {
      const html = render('undercover', saved, lang);
      expect(html).toContain(lang === 'zh' ? '点选一名嫌疑人' : 'Pick a suspect');
      expect(html).toContain(lang === 'zh' ? '投票' : 'Vote');
      expect(html).toContain(lang === 'zh' ? '实时记录 · 1' : 'activity · 1');
      expect(html).not.toMatch(/<input|辩论|debate|old message|追问|Ask for more|继续这步|Resume action/i);
      expect(html).not.toMatch(models);
      expect(html.split('class="ac-secret"')[1].split('</div>')[0]).not.toMatch(/平民|卧底|Citizen|Spy/);
    }
    const local = render('undercover', { draw: 'local', state: { ...raw, phase: 'vote' } }, lang);
    expect(local).toContain(lang === 'zh' ? '追问一次' : 'Ask for more');
    expect(local.split('class="ac-secret"')[1].split('</div>')[0]).not.toMatch(/平民|卧底|Citizen|Spy/);
  }
});

it('ignores retired or mismatched sessions without ever billing a new batch', () => {
  const old = { run: begin(0), paths: [], pos: 0, pick: 1, draw: 'legacy' };
  for (const saved of [
    { ...old, source: 'legacy' },
    { ...old, source: 'hedra', log: testLog, modelIds: hedraModels.slice(-3).map((m) => m.id) },
  ]) {
    const preview = render('heistRace', saved);
    expect(preview).toContain('vh-source');
    expect(preview).not.toContain('vh-planning');
  }
  const raw = startSpy(0, 2, 0, 4);
  const screen = render('undercover', {
    draw: 'legacy',
    state: { ...raw, mine: word(raw, 0).name, id: 'restored', revision: 1, names: ['Old seat'], receipts: [] },
  });
  expect(screen).toContain('Deal words');
  expect(screen).not.toContain('Old seat');
});

it('preserves blind aliases, hides skipped pieces and shows the refund on reload', () => {
  const log = {
    ...testLog,
    lanes: [testLog.lanes[0], [], testLog.lanes[2]],
    skipped: [{ seat: 1, reason: 'truncated' }],
  };
  const race = { run: begin(0), pick: 1, draw: 'blind', paths: [], pos: 5, source: 'hedra', log };
  for (const lang of ['en', 'zh'] as const) {
    const page = render('heistRace', race, lang);
    expect(page).not.toMatch(models);
    expect(page).toContain(lang === 'zh' ? '已跳过' : 'Skipped');
    expect(page).toContain(lang === 'zh' ? '退回筹码' : 'Stake refunded');
    expect(page.match(/class="vh-cell"/g)).toHaveLength(2);
    expect(page.match(/class="vh-crew/g)).toHaveLength(3);
    expect(page).not.toContain('vh-planning');
  }
});
