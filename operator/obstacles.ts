export function obstacles() {
  let seed = 89871;
  function draw(n: number) {
    seed = (seed * 16807) % 2147483647;
    return Math.floor((seed / 2147483647) * n);
  }
  const out = [];
  for (let level = 0; level < 6; level++) {
    let pos = draw(6) + 1;
    const coin = pos;
    const swaps = Array.from({ length: 10 + level * 2 }, () => {
      const x = draw(6) + 1,
        y = ((x + draw(5)) % 6) + 1;
      pos = pos === x ? y : pos === y ? x : pos;
      return x + '↔' + y;
    }).join(', ');
    out.push({
      type: 0,
      en: 'Six cups. Coin at position ' + coin + '. Swap positions in order. Final position?',
      zh: '六个杯子，硬币在 ' + coin + ' 号位。依次交换位置，最后在几号位？',
      data: swaps,
      answer: pos,
    });
    const path = Array.from({ length: 8 + level * 2 }, () => 'NESW'[draw(4)]).join(' ');
    let [u, d, n, s, e, w] = [1, 6, 2, 5, 3, 4];
    for (const a of path.split(' ')) {
      if (a === 'N') [u, d, n, s] = [s, n, u, d];
      if (a === 'S') [u, d, n, s] = [n, s, d, u];
      if (a === 'E') [u, d, e, w] = [w, e, u, d];
      if (a === 'W') [u, d, e, w] = [e, w, d, u];
    }
    out.push({
      type: 1,
      en: 'Roll a cube one square per compass step. Top 1, bottom 6, north 2, south 5, east 3, west 4. Final top?',
      zh: '骰子上1下6北2南5东3西4。依次向北 N、东 E、南 S 或西 W 滚一格，最后顶部是几？',
      data: path,
      answer: u,
    });
    let chips = 10 + draw(85);
    const start = chips;
    const ops = Array.from({ length: 8 + level }, () => {
      const x = draw(9) + 2;
      const mul = draw(2) === 1;
      chips = (mul ? chips * x : chips + x) % 97;
      return (mul ? '×' : '+') + x;
    }).join(', ');
    out.push({
      type: 2,
      en:
        'Start at ' +
        start +
        '. Apply these operations left to right, taking remainder mod 97 after each operation. Final number?',
      zh: '从 ' + start + ' 开始，从左到右依次运算，每一步都取除以 97 的余数，最终是几？',
      data: ops,
      answer: chips,
    });
    const cards = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const data = Array.from({ length: 7 + level }, () => {
      const x = draw(8) + 1,
        y = x + draw(9 - x) + 1;
      cards.splice(x - 1, y - x + 1, ...cards.slice(x - 1, y).reverse());
      return x + '–' + y;
    }).join(', ');
    const target = draw(9) + 1;
    out.push({
      type: 3,
      en:
        'Cards 1 through 9 in ascending order. Reverse each inclusive range of positions in sequence (1-based). Card in position ' +
        target +
        '?',
      zh: '纸牌从 1 到 9 升序排列。按顺序把每段位置连同两端倒序，最后第 ' + target + ' 张是几？',
      data,
      answer: cards[target - 1],
    });
  }
  return out;
}
