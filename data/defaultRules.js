'use strict';

/**
 * 规则包定义
 * - original: 用户照片中完整的 29 条原版纸条规则（含打印纸 25 条 + 电脑屏幕 4 条）
 * - xhs_mechanics: 小红书热门「牌局机制整活」扩充包
 * - xhs_action: 小红书热门「气氛与动作整活」扩充包
 * - xhs_chaos: 小红书热门「欧皇卡与全场大事件」扩充包
 * - custom: 用户自定义添加/批量导入的纸条
 */
const RULE_PACKS = [
  {
    id: 'original',
    name: '照片原版纸条',
    shortName: '原版纸条',
    description: '完整收录你提供的打印纸与屏幕中的全部 29 条原版规则',
    defaultEnabled: true,
    accent: 'jade'
  },
  {
    id: 'xhs_mechanics',
    name: '小红书 · 牌局机制整活',
    shortName: '机制整活',
    description: '卧底帮下家胡、禁语、盲换手牌等不靠体力靠脑洞的高能玩法',
    defaultEnabled: true,
    accent: 'cobalt'
  },
  {
    id: 'xhs_action',
    name: '小红书 · 气氛动作整活',
    shortName: '气氛动作',
    description: '夸赞上家、方言报牌、比心击掌等聚会笑料制造机',
    defaultEnabled: true,
    accent: 'amber'
  },
  {
    id: 'xhs_chaos',
    name: '小红书 · 欧皇与全场事件',
    shortName: '全场/欧皇',
    description: '全员纸条作废霸王条、免死金牌、互换纸条等逆转局势神卡',
    defaultEnabled: true,
    accent: 'crimson'
  },
  {
    id: 'custom',
    name: '我的自定义纸条',
    shortName: '自定义',
    description: '你自己新增或批量粘贴导入的专属牌桌规则',
    defaultEnabled: true,
    accent: 'plum'
  }
];

const CATEGORIES = {
  reveal: { label: '明牌/换牌', color: 'cobalt' },
  limit: { label: '禁牌/限制', color: 'jade' },
  win_special: { label: '奇葩胡法', color: 'plum' },
  action: { label: '动作/整活', color: 'amber' },
  global: { label: '全场霸王条', color: 'crimson' },
  lucky: { label: '欧皇/幸运卡', color: 'gold' }
};

const DEFAULT_RULES = [
  // =====================================================
  // 一、照片原版纸条库（打印纸 25 条 + 电脑屏幕 4 条 = 29 条）
  // =====================================================
  {
    id: 'orig-01',
    pack: 'original',
    category: 'reveal',
    text: '本局全程公开你的手牌 3 张',
    tip: '开局起手任选 3 张手牌翻开亮明，直至本局结束。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-02',
    pack: 'original',
    category: 'global',
    text: '本局所有玩家纸条作废，以此条为准：每次打出一条学鸡叫，打出九（条、筒、万）绕桌一圈',
    tip: '抽到此条可立即拍桌亮出！全员原有纸条失效，所有人共同执行本条规则。',
    isGlobal: true,
    enabled: true
  },
  {
    id: 'orig-03',
    pack: 'original',
    category: 'reveal',
    text: '本局全程公开你的手牌',
    tip: '终极明牌局！你的全部手牌正面朝上放桌上打完本局。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-04',
    pack: 'original',
    category: 'limit',
    text: '本局手里必须有白板才能胡牌',
    tip: '胡牌时手牌中至少包含 1 张白板（含碰/杠的明牌由牌桌约定）。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-05',
    pack: 'original',
    category: 'limit',
    text: '本局不能自摸胡牌',
    tip: '只能吃炮（点炮）胡牌，自己摸到绝张也不能胡！',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-06',
    pack: 'original',
    category: 'limit',
    text: '本局不能碰牌',
    tip: '全靠自己摸或吃（视本地玩法），别人打出对子也忍住别喊碰。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-07',
    pack: 'original',
    category: 'action',
    text: '本局摸到三万时，留下做 5 个蹲起，打出则无事发生',
    tip: '要牌还是要腿？留三万就原地做 5 个蹲起，直接打出去就逃过一劫。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-08',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有“东西南北”不能胡牌',
    tip: '胡牌前必须把手里所有风牌（东、南、西、北）清空。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-09',
    pack: 'original',
    category: 'win_special',
    text: '本局胡牌方式为“凑齐自己的手机号 + 3 张任意牌”',
    tip: '超强脑洞胡法！手机号中的 0 通常可用白板/筒子/约定牌代替，11 位数字 + 3 张任意牌 = 14 张直接胡！',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-10',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有四筒不能胡牌',
    tip: '手里带着四筒一律不准胡，必须先甩掉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-11',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有六筒不能胡牌',
    tip: '手里带着六筒一律不准胡，必须先甩掉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-12',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有六万不能胡牌',
    tip: '手里带着六万一律不准胡，必须先甩掉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-13',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有三条不能胡牌',
    tip: '手里带着三条一律不准胡，必须先甩掉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-14',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有七万不能胡牌',
    tip: '手里带着七万一律不准胡，必须先甩掉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-15',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有二条不能胡牌',
    tip: '手里带着二条一律不准胡，必须先甩掉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-16',
    pack: 'original',
    category: 'reveal',
    text: '本局碰牌时，互相抽取对方 3 张手牌',
    tip: '每次你碰别人的牌，立刻和被碰者互相盲抽对方 3 张手牌交换！',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-17',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有九条不能胡牌',
    tip: '手里带着九条一律不准胡，必须先甩掉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-18',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有白板不能胡牌',
    tip: '手里带着白板一律不准胡，必须先甩掉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-19',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有九筒不能胡牌',
    tip: '手里带着九筒一律不准胡，必须先甩掉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-20',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有一万不能胡牌',
    tip: '手里带着一万一律不准胡，必须先甩掉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-21',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有红中不能胡牌',
    tip: '手里带着红中一律不准胡，必须先甩掉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-22',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有红中才能胡牌',
    tip: '没有红中不许胡，摸到红中赶紧死死攥紧！',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-23',
    pack: 'original',
    category: 'action',
    text: '本局牌里有五（条、筒、万），必须站起来玩，打出即可坐下',
    tip: '只要手牌中还有任意一张 5，就必须全程起立打牌，全打出才能落座。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-24',
    pack: 'original',
    category: 'limit',
    text: '本局牌里有东风不能胡牌',
    tip: '手里带着东风一律不准胡，必须先甩掉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-25',
    pack: 'original',
    category: 'action',
    text: '本局摸到一万时，留下做 5 个蹲起，打出则无事发生',
    tip: '留下就做 5 个蹲起，果断切掉则平安无事。',
    isGlobal: false,
    enabled: true
  },
  // 电脑屏幕上方可见的 4 条原版规则
  {
    id: 'orig-26',
    pack: 'original',
    category: 'action',
    text: '本局打出三（条、筒、万）时，指定一名玩家做 3 个扩胸运动',
    tip: '自己不累，专治牌友！每次切出 3 就能点名一人活动筋骨。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-27',
    pack: 'original',
    category: 'action',
    text: '本局打出二（条、筒、万）时，指定一名玩家做 2 个扩胸运动',
    tip: '每次切出 2 就能指定任意一位牌友做 2 个扩胸运动。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-28',
    pack: 'original',
    category: 'lucky',
    text: '中奖！你赢了！（所有玩家一局只限一次，本局跳过需重新再摸一张纸条）',
    tip: '幸运彩蛋签！可按桌规领一个小奖励或免罚一次，然后点击「再摸一张」抽取正式规则。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'orig-29',
    pack: 'original',
    category: 'reveal',
    text: '本局全程公开你的手牌 6 张',
    tip: '半副身家亮给全场看！起手选 6 张手牌翻开亮明直到本局结束。',
    isGlobal: false,
    enabled: true
  },

  // =====================================================
  // 二、小红书热门 · 牌局机制整活（10 条）
  // =====================================================
  {
    id: 'xhs-m01',
    pack: 'xhs_mechanics',
    category: 'win_special',
    text: '【秘密卧底】本局你的任务是暗中喂牌帮下家胡牌，下家胡牌视作你赢！',
    tip: '千万别表现得太明显，如果自己不小心自摸反而算任务失败。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-m02',
    pack: 'xhs_mechanics',
    category: 'limit',
    text: '本局全程禁止说出“胡、碰、杠、吃”四个字，只能用暗号代替（如“我好了 / 贴贴”）',
    tip: '顺嘴喊出原词就算违规！快提前想好你的专属暗号。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-m03',
    pack: 'xhs_mechanics',
    category: 'reveal',
    text: '本局起手理完牌后，必须与对家盲换 3 张手牌',
    tip: '各自挑出 3 张牌盖着推给对家交换，主打一个听天由命。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-m04',
    pack: 'xhs_mechanics',
    category: 'limit',
    text: '本局手牌必须严格只保留两种花色（缺一门）才能胡牌',
    tip: '筒、条、万三门中必须打缺一门，体验川麻血战风味。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-m05',
    pack: 'xhs_mechanics',
    category: 'limit',
    text: '本局全程只能用非惯用手（如左手）摸牌、理牌和出牌',
    tip: '另一只手请老实背在身后或放在腿上，不许偷偷帮忙！',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-m06',
    pack: 'xhs_mechanics',
    category: 'limit',
    text: '本局胡牌时，牌型里必须至少有一组“顺子”且不能有任何“碰牌”',
    tip: '纯门前清考验，坚持靠自己把牌顺出来。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-m07',
    pack: 'xhs_mechanics',
    category: 'win_special',
    text: '【听牌预警】本局一旦进入听牌状态，必须大声宣布“各位注意，我已经听牌了！”',
    tip: '明目张胆地恐吓全场，看看谁敢给你点炮。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-m08',
    pack: 'xhs_mechanics',
    category: 'reveal',
    text: '本局每当有玩家杠牌时，你可以免费偷看任意一家 2 张手牌',
    tip: '坐山观虎斗，顺便当一回牌桌情报局。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-m09',
    pack: 'xhs_mechanics',
    category: 'limit',
    text: '本局出牌必须在轮到你后的 5 秒内完成，超时则随机盲切最右边一张牌',
    tip: '闪电快棋模式！拒绝长考，主打手速与直觉。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-m10',
    pack: 'xhs_mechanics',
    category: 'win_special',
    text: '本局胡牌方式新增一条：凑齐“1 到 9 任意花色一条龙 + 任意 5 张牌”也可直接胡！',
    tip: '不限同花色，只要 1~9 数字集齐外加 5 张任意牌即可宣布胡牌。',
    isGlobal: false,
    enabled: true
  },

  // =====================================================
  // 三、小红书热门 · 气氛与动作整活（8 条）
  // =====================================================
  {
    id: 'xhs-a01',
    pack: 'xhs_action',
    category: 'action',
    text: '本局每次轮到你出牌前，必须真诚夸赞上家一句（不能重复）',
    tip: '例：“你今天气质绝了”“这张牌切得真帅”，词穷算违规！',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-a02',
    pack: 'xhs_action',
    category: 'action',
    text: '本局全程必须用方言或塑料英语报出自己打出的每一张牌',
    tip: '例：“Three 万！”“One 鸡！”越塑料越有节目效果。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-a03',
    pack: 'xhs_action',
    category: 'action',
    text: '本局全程开启“高冷面瘫模式”：绝对不能笑出声，笑一次做 3 个蹲起',
    tip: '牌友们可以尽情逗你，憋不住笑就原地接受惩罚！',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-a04',
    pack: 'xhs_action',
    category: 'action',
    text: '本局每次碰牌或杠牌时，必须起身向对方鞠躬并说“谢谢老板送的大礼！”',
    tip: '礼多人不怪，情绪价值先给到位。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-a05',
    pack: 'xhs_action',
    category: 'action',
    text: '本局摸到或打出“发财”时，必须双手抱拳大喊“恭喜发财，红包拿来！”',
    tip: '声音要洪亮，手势要到位，过年气氛瞬间拉满。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-a06',
    pack: 'xhs_action',
    category: 'action',
    text: '本局打出“八（条、筒、万）”时，必须和下家击掌一次才能继续',
    tip: '打出“发发发”的 8，给下家也传递一点好运。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-a07',
    pack: 'xhs_action',
    category: 'action',
    text: '本局每打出一张“万”字牌，必须摸一下自己的鼻子并装作无事发生',
    tip: '看看几圈之后大家能不能识破你的秘密纸条！',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-a08',
    pack: 'xhs_action',
    category: 'action',
    text: '本局如果有人自摸或你点炮了，必须用霸总/甄嬛传语气发表 10 秒感言',
    tip: '例：“这牌局，终究是错付了……”',
    isGlobal: false,
    enabled: true
  },

  // =====================================================
  // 四、小红书热门 · 欧皇卡与全场大事件（6 条）
  // =====================================================
  {
    id: 'xhs-c01',
    pack: 'xhs_chaos',
    category: 'global',
    text: '本局所有玩家纸条作废，以此条为准：起手理完牌后，全员把整副手牌顺时针传给下家打完本局！',
    tip: '全场大乱斗！你刚理好的天胡好牌，下一秒就归下家了！',
    isGlobal: true,
    enabled: true
  },
  {
    id: 'xhs-c02',
    pack: 'xhs_chaos',
    category: 'global',
    text: '本局所有玩家纸条作废，以此条为准：本局全场明牌开打，所有人把全部手牌摊开！',
    tip: '零信息差巅峰对决！明牌博弈比拼谁算得更远。',
    isGlobal: true,
    enabled: true
  },
  {
    id: 'xhs-c03',
    pack: 'xhs_chaos',
    category: 'global',
    text: '本局所有玩家纸条作废，以此条为准：本局全员禁止说任何数字，报牌只能用比喻（如“两条腿”“发财”）',
    tip: '例：一条叫“小鸡”，二筒叫“眼镜”，说出数字算违规！',
    isGlobal: true,
    enabled: true
  },
  {
    id: 'xhs-c04',
    pack: 'xhs_chaos',
    category: 'lucky',
    text: '【欧皇免死金牌】本局你无任何限制！且本局可任选一次把 1 张废牌强行与任意一家盲换',
    tip: '全场唯一特权玩家，稳稳收下这一局的快乐。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-c05',
    pack: 'xhs_chaos',
    category: 'lucky',
    text: '【命运反转卡】起手前可指定任意一名玩家，强行与他互换本局抽到的纸条！',
    tip: '把未知的快乐（或痛苦）转嫁给最想整蛊的那位朋友。',
    isGlobal: false,
    enabled: true
  },
  {
    id: 'xhs-c06',
    pack: 'xhs_chaos',
    category: 'lucky',
    text: '【上帝视角】本局你无额外限制，且拥有一次机会偷看任意一名玩家的全部手牌 3 秒！',
    tip: '关键听牌时刻亮出此条，直接看穿对手底牌。',
    isGlobal: false,
    enabled: true
  }
];

module.exports = {
  RULE_PACKS,
  CATEGORIES,
  DEFAULT_RULES
};
