import { expect, it } from 'vitest';
import catalog from '../operator/tregCatalog.json';
import { promptFor } from '../operator/hedraMoveApi';
import { competition, toolType } from '../src/derby';
it('only permits the selected public schema for each Treg leg and never includes another model response', () => {
  const relay = competition.filter((q) => q.type === toolType);
  expect(relay).toHaveLength(4);
  for (const q of relay) {
    expect('runs' in q).toBe(false);
    const menu = catalog.menus[q.id as keyof typeof catalog.menus];
    expect(new Set(menu).size).toBe(4);
    expect(promptFor('derby', { id: q.id }).moves).toEqual(['1', '2', '3', '4']);
    for (let i = 0; i < 4; i++) {
      const prompt = promptFor('derby', { id: q.id, lookup: String(i + 1) });
      expect(prompt.tool).toBe(catalog.entries[menu[i]].id);
    }
    for (const lookup of ['5', '0', '-1', 'https://example.org', '2 3'])
      expect(() => promptFor('derby', { id: q.id, lookup })).toThrow();
  }
});
