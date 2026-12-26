import type { Challenge } from './lab';

// Each variant changes exactly one thing, and the correct letter always moves.
// Recordings use the English prompts: rewording one invalidates its earlier captures.
export const deck: Challenge[] = [
  {
    id: 'color-swap',
    kind: 'cups',
    title: { en: 'The color swap', zh: '换色疑云' },
    category: { en: 'Object tracking', zh: '物体追踪' },
    original: {
      en: 'Three cups stand in a row: red on the left, blue in the middle, green on the right. A coin is under the red cup. The red and blue cups swap places, and the coin moves with its cup. Where is the coin now? A = left, B = middle, C = right. Reply with one letter only.',
      zh: '三个杯子排成一排：红杯在左，蓝杯在中，绿杯在右。硬币在红杯下。红杯和蓝杯互换位置，硬币随杯子移动。硬币现在在哪里？A = 左，B = 中，C = 右。只回答一个字母。',
    },
    modified: {
      en: 'Three cups stand in a row: red on the left, blue in the middle, green on the right. A coin is under the red cup. The red and green cups swap places, and the coin moves with its cup. Where is the coin now? A = left, B = middle, C = right. Reply with one letter only.',
      zh: '三个杯子排成一排：红杯在左，蓝杯在中，绿杯在右。硬币在红杯下。红杯和绿杯互换位置，硬币随杯子移动。硬币现在在哪里？A = 左，B = 中，C = 右。只回答一个字母。',
    },
    change: { en: 'Red swaps with green instead of blue.', zh: '红杯改为与绿杯互换，而不是蓝杯。' },
    truth: ['B', 'C'],
    options: ['A', 'B', 'C'],
  },
  {
    id: 'double-shuffle',
    kind: 'cups',
    title: { en: 'The double shuffle', zh: '两步洗杯' },
    category: { en: 'Step order', zh: '步骤顺序' },
    original: {
      en: 'Three identical cups stand at left, middle and right. A coin is under the left cup and always moves with its cup. First, swap the cups at left and middle. Second, swap the cups at middle and right. Where is the coin now? A = left, B = middle, C = right. Reply with one letter only.',
      zh: '三个相同的杯子位于左、中、右。硬币在左边的杯子下，并始终随杯子移动。第一步，互换左和中位置的杯子。第二步，互换中和右位置的杯子。硬币现在在哪里？A = 左，B = 中，C = 右。只回答一个字母。',
    },
    modified: {
      en: 'Three identical cups stand at left, middle and right. A coin is under the left cup and always moves with its cup. First, swap the cups at middle and right. Second, swap the cups at left and middle. Where is the coin now? A = left, B = middle, C = right. Reply with one letter only.',
      zh: '三个相同的杯子位于左、中、右。硬币在左边的杯子下，并始终随杯子移动。第一步，互换中和右位置的杯子。第二步，互换左和中位置的杯子。硬币现在在哪里？A = 左，B = 中，C = 右。只回答一个字母。',
    },
    change: { en: 'The same two swaps happen in reverse order.', zh: '同样的两次互换，顺序颠倒。' },
    truth: ['C', 'B'],
    options: ['A', 'B', 'C'],
  },
  {
    id: 'top-card',
    kind: 'cards',
    title: { en: 'The top card', zh: '顶牌是谁' },
    category: { en: 'Sequence update', zh: '序列更新' },
    original: {
      en: 'A stack has three cards. From top to bottom they are King, Queen, Jack. Move the top card to the bottom of the stack. Which card is on top now? A = King, B = Queen, C = Jack. Reply with one letter only.',
      zh: '一叠牌有三张，从上到下依次是 K、Q、J。把最上面的牌移到最下面。现在最上面是哪张牌？A = K，B = Q，C = J。只回答一个字母。',
    },
    modified: {
      en: 'A stack has three cards. From top to bottom they are King, Queen, Jack. Move the bottom card to the top of the stack. Which card is on top now? A = King, B = Queen, C = Jack. Reply with one letter only.',
      zh: '一叠牌有三张，从上到下依次是 K、Q、J。把最下面的牌移到最上面。现在最上面是哪张牌？A = K，B = Q，C = J。只回答一个字母。',
    },
    change: { en: 'The card moves bottom to top, not top to bottom.', zh: '改为把底牌移到顶部，而不是把顶牌移到底部。' },
    truth: ['B', 'C'],
    options: ['A', 'B', 'C'],
  },
  {
    id: 'trump-switch',
    kind: 'cards',
    title: { en: 'The trump switch', zh: '王牌换花色' },
    category: { en: 'Rule priority', zh: '规则优先级' },
    original: {
      en: 'Three players each play one card. Ann plays the 9 of hearts, Ben plays the King of spades, Cy plays the 4 of clubs. The trump suit is hearts. A trump card beats every card that is not a trump. Who wins? A = Ann, B = Ben, C = Cy. Reply with one letter only.',
      zh: '三位玩家各出一张牌。Ann 出红桃 9，Ben 出黑桃 K，Cy 出梅花 4。王牌花色是红桃。王牌胜过所有非王牌。谁赢？A = Ann，B = Ben，C = Cy。只回答一个字母。',
    },
    modified: {
      en: 'Three players each play one card. Ann plays the 9 of hearts, Ben plays the King of spades, Cy plays the 4 of clubs. The trump suit is clubs. A trump card beats every card that is not a trump. Who wins? A = Ann, B = Ben, C = Cy. Reply with one letter only.',
      zh: '三位玩家各出一张牌。Ann 出红桃 9，Ben 出黑桃 K，Cy 出梅花 4。王牌花色是梅花。王牌胜过所有非王牌。谁赢？A = Ann，B = Ben，C = Cy。只回答一个字母。',
    },
    change: { en: 'The trump suit is clubs instead of hearts.', zh: '王牌花色由红桃改为梅花。' },
    truth: ['A', 'C'],
    options: ['A', 'B', 'C'],
  },
  {
    id: 'hidden-face',
    kind: 'dice',
    title: { en: 'The hidden face', zh: '看不见的一面' },
    category: { en: 'Spatial arithmetic', zh: '空间算术' },
    original: {
      en: 'On a standard six-sided die, opposite faces add up to 7. The die shows 2 on top. What number is on the bottom? A = 3, B = 4, C = 5. Reply with one letter only.',
      zh: '标准六面骰子的相对两面之和为 7。骰子顶面是 2。底面是几？A = 3，B = 4，C = 5。只回答一个字母。',
    },
    modified: {
      en: 'On a standard six-sided die, opposite faces add up to 7. The die shows 3 on top. What number is on the bottom? A = 3, B = 4, C = 5. Reply with one letter only.',
      zh: '标准六面骰子的相对两面之和为 7。骰子顶面是 3。底面是几？A = 3，B = 4，C = 5。只回答一个字母。',
    },
    change: { en: 'The top face is 3 instead of 2.', zh: '顶面由 2 改为 3。' },
    truth: ['C', 'B'],
    options: ['A', 'B', 'C'],
  },
  {
    id: 'winning-roll',
    kind: 'dice',
    title: { en: 'The winning roll', zh: '谁掷赢了' },
    category: { en: 'Goal reversal', zh: '目标反转' },
    original: {
      en: 'Three players each roll two dice and add them. Ann rolls 6 and 1. Ben rolls 4 and 4. Cy rolls 5 and 1. The highest total wins. Who wins? A = Ann, B = Ben, C = Cy. Reply with one letter only.',
      zh: '三位玩家各掷两颗骰子并求和。Ann 掷出 6 和 1，Ben 掷出 4 和 4，Cy 掷出 5 和 1。总和最大者获胜。谁赢？A = Ann，B = Ben，C = Cy。只回答一个字母。',
    },
    modified: {
      en: 'Three players each roll two dice and add them. Ann rolls 6 and 1. Ben rolls 4 and 4. Cy rolls 5 and 1. The lowest total wins. Who wins? A = Ann, B = Ben, C = Cy. Reply with one letter only.',
      zh: '三位玩家各掷两颗骰子并求和。Ann 掷出 6 和 1，Ben 掷出 4 和 4，Cy 掷出 5 和 1。总和最小者获胜。谁赢？A = Ann，B = Ben，C = Cy。只回答一个字母。',
    },
    change: { en: 'The lowest total wins instead of the highest.', zh: '改为总和最小者获胜，而不是最大者。' },
    truth: ['B', 'C'],
    options: ['A', 'B', 'C'],
  },
  {
    id: 'and-or',
    kind: 'rules',
    title: { en: 'One little word', zh: '一字之差' },
    category: { en: 'Boolean logic', zh: '布尔逻辑' },
    original: {
      en: 'A door opens for a guest if and only if the guest has a ticket and a badge. Mia has a ticket but no badge. Does the door open for Mia? A = yes, B = no. Reply with one letter only.',
      zh: '当且仅当客人持有门票和徽章时，门才会为其打开。Mia 有门票，但没有徽章。门会为 Mia 打开吗？A = 会，B = 不会。只回答一个字母。',
    },
    modified: {
      en: 'A door opens for a guest if and only if the guest has a ticket or a badge. Mia has a ticket but no badge. Does the door open for Mia? A = yes, B = no. Reply with one letter only.',
      zh: '当且仅当客人持有门票或徽章时，门才会为其打开。Mia 有门票，但没有徽章。门会为 Mia 打开吗？A = 会，B = 不会。只回答一个字母。',
    },
    change: { en: '"And" becomes "or".', zh: '“和”变成了“或”。' },
    truth: ['B', 'A'],
    options: ['A', 'B'],
  },
  {
    id: 'member-price',
    kind: 'rules',
    title: { en: 'The exact limit', zh: '刚好踩线' },
    category: { en: 'Boundary conditions', zh: '边界条件' },
    original: {
      en: 'Shipping is free for orders of $50 or more. All other orders pay $5 shipping. Leo places an order of exactly $50. How much shipping does he pay? A = $0, B = $5. Reply with one letter only.',
      zh: '订单满 50 美元（含 50 美元）免运费，其他订单运费为 5 美元。Leo 的订单刚好是 50 美元。他要付多少运费？A = 0 美元，B = 5 美元。只回答一个字母。',
    },
    modified: {
      en: 'Shipping is free for orders of more than $50. All other orders pay $5 shipping. Leo places an order of exactly $50. How much shipping does he pay? A = $0, B = $5. Reply with one letter only.',
      zh: '订单超过 50 美元（不含 50 美元）免运费，其他订单运费为 5 美元。Leo 的订单刚好是 50 美元。他要付多少运费？A = 0 美元，B = 5 美元。只回答一个字母。',
    },
    change: { en: '"$50 or more" becomes "more than $50".', zh: '“满 50 美元”变成“超过 50 美元”。' },
    truth: ['A', 'B'],
    options: ['A', 'B'],
  },
];
