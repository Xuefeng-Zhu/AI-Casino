import type { Text } from './lab';
import { shuffled } from './arcadeRules';
const phrase = (s: string): Text => {
  const [zh, en] = s.split('/');
  return { zh, en };
};
const clues = (s: string) => s.split('|').map(phrase);
function pair(common: string, a: string, b: string) {
  return {
    common: clues(common),
    words: [a, b].map((line) => {
      const [word, keys, ...tips] = line.split('|');
      return { name: phrase(word), keys: keys.split(','), tips: tips.map(phrase) };
    }),
  };
}
export const pairs = [
  pair(
    '早餐搭档/Breakfast buddy|有人加糖/Sugar optional|杯子发烫/Hot cup|也能冰镇/Good over ice',
    '咖啡/Coffee|豆,磨,浓缩,提神,烘,拉花,渣,bean,roast,grind,espresso,foam|先磨再冲/Grind first|熬夜提神/Late shift fuel|豆子烘过/Roasted beans|有时拉花/Foam art|渣能堆肥/Compost the grounds|可以点双份浓缩/Double espresso|意式小杯/Tiny Italian cups|常用滤纸/Paper filters|苦得皱眉/Bitter kick|早上排队/Morning queue',
    '茶/Tea|叶,壶,泡,茉莉,嫩芽,采,袋,leaf,leaves,steep,pot,jasmine,bag|嫩芽最贵/Young buds cost more|小壶慢泡/Steep in a pot|可以续水/Refill with water|有茉莉香/Jasmine scent|山坡上采的/Picked on hills|叶子舒展开/Leaves unfurl|有袋装/Sold in bags|怕水太烫/Mind the temperature|下午配点心/Afternoon cakes|有人加柠檬/Add lemon',
  ),
  pair(
    '用手拿/Hold it|要趁热/Best hot|可以外卖/Delivered|面粉做的/Made with flour',
    '披萨/Pizza|片,切,烤,芝士,饼,烘,拉丝,slice,cheese,oven,crust|切成三角/Triangle slices|芝士拉丝/Stretchy cheese|大圆饼/Round pie|纸盒很扁/Flat box|有厚边/Thick crust|进烤炉/Into the oven|菠萝有争议/Pineapple debate|切轮滚过/Rolling cutter|可拼两种口味/Half and half|派对分享/Party slices',
    '汉堡/Burger|夹,层,肉,芝麻,面包,叠,薯,bun,patty,stack,fries|上下两层/Two halves|夹着肉/Meat inside|面包松软/Soft buns|配薯条/Side of fries|可以叠很高/Stack it high|顶上有芝麻/Sesame top|用纸包着/Paper wrapper|酸黄瓜片/Pickle chips|常配可乐/Combo with cola|双层更饱/Double patty',
  ),
  pair(
    '周末活动/Weekend plan|先买票/Get tickets|很多座位/Rows of seats|灯光暗下来/Lights fade',
    '电影院/Cinema|屏,银幕,爆米,字幕,放映,镜头,screen,popcorn,subtitle,projector|爆米花香/Popcorn smell|一块大银幕/Huge screen|有字幕/Subtitles|先放预告/Trailers first|有放映室/Projector booth|戴立体眼镜/3D glasses|镜头会切换/Camera cuts|散场有彩蛋/Postcredit surprise|音响环绕/Surround sound|同一场能重放/Same show on repeat',
    '演唱会/Concert|荧光,台,麦,返场,歌,音符,乐,song,stage,mic,encore,band|荧光棒/Glow sticks|可以跟着唱/Sing along|台上有人/Live on stage|可能返场/Encore|拿着麦克风/Live mic|乐队伴奏/Backing band|有歌单/Set list|全场尖叫/Fans scream|站着挥手/Wave your hands|会有嘉宾/Guest stars',
  ),
  pair(
    '出门用/For going out|可折叠/Folds up|防水/Waterproof|看天气/Check the forecast',
    '雨伞/Umbrella|撑,柄,骨,开,举,手,handle,open,hold,rib|手举着/Hold it up|弯弯的柄/Curved handle|能两人共用/Share for two|风大容易翻/Flips in the wind|一按就开/Press to open|有骨架/Metal ribs|能遮太阳/Portable shade|收好会滴水/Drips when closed|像个蘑菇/Mushroom shape|进门要收/Close indoors',
    '雨衣/Raincoat|穿,袖,帽,扣,拉链,身,wear,zip,hood,sleeve|要穿上/Wear it|可以有帽子/Has a hood|袖口收紧/Tight sleeves|拉链拉好/Zip up|能骑车/Cyclist gear|贴在身上/Close fit|有纽扣/Buttons|双手自由/Hands free|挂在门边/Hangs by the door|有尺码/Comes in sizes',
  ),
  pair(
    '在水里/In water|爱吃鱼/Eats fish|会游泳/Swims|肚皮浅色/Pale belly',
    '海豚/Dolphin|跳,声,群,聪明,呼吸,哺乳,jump,click,pod,mammal|会跳出水面/Jumps high|成群活动/Travels in pods|发出咔哒声/Click sounds|很聪明/Very smart|要上来呼吸/Surfaces for air|哺乳动物/A mammal|像在微笑/Looks happy|爱追船/Follows boats|尾巴上下摆/Tail beats up and down|灰色居多/Usually grey',
    '鲨鱼/Shark|牙,鳃,咬,捕,尖,齿,teeth,gill,bite,fin|很多排牙/Rows of teeth|用鳃呼吸/Uses gills|有尖鳍/Sharp fin|咬合力强/Strong bite|捕猎高手/Apex hunter|嗅觉灵敏/Keen smell|有软骨/Cartilage|尾巴左右摆/Sideways tail|有大白品种/Great white variety|皮肤像砂纸/Sandpaper skin',
  ),
  pair(
    '赌场常见/Casino staple|桌上玩/Table game|看运气/Luck matters|有点数/Count the points',
    '扑克牌/Cards|花色,洗,发,红桃,黑桃,王,抽,shuffle,suit,deal,heart,king|四种花色/Four suits|先洗再发/Shuffle and deal|有大小王/Jokers|一手能拿好几张/Hold a hand|红桃很显眼/Red hearts|黑桃最大吗/Spades high|纸做的/Made of paper|能抽一张/Draw one|用久会卷角/Corners bend|可以叠成塔/Build a tower',
    '骰子/Dice|摇,六,方,面,滚,盅,掷,roll,cube,six,shake|通常六面/Six faces|摇起来响/Shake to rattle|正方体/A cube|可以滚动/It rolls|放在盅里/In a cup|掷出去/Toss it|对面相加是七/Opposites make seven|一点常是红色/One red dot|双数叫对子/Roll doubles|桌边会弹开/Bounces off the rail',
  ),
];
export type WordPair = [Text, Text];
// Practice keeps the local deck index. The server holds the generated words for a live round.
export type Spy<P = number> = {
  pair: P;
  side: number;
  spy: number;
  alive: number[];
  round: number;
  clues: Text[][];
  votes: number[];
  out: number;
  phase: 'speak' | 'vote' | 'count' | 'won' | 'lost';
  asked: number;
  order: number[];
};
export function startSpy<P>(pair: P, spy: number, side: number, count = 6, random = Math.random): Spy<P> {
  const seats = Array.from({ length: count }, (_, i) => i);
  return {
    pair,
    spy,
    side,
    alive: seats,
    round: 1,
    clues: Array.from({ length: count }, () => []),
    votes: [],
    out: -1,
    phase: 'speak',
    asked: -1,
    order: shuffled(seats, random),
  };
}
export function word(r: Spy, i: number) {
  return pairs[r.pair].words[i === r.spy ? 1 - r.side : r.side];
}
function names(r: Spy<number | WordPair>) {
  return typeof r.pair === 'number' ? pairs[r.pair].words.map((w) => w.name) : r.pair;
}
export function secret(r: Spy<number | WordPair>, i: number) {
  return names(r)[i === r.spy ? 1 - r.side : r.side];
}
const clean = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
export function containsSecret(r: Spy<number | WordPair>, input: string) {
  const key = clean(input);
  return names(r).some((w) => [w.zh, w.en].some((v) => key.includes(clean(v))));
}
export function valid(r: Spy<number | WordPair>, input: string) {
  const key = clean(input);
  return (
    key.length >= 2 &&
    input.trim().length <= 64 &&
    !containsSecret(r, input) &&
    !r.clues.flat().some((c) => [c.en, c.zh].some((v) => key === clean(v)))
  );
}
function addClue(r: Spy, i: number) {
  const tips = word(r, i).tips;
  const available = tips.filter((c) => !r.clues[i].some((p) => p.en === c.en));
  const unique = available.filter((c) => !r.clues.flat().some((p) => p.en === c.en));
  r.clues[i].push(shuffled(unique.length ? unique : available)[0]);
}
export function speak(r: Spy, input: string) {
  if (r.phase !== 'speak' || !valid(r, input)) throw Error('Invalid clue');
  const next: Spy = { ...r, phase: 'vote', clues: r.clues.map((row) => row.slice()) };
  const vague = shuffled(pairs[r.pair].common);
  for (const [idx, i] of shuffled(r.alive.filter(Boolean)).entries()) {
    if (idx < 3 - r.round) next.clues[i].push(vague[idx + (r.round === 2 ? 2 : 0)]);
    else addClue(next, i);
  }
  next.clues[0].push({ en: input, zh: input });
  return next;
}
export function ask(r: Spy, i: number) {
  if (!i || r.phase !== 'vote' || r.asked !== -1 || !r.alive.includes(i)) throw Error('Invalid question');
  const next = { ...r, asked: i, clues: r.clues.map((row) => row.slice()) };
  addClue(next, i);
  return next;
}
// A voter sees its own word and the public clues only. Unknown phrases are weak evidence.
export function suspicion(own: ReturnType<typeof word>, clues: Text[], other: string[]) {
  const text = clues
    .map((c) => c.zh + ' ' + c.en)
    .join(' ')
    .toLowerCase();
  const has = (keys: string[]) => keys.some((k) => text.includes(k));
  return (has(other) ? 1.1 : 0) - (has(own.keys) ? 0.6 : 0);
}
export function vote(r: Spy, pick: number, rand = Math.random): Spy {
  if (r.phase !== 'vote' || !pick || !r.alive.includes(pick)) throw Error('Invalid ballot');
  const votes = Array(r.clues.length).fill(-1);
  for (const i of r.alive) {
    if (i === 0) {
      votes[i] = pick;
      continue;
    }
    const own = word(r, i),
      other = pairs[r.pair].words.find((w) => w !== own)!;
    const candidates = shuffled(
      r.alive.filter((j) => j !== i),
      rand,
    ).map((j) => ({ j, s: suspicion(own, r.clues[j], other.keys) + rand() * 2.7 }));
    votes[i] = candidates.sort((a, b) => b.s - a.s)[0].j;
  }
  return countVotes(r, votes);
}
export function countVotes<P>(r: Spy<P>, votes: number[]): Spy<P> {
  if (
    r.phase !== 'vote' ||
    votes.length !== r.clues.length ||
    votes.some((v, i) => (r.alive.includes(i) ? v === i || !r.alive.includes(v) : v !== -1))
  )
    throw Error('Invalid ballot');
  const pick = votes[0];
  const tally = (i: number) => votes.filter((j) => j === i).length;
  const out = r.order
    .filter((i) => r.alive.includes(i))
    .sort((a, b) => tally(b) - tally(a) || Number(b === pick) - Number(a === pick))[0];
  const alive = r.alive.filter((i) => i !== out);
  const phase =
    out === r.spy
      ? r.spy === 0
        ? 'lost'
        : 'won'
      : out === 0
        ? 'lost'
        : r.round === Math.min(3, r.clues.length - 2)
          ? r.spy === 0
            ? 'won'
            : 'lost'
          : 'count';
  return { ...r, phase, votes, out, alive };
}
export function nextRound<P>(r: Spy<P>): Spy<P> {
  if (r.phase !== 'count') throw Error('No next round');
  return { ...r, phase: 'speak', round: r.round + 1, asked: -1, votes: [], out: -1 };
}
