export const roles = [
  { en: 'Fox', zh: '灵狐' },
  { en: 'Wolf', zh: '灰狼' },
  { en: 'Owl', zh: '夜枭' },
  { en: 'Shark', zh: '鲨鱼' },
  { en: 'Lynx', zh: '山猫' },
  { en: 'Raven', zh: '乌鸦' },
];
export type Assignment = {
  order: number[];
  roles: number[];
  colors: number[];
  blind: boolean;
};

export function shuffle<T>(values: readonly T[], random = Math.random) {
  const list = values.slice();
  for (let k = list.length - 1; k > 0; k--) {
    const i = Math.floor(random() * (k + 1));
    [list[k], list[i]] = [list[i], list[k]];
  }
  return list;
}
// Keep engine indices intact. Poker films can rotate the table but must preserve clockwise order.
export function assign(count: number, blind = true, rotate = false, random = Math.random): Assignment {
  if (!Number.isInteger(count) || count < 1 || count > roles.length) throw new RangeError('Invalid roster size');
  const indices = Array.from({ length: count }, (_, i) => i);
  const cut = rotate ? Math.floor(random() * count) : 0;
  const order = rotate ? [...indices.slice(cut), ...indices.slice(0, cut)] : shuffle(indices, random);
  return {
    blind,
    order,
    roles: shuffle(
      roles.map((_, i) => i),
      random,
    ).slice(0, count),
    colors: shuffle(indices, random),
  };
}
export function validAssignment(s: Assignment, count: number) {
  const unique = (v: number[], max: number) =>
    Array.isArray(v) &&
    v.length === count &&
    new Set(v).size === count &&
    v.every((i) => Number.isInteger(i) && i >= 0 && i < max);
  return (
    !!s &&
    typeof s.blind === 'boolean' &&
    [s.order, s.colors].every((v) => unique(v, count)) &&
    unique(s.roles, roles.length)
  );
}
