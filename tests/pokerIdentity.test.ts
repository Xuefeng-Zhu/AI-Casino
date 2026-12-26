import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { ClubTable } from '../src/ClubTable';
import { HoldemTable } from '../src/HoldemTable';
import { locals } from '../src/holdemRun';
import { roles } from '../src/identityRules';

vi.mock('../src/parlor', async (original) => ({
  ...(await original<typeof import('../src/parlor')>()),
  usePurse: () => ({ chips: 1000, history: [] }),
}));
afterEach(() => vi.unstubAllGlobals());

for (const table of ['holdem', 'dice', 'flower'] as const) {
  it(table + ' keeps local Play blind and explains when live Pick is unavailable', () => {
    vi.stubGlobal('sessionStorage', { getItem: () => null });
    for (const lang of ['en', 'zh'] as const)
      for (const watch of [true, false]) {
        const props = { watch, lang, toggle: () => {} };
        const markup = renderToStaticMarkup(
          table === 'holdem' ? createElement(HoldemTable, props) : createElement(ClubTable, { ...props, kind: table }),
        );
        if (watch) {
          expect(markup).toContain(lang === 'zh' ? '押冠军需要 Hedra' : 'Pick the Champ requires live Hedra');
          expect(markup).toContain('#table/' + table + '/play');
          expect(markup).not.toContain('class="ht-rivals"');
          continue;
        }
        expect(markup).toContain('class="id-bar"');
        expect(markup).not.toMatch(/id-guess|id-options|id-bonus|Guess the|guess a|猜对手|猜模型/);
        expect(markup).not.toContain('class="id-reveal"');
        const opponents = markup.split('class="ht-rivals"')[1].split('class="ht-pot"')[0];
        expect(opponents).not.toMatch(/Jade|Ash|Ruby|谨慎|激进|均衡|Tight|Balanced|Bold/);
        expect(roles.filter((role) => opponents.includes(role[lang]))).toHaveLength(3);
        for (const name of locals.slice(1)) expect(markup).not.toContain(name);
      }
  });
}
