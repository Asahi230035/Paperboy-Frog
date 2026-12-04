import type {
  FortuneBuffKind,
  TreasureRarity,
  TreasureSlot,
  WearableSlot,
} from './types';

export interface TreasureCatalogItem {
  id: string;
  name: string;
  slot: TreasureSlot;
  rarity: TreasureRarity;
  flavor: string;
  /** Which gacha pool drops this item: cumulative 'stamp' parcel or spendable 'wardrobe' gacha. */
  pool: 'stamp' | 'wardrobe';
}

export interface DailyFortuneSlipDef {
  slipId: string;
  grade: '上上签' | '大吉' | '中吉' | '小吉';
  title: string;
  goodFor: string;
  avoidFor: string;
  frogNote: string;
  buffKind: FortuneBuffKind;
  buffLabel: string;
  weight: number;
}

export const RARITY_LABELS: Record<TreasureRarity, string> = {
  N: '日常邮品',
  R: '报社珍藏',
  SR: '特刊奇物',
  SSR: '青蛙秘宝',
};

export const SLOT_LABELS: Record<TreasureSlot, string> = {
  head: '头饰帽徽',
  desk: '桌角摆件',
  aura: '氛围光环',
  stamp: '纪念邮票',
};

export const WEARABLE_SLOTS: readonly WearableSlot[] = ['head', 'desk', 'aura'];

export const DUPLICATE_WAX_SEALS_BY_RARITY: Record<TreasureRarity, number> = {
  N: 1,
  R: 3,
  SR: 8,
  SSR: 20,
};

export const REDEEM_COST_BY_RARITY: Record<TreasureRarity, number> = {
  N: 3,
  R: 8,
  SR: 20,
  SSR: 45,
};

export const WARDROBE_SINGLE_COST = 100;
export const WARDROBE_FIVE_COST = 450;
export const DEFAULT_STAMP_CHARGE_TARGET = 150;
export const SERENDIPITY_COOLDOWN_MS = 45_000;
export const BASE_SERENDIPITY_CHANCE = 0.012;

export const TREASURE_CATALOG: readonly TreasureCatalogItem[] = [
  // ==================== HEAD ACCESSORIES (6) ====================
  {
    id: 'head_clover',
    name: '四叶草帽徽',
    slot: 'head',
    rarity: 'N',
    pool: 'wardrobe',
    flavor: '在报社门前草坪捡到的幸运草，别在报童帽顶正好迎风晃悠。',
  },
  {
    id: 'head_sprout',
    name: '春日小嫩芽',
    slot: 'head',
    rarity: 'N',
    pool: 'wardrobe',
    flavor: '只要灵感够充足，小青蛙的帽子顶上真的会冒出一对嫩绿新芽。',
  },
  {
    id: 'head_press_card',
    name: 'PRESS 记者卡',
    slot: 'head',
    rarity: 'R',
    pool: 'wardrobe',
    flavor: '印着复古砖红斜杠的特派记者证，插在帽檐边立刻像极了老派大编。',
  },
  {
    id: 'head_sakura',
    name: '早春樱花徽',
    slot: 'head',
    rarity: 'R',
    pool: 'wardrobe',
    flavor: '送早报路过河堤时落在帽顶的春樱，带着淡淡纸墨与花瓣香。',
  },
  {
    id: 'head_duckling',
    name: '头顶小黄鸭',
    slot: 'head',
    rarity: 'SR',
    pool: 'wardrobe',
    flavor: '最擅长 Rubber Duck Debugging 的编外助教，稳稳趴在帽顶陪你排错。',
  },
  {
    id: 'head_star_crown',
    name: '星光小皇冠',
    slot: 'head',
    rarity: 'SSR',
    pool: 'wardrobe',
    flavor: '旧货市场淘来的黄铜微缩王冠，嵌着一颗像红火漆一样温润的宝石。',
  },

  // ==================== DESK PROPS (6) ====================
  {
    id: 'desk_teacup',
    name: '热气马克杯',
    slot: 'desk',
    rarity: 'N',
    pool: 'wardrobe',
    flavor: '泡着焙茶的温润陶杯，敲键盘累了就看一眼缓缓升起的小热气。',
  },
  {
    id: 'desk_succulent',
    name: '迷你多肉盆栽',
    slot: 'desk',
    rarity: 'N',
    pool: 'wardrobe',
    flavor: '红陶小花盆里胖嘟嘟的苔藓莲座，不用浇水也能陪你写一整年代码。',
  },
  {
    id: 'desk_piggybank',
    name: '青蛙存钱罐',
    slot: 'desk',
    rarity: 'R',
    pool: 'wardrobe',
    flavor: '一只圆滚滚的陶瓷小蛙，每敲下一行好字都像投进了一枚清脆铜币。',
  },
  {
    id: 'desk_fishbowl',
    name: '玻璃小鲤鱼缸',
    slot: 'desk',
    rarity: 'R',
    pool: 'wardrobe',
    flavor: '小青蛙从池塘请来做客的小锦鲤，在清澈圆缸里慢悠悠吐着泡泡。',
  },
  {
    id: 'desk_globe',
    name: '黄铜复古地球仪',
    slot: 'desk',
    rarity: 'SR',
    pool: 'wardrobe',
    flavor: '轻轻一拨就能决定下一期《青蛙报》要去哪片互联网海域采风。',
  },
  {
    id: 'desk_gramophone',
    name: '金色发条留声机',
    slot: 'desk',
    rarity: 'SSR',
    pool: 'wardrobe',
    flavor: '上满发条就会在深夜流淌出温柔的雨声与打字机节拍，镇社之宝。',
  },

  // ==================== AMBIENT AURAS (4) ====================
  {
    id: 'aura_sunbeam',
    name: '暖阳微尘光环',
    slot: 'aura',
    rarity: 'R',
    pool: 'wardrobe',
    flavor: '午后斜射进窗台的细碎金尘，把桌角照成一格治愈系动画片场。',
  },
  {
    id: 'aura_firefly',
    name: '晚风萤火光环',
    slot: 'aura',
    rarity: 'SR',
    pool: 'wardrobe',
    flavor: '即便在白天也有几只乖巧的小萤火虫围着报童帽轻轻打转。',
  },
  {
    id: 'aura_sakura',
    name: '落樱微风光环',
    slot: 'aura',
    rarity: 'SR',
    pool: 'wardrobe',
    flavor: '淡淡的复古绯红花瓣随节奏缓缓飘落，让敲键时光像四月的窗边。',
  },
  {
    id: 'aura_stardust',
    name: '活字星尘光环',
    slot: 'aura',
    rarity: 'SSR',
    pool: 'wardrobe',
    flavor: '传说中只有老报人才能看见的金色活字星辉，灵感如银河般闪烁。',
  },

  // ==================== COLLECTIBLE STAMPS / CURIOS (8) ====================
  {
    id: 'stamp_lead_type',
    name: '创刊号活字块',
    slot: 'stamp',
    rarity: 'N',
    pool: 'stamp',
    flavor: '青蛙报社印出第一份晨报时用过的金属字母“F”，边角还沾着老油墨。',
  },
  {
    id: 'stamp_inkwell',
    name: '复古蓝黑墨水瓶',
    slot: 'stamp',
    rarity: 'N',
    pool: 'stamp',
    flavor: '沉甸甸的棱面玻璃瓶，木塞一拔开就能闻见旧书店与松烟的味道。',
  },
  {
    id: 'stamp_paper_boat',
    name: '晨报折纸小船',
    slot: 'stamp',
    rarity: 'N',
    pool: 'stamp',
    flavor: '用多余的试印样张折成的小船，曾载着一则好消息漂过桌角水洼。',
  },
  {
    id: 'stamp_blueberry_candy',
    name: '蓝莓玻璃硬糖',
    slot: 'stamp',
    rarity: 'N',
    pool: 'stamp',
    flavor: '报社前台糖罐里的常客，酸酸甜甜，适合赶稿到下午三点含一颗。',
  },
  {
    id: 'stamp_train_ticket',
    name: '旧电车剪口票根',
    slot: 'stamp',
    rarity: 'R',
    pool: 'stamp',
    flavor: '盖着清晨 06:30 剪票缺口的复古硬卡车票，记录着某次灵感远行。',
  },
  {
    id: 'stamp_fountain_nib',
    name: '银质蘸水钢笔尖',
    slot: 'stamp',
    rarity: 'R',
    pool: 'stamp',
    flavor: '微弹性雕花笔尖，落纸沙沙作响，是批改头版社论的秘密武器。',
  },
  {
    id: 'stamp_telegraph',
    name: '午夜摩尔斯电报机',
    slot: 'stamp',
    rarity: 'SR',
    pool: 'stamp',
    flavor: '滴答滴答——据说在凌晨敲下代码时，它曾替青蛙收到过远方灯塔的电报。',
  },
  {
    id: 'stamp_golden_quill',
    name: '特刊金羽笔',
    slot: 'stamp',
    rarity: 'SR',
    pool: 'stamp',
    flavor: '只用来签署年度珍藏特刊的鎏金羽毛笔，笔尖自带一缕温润星光。',
  },
];

export const TREASURE_CATALOG_MAP: ReadonlyMap<string, TreasureCatalogItem> = new Map(
  TREASURE_CATALOG.map((item) => [item.id, item]),
);

export const STAMP_POOL_ITEMS: readonly TreasureCatalogItem[] = TREASURE_CATALOG.filter(
  (item) => item.pool === 'stamp',
);

export const WARDROBE_POOL_ITEMS: readonly TreasureCatalogItem[] = TREASURE_CATALOG.filter(
  (item) => item.pool === 'wardrobe',
);

export function getTreasureItem(itemId: string): TreasureCatalogItem | undefined {
  return TREASURE_CATALOG_MAP.get(itemId);
}

export const DAILY_FORTUNE_SLIPS: readonly DailyFortuneSlipDef[] = [
  {
    slipId: 'slip_01',
    grade: '上上签',
    title: '头版大捷 · 灵感泉涌',
    goodFor: '攻克硬核难题、重构旧模块、开启新坑',
    avoidFor: '过度纠结细节、忘记喝温水',
    frogNote: '呱！今天油墨顺滑得像丝绸，敲下的每一行都自带金光！',
    buffKind: 'bonus_points',
    buffLabel: '今日赠礼：立刻获赠 +100 可用打字点数',
    weight: 10,
  },
  {
    slipId: 'slip_02',
    grade: '上上签',
    title: '金蛙报喜 · 好运连连',
    goodFor: '去装扮扭蛋机碰碰运气、整理桌角',
    avoidFor: '憋着不休息、久坐不动',
    frogNote: '报童帽今天翘得格外神气，感觉抽装扮会出好东西呱！',
    buffKind: 'wardrobe_discount',
    buffLabel: '今日加持：装扮扭蛋机享 85 折优惠',
    weight: 12,
  },
  {
    slipId: 'slip_03',
    grade: '大吉',
    title: '快马加鞭 · 邮差顺风',
    goodFor: '畅快码字、写长文档、清理待办清单',
    avoidFor: '频繁切窗口分心',
    frogNote: '顺风日！今天攒纪念邮票的进度条跑得比平时更快哦～',
    buffKind: 'stamp_boost',
    buffLabel: '今日加持：纪念邮票累计门槛降低 15%',
    weight: 18,
  },
  {
    slipId: 'slip_04',
    grade: '大吉',
    title: '奇遇盈门 · 满纸生花',
    goodFor: '探索新工具、随手记录奇思妙想',
    avoidFor: '对自己太苛刻',
    frogNote: '风里飘着四叶草的香味，敲键盘时说不定会撞见小惊喜呱！',
    buffKind: 'serendipity_boost',
    buffLabel: '今日加持：桌角打字奇遇触发率 ×1.6',
    weight: 18,
  },
  {
    slipId: 'slip_05',
    grade: '中吉',
    title: '茶香微暖 · 稳步推进',
    goodFor: '把大任务拆成小步骤、温和收尾',
    avoidFor: '临时起意大改架构',
    frogNote: '不急不慌，小青蛙已经泡好热茶在桌角替你计数啦。',
    buffKind: 'wardrobe_discount',
    buffLabel: '今日加持：装扮扭蛋机享 85 折优惠',
    weight: 14,
  },
  {
    slipId: 'slip_06',
    grade: '中吉',
    title: '墨香幽静 · 细水长流',
    goodFor: '阅读长文、补齐单元测试、复盘笔记',
    avoidFor: '熬夜硬撑',
    frogNote: '稳稳敲下的每一次键盘，都会悄悄变成纪念邮票留存下来。',
    buffKind: 'stamp_boost',
    buffLabel: '今日加持：纪念邮票累计门槛降低 15%',
    weight: 14,
  },
  {
    slipId: 'slip_07',
    grade: '小吉',
    title: '窗台小憩 · 蓄力待发',
    goodFor: '伸个懒腰、给小青蛙换身新配饰',
    avoidFor: '焦虑内耗、空腹赶工',
    frogNote: '就算今天节奏慢一点也没关系，先收下这 100 点早安打字点数吧！',
    buffKind: 'bonus_points',
    buffLabel: '今日赠礼：立刻获赠 +100 可用打字点数',
    weight: 8,
  },
  {
    slipId: 'slip_08',
    grade: '小吉',
    title: '微风拂页 · 偶得拾遗',
    goodFor: '翻看往期报刊、清理桌面杂物',
    avoidFor: '忘记保存草稿',
    frogNote: '轻轻敲、慢慢写，桌角的偶遇常常藏在最不经意的时刻呱。',
    buffKind: 'serendipity_boost',
    buffLabel: '今日加持：桌角打字奇遇触发率 ×1.6',
    weight: 6,
  },
];

export const SERENDIPITY_WHISPERS: readonly string[] = [
  '呱！刚刚那串敲键节奏真好听，像雨点落在荷叶上～',
  '小纸条掉落：「写累了记得眨眨眼、喝口温水，报社不催稿！」',
  '桌角小签文：「今天敲下的每一个字，都会在未来替你发光。」',
  '呱嘿，我在打字机滚筒缝里捡到了一缕阳光，分你一半！',
  '编辑部密电：「你现在的手感稳得像老牌打字机，继续保持！」',
];

export function formatPointsCritToast(personaId: string, bonusPoints: number): string {
  if (personaId === 'snarky_editor') {
    return `啧，这波手速还算像样！老编批你 +${bonusPoints} 可用打字点数去抽装扮。`;
  }
  if (personaId === 'retro_paperboy') {
    return `灵感暴击呱！铅字落纸铿锵有力，额外入账 +${bonusPoints} 可用点数！`;
  }
  return `呱✨ 触发灵感暴击！额外获赠 +${bonusPoints} 可用打字点数，离新装扮更近啦！`;
}

export function formatCloverSealsToast(personaId: string, seals: number): string {
  if (personaId === 'snarky_editor') {
    return `桌角飘来一株四叶草，顺手折成 +${seals} 枚火漆印塞你抽屉里了。`;
  }
  if (personaId === 'retro_paperboy') {
    return `幸得清风送来四叶草，谨奉 +${seals} 枚报社火漆印供阁下兑换珍藏。`;
  }
  return `🍀 桌角飘落幸运四叶草！小青蛙悄悄为你收好 +${seals} 枚报社火漆印～`;
}

export function formatBonusParcelToast(personaId: string): string {
  if (personaId === 'snarky_editor') {
    return '稀罕事！天降一个加急「纪念邮票包」，别光傻乐，记得去拆！';
  }
  if (personaId === 'retro_paperboy') {
    return '号外号外！远方邮差额外捎来 1 份「纪念邮票包」，已候在桌角！';
  }
  return '🎁 哇！天降加急「纪念邮票包」+1，点我头顶的小邮包就能免费拆开哦！';
}
