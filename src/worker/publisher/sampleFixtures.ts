import { join } from 'node:path';
import type { EditionPlan } from '@shared/edition';
import { fileToDataUri } from './assetInliner';

/**
 * Development-only editorial stress-test fixtures covering all boundary layouts:
 *   - 16:9 landscape screenshot
 *   - 3:4 portrait poster
 *   - 1:1 square artwork
 *   - 0-image text-only graceful degradation
 *   - Ultra-short 1-line title, ultra-long 40-char title, and pure English tech title
 */
export function createSampleNewspaperPlan(assetsDir: string): EditionPlan {
  const sampleMediaDir = join(assetsDir, 'themes', '_shared', 'sample_media');
  const game16x9 = fileToDataUri(join(sampleMediaDir, 'sample_game_16x9.jpg'));
  const anime3x4 = fileToDataUri(join(sampleMediaDir, 'sample_anime_3x4.jpg'));
  const web1x1 = fileToDataUri(join(sampleMediaDir, 'sample_web_1x1.jpg'));

  return {
    editionId: 'sample_post_012',
    issueNo: 12,
    issueType: 'newspaper',
    themeId: 'classic_newspaper',
    language: 'zh',
    title: '独立游戏与开源拾遗',
    subtitle: '手工像素、本地优先与慢节奏阅读的晨间精选',
    topicBanner: '科技开源 × 独立游戏 × 互联网拾遗',
    publishedDate: '2026-11-26',
    exploreDurationLabel: '2h 15m',
    weatherLine: '微晴 · 宜读慢报',
    personaName: '治愈系小旅人',
    frogEditorNote:
      '呱，今天早晨我在几个游戏博客和开源水塘边晃了两小时，捡回几张耐看的实机图和长文。泡杯热茶慢慢翻吧，喜欢哪篇记得点角落小印章告诉我！',
    leadArticle: {
      itemUid: 'lead_01',
      eyebrow: '头版头条 · 16:9 横图印刷框示范',
      title: '《像素邮差物语》中文试玩爆火：当手工像素与慢节奏叙事重新打动玩家',
      deck: '两人独立团队历时三年打磨的海滨小镇送报冒险新作，本周放出 45 分钟免费试玩版，在 Steam 收获 96% 好评与大量美术复盘讨论。',
      paragraphs: [
        '在过去一周的独立游戏社区与 Hacker News 创意板块中，这款没有任何抽卡数值、也没有倒计时压迫感的小镇送报游戏意外成为热议焦点。开发者在公开日志中提到，全作禁用纯黑硬轮廓线，转而根据清晨、午后与黄昏微调色温。',
        '相比追求宏大开放世界的商业大作，玩家更被街角旧书店的遮阳棚光影、邮筒旁的盆栽，以及骑车下坡望见海面的松弛瞬间击中。评论区多位独立创作者指出，“克制审美 + 完整小闭环”正成为今年最受欢迎的作品气质。',
      ],
      pullQuote:
        '编辑摘记：外部实机截图进入晨报版面时，通过 1px 油墨框、3px 暖纸衬边与轻微新闻纸色温融合，既完整呈现画面内容，又绝不打破复古报纸的纸张一体感。',
      tags: ['独立游戏', '像素美术'],
      evidenceLevel: 'full_content',
      spotKind: 'book',
      sources: [
        {
          platform: 'Steam 96%',
          url: 'https://store.steampowered.com/',
          author: 'Tide & Ink',
          publishedAt: '11-25',
          label: '查看商店与日志',
        },
        {
          platform: 'Devlog',
          url: 'https://store.steampowered.com/news/',
        },
      ],
      media: game16x9
        ? [
            {
              url: game16x9,
              width: 1600,
              height: 900,
              figTag: 'FIG.01',
              caption: '《像素邮差物语》黄昏海滨街道实机画面 · 报刊暖纸微调滤镜',
            },
          ]
        : [],
    },
    briefItems: [
      {
        itemUid: 'brief_01',
        eyebrow: '极短标题压测',
        title: 'SQLite 3.50 发布',
        paragraphs: [
          '进一步优化 WAL 模式下的并发读吞吐与全文检索索引体积，对本地桌面应用几乎零迁移成本即可直接受益。',
        ],
        tags: ['数据库'],
        evidenceLevel: 'full_content',
        sources: [
          {
            platform: 'RSS',
            url: 'https://sqlite.org/',
            label: 'sqlite.org',
          },
        ],
        media: [],
      },
      {
        itemUid: 'brief_02',
        eyebrow: '纯英文技术标题',
        title: 'Aseprite-Compatible Open Pipeline for Crisp Hi-Bit Sprites',
        paragraphs: [
          '一套轻量开源命令行工具，可将多层像素动画自动合盘为带 JSON 锚点清单的 Sprite Sheet，并强制校验零 Mixels 与调色板漂移。',
        ],
        tags: ['GitHub'],
        evidenceLevel: 'full_content',
        isEnglishTitle: true,
        sources: [
          {
            platform: 'GitHub',
            url: 'https://github.com/',
            label: '★ 2.4k',
          },
        ],
        media: [],
      },
      {
        itemUid: 'brief_03',
        eyebrow: '本地 AI 趋势',
        title: 'Local-First 桌面工具的安静复兴',
        paragraphs: [
          '越来越多独立开发者选择 SQLite 单文件 + 自带 API Key + 静态 PDF 交付，告别弹窗焦虑与强制云端账号绑定。',
        ],
        tags: ['HN'],
        evidenceLevel: 'snippet',
        sources: [
          {
            platform: 'HN',
            url: 'https://news.ycombinator.com/',
            label: '讨论串',
          },
        ],
        media: [],
      },
    ],
    featureArticles: [
      {
        itemUid: 'sub_01',
        eyebrow: '无图条目优雅降级 · 印刷与字体',
        title: '为什么纸质报刊的“呼吸留白”在电子屏幕上依然成立？',
        paragraphs: [
          '一项面向中文长文阅读体验的排版实验显示，当条目没有配图时，依靠清晰的字号阶梯、低对比度暖新闻纸色（#F5F0E6）与 28% 左右呼吸留白，反而能形成最舒缓的阅读节奏，无需硬塞装饰占位图。',
        ],
        tags: ['排版'],
        evidenceLevel: 'full_content',
        sources: [
          {
            platform: '独立博客',
            url: 'https://example.com/editorial-whitespace',
            author: '林砚',
            publishedAt: '2026-11-24',
            label: '阅读全文',
          },
        ],
        media: [],
      },
      {
        itemUid: 'p2_01',
        eyebrow: '超长 40 字标题压测 · 无图长文版式',
        title:
          '从零构建不依赖重型浏览器集群的本地轻量级多源信息聚合与可溯源证据分级评估管线完整实录',
        paragraphs: [
          '许多个人 AI 摘要项目在运行两周后都会撞上同一堵墙：模型开始凭借模糊标题自行脑补细节，或是把同一条旧闻换个措辞连续推送三天。这篇文章开源了一套极简的三级证据状态机（FULL_CONTENT / SNIPPET / METADATA_ONLY），强制要求编排层只能基于真实提取的正文展开深度评论。',
          '实测表明，将粗筛交给快模型、把主编策展交给强模型，再配合 SQLite 持续内容池的规范化 URL 去重，单期完整探索与出刊的 Token 开销可稳定压在极低水平。',
        ],
        tags: ['开源', 'AI工程'],
        evidenceLevel: 'full_content',
        sources: [
          {
            platform: 'GitHub',
            url: 'https://github.com/paperboy-frog/evidence-pipeline-notes',
            publishedAt: '2026-11-25',
            label: '仓库主页',
          },
          { platform: 'arXiv', url: 'https://arxiv.org/' },
        ],
        media: [],
      },
      {
        itemUid: 'p2_02',
        eyebrow: '3:4 竖版海报混排 · 番剧与作画',
        title: '《雨夜电车与旧书店》十月番剧拾遗：慢节奏背景美术访谈',
        paragraphs: [
          '当外部抓取到 3:4 竖版番剧海报或图书封面时，排版引擎自动路由至左侧竖图分栏，完整保留人物构图与标题视觉，绝不硬塞横框造成难看的裁切。',
          '美术监督在访谈中详细拆解了雨滴反光与暖黄书店橱窗的色彩配比，令人倍感治愈。',
        ],
        tags: ['动漫', '美术'],
        evidenceLevel: 'full_content',
        sources: [
          {
            platform: 'Bangumi',
            url: 'https://bgm.tv/',
            author: '新番档案',
            publishedAt: '2026-11-25',
            label: '条目详情',
          },
        ],
        media: anime3x4
          ? [{ url: anime3x4, width: 750, height: 1000, caption: '3:4 官方主视觉海报' }]
          : [],
      },
      {
        itemUid: 'p2_03',
        eyebrow: '1:1 方图侧栏混排 · CREATIVE WEB',
        title: 'Mossy Window：用极简 Canvas 在浏览器里养一窗随天气落雨的像素苔藓',
        paragraphs: [
          '仅有 4KB 源码的纯前端实验小站，结合本地时间与微粒雨滴物理效果，在浏览器窗边种出一片安静生长的数字苔藓，非常适合当作桌面背景伴读小玩具。',
        ],
        tags: ['Creative Web'],
        evidenceLevel: 'full_content',
        sources: [
          {
            platform: 'Indie Web',
            url: 'https://example.com/mossy-window',
            author: 'Mori Lab',
            label: '在线体验',
          },
        ],
        media: web1x1
          ? [{ url: web1x1, width: 800, height: 800, caption: '1:1 像素苔藓窗景' }]
          : [],
      },
    ],
    treasurePick: {
      itemUid: 'treasure_01',
      eyebrow: '冷门宝藏站',
      title: 'Public Domain Vintage Postmarks Archive（1890–1960 复古邮戳数字馆）',
      paragraphs: [
        '收录超过四千枚高清公版复古邮戳与铅字印刷边饰，全部提供矢量与免版权下载，是独立出版与手账设计爱好者的绝佳灵感库。',
      ],
      tags: ['寻宝'],
      evidenceLevel: 'snippet',
      spotKind: 'treasure',
      sources: [
        {
          platform: 'Archive',
          url: 'https://archive.org/',
          label: '前往档案馆',
        },
      ],
      media: [],
    },
  };
}

export function createSampleZinePlan(assetsDir: string): EditionPlan {
  const sampleMediaDir = join(assetsDir, 'themes', '_shared', 'sample_media');
  const game16x9 = fileToDataUri(join(sampleMediaDir, 'sample_game_16x9.jpg'));
  const anime3x4 = fileToDataUri(join(sampleMediaDir, 'sample_anime_3x4.jpg'));
  const web1x1 = fileToDataUri(join(sampleMediaDir, 'sample_web_1x1.jpg'));

  return {
    editionId: 'sample_zine_012',
    issueNo: 12,
    issueType: 'magazine',
    themeId: 'frog_zine',
    language: 'zh',
    title: '那些让人想放慢节奏的像素世界与独立小玩具',
    subtitle:
      '本期从 Steam、GitHub、Bangumi 与独立博客中跨源拾遗，挑选了 4 件不吵闹、不催促、却足够耐看的作品与长文，陪你度过一个松弛的下午。',
    topicBanner: '桌面上的慢互联网',
    publishedDate: '2026-11-26',
    exploreDurationLabel: '2h 15m',
    weatherLine: '微晴',
    personaName: '治愈系小旅人',
    frogEditorNote:
      '呱！这趟背囊装得很满，既有让人一眼心动的游戏实机图和动画海报，也有适合静心读完的纯文字长评。翻到喜欢的条目，顺手点一下右下角小印章，桌角的我会立刻蹦起来记在小本本上哦！',
    leadArticle: {
      itemUid: 'zine_lead_01',
      eyebrow: '独立游戏',
      title: '《像素邮差物语》：用手工光影找回打开旧信箱的期待感',
      deck: '16:9 实机画面与手工光影拆解',
      paragraphs: [
        '两人独立团队耗时三年打磨的像素风送报冒险游戏，本周同步放出 45 分钟中文试玩版与详尽的幕后美术开发日志。全作刻意禁用纯黑硬轮廓线，转而根据清晨、午后与黄昏的光线变化动态微调色温，让海滨小镇每一条坡道都透着温润的手绘质感。',
        '与追求庞大地图和数值养成的商业大作不同，玩家在试玩中最津津乐道的是骑单车穿过旧书店遮阳棚、帮街坊递送手写明信片、以及在傍晚听着海浪声清点报袋的松弛节奏。社区讨论普遍认为，这种克制而完整的体验闭环正成为今年独立游戏最打动人的方向。',
      ],
      frogTake: '“呱！同行相见分外亲切——光看黄昏下坡望见大海的那五分钟就值回下载时间！”',
      tags: ['独立游戏', '16:9 实机主图'],
      evidenceLevel: 'full_content',
      spotKind: 'game',
      sources: [
        {
          platform: 'Steam 96%',
          url: 'https://store.steampowered.com/',
          label: '前往体验',
        },
        { platform: 'Devlog', url: 'https://store.steampowered.com/news/' },
      ],
      media: game16x9
        ? [
            {
              url: game16x9,
              width: 1600,
              height: 900,
              figTag: 'IMG // 01',
              caption: '黄昏海滨小镇实机画面 · 保留原彩画廊边框',
            },
          ]
        : [],
    },
    briefItems: [],
    featureArticles: [
      {
        itemUid: 'zine_card_01',
        eyebrow: 'CREATIVE WEB',
        title: '用 4KB 代码在浏览器里种一窗会下雨的像素苔藓',
        deck: '1:1 创意方图与微型前端实验',
        paragraphs: [
          '不装任何构建工具、不引入大型框架，仅凭一小段原生 Canvas 与柔和噪点算法，就能在桌面一角长出随雨滴变润的绿色苔藓。',
        ],
        frogTake: '“呱，摸鱼发呆时盯着雨滴顺着窗沿滑下来，特别解压。”',
        tags: ['创意小站'],
        evidenceLevel: 'full_content',
        sources: [
          {
            platform: 'Indie Web',
            url: 'https://example.com/mossy-window',
            author: 'Mori Lab',
            label: '打开小站',
          },
        ],
        media: web1x1
          ? [{ url: web1x1, width: 800, height: 800, caption: '1:1 方图作品预览' }]
          : [],
      },
      {
        itemUid: 'zine_card_02',
        eyebrow: '十月番剧拾遗',
        title: '《雨夜电车与旧书店》3:4 视觉海报与背景美术访谈',
        deck: '竖版海报左右分栏不切头',
        paragraphs: [
          '美术团队用复古水彩叠加微颗粒纸纹还原九十年代雨夜商店街。当抓取到竖版海报时，自动以 3:4 侧栏展示，完整保留人物构图。',
        ],
        frogTake: '“雨夜旧书店暖黄的灯光，很适合配一份刚印好的青蛙杂志呢。”',
        tags: ['新番', '美术'],
        evidenceLevel: 'full_content',
        sources: [
          {
            platform: 'Bangumi',
            url: 'https://bgm.tv/',
            label: '查看条目',
          },
        ],
        media: anime3x4
          ? [{ url: anime3x4, width: 750, height: 1000, caption: '3:4 动画海报' }]
          : [],
      },
      {
        itemUid: 'zine_card_03',
        eyebrow: '慢阅读长文',
        title: '为什么独立电子小志（Personal Zine）正在成为信息过载时代的温柔解药？',
        deck: '无图长文卡片优雅排版示范',
        paragraphs: [
          '比起永无止境的瀑布流信息刷屏，有封面、有页码、有“合上这一期”仪式感的轻量化电子小志，能让人重新找回专注阅读与收藏的愉悦感。',
          '当条目本身不含配图时，卡片自动隐藏媒体槽，通过清晰留白与层次让文字本身成为主角。',
        ],
        tags: ['深度好文'],
        evidenceLevel: 'full_content',
        sources: [
          {
            platform: '独立博客',
            url: 'https://example.com/slow-zine',
            author: '林砚',
            label: '阅读全文',
          },
        ],
        media: [],
      },
      {
        itemUid: 'zine_card_04',
        eyebrow: 'OPEN SOURCE',
        title: 'Local-First Desktop Publishing Patterns in Modern TypeScript',
        deck: '纯英文技术长文标题压力测试',
        paragraphs: [
          '深入探讨如何用 React 静态渲染叠加 Chromium 打印引擎，在本地桌面离线生成高稳定性的 A4 出版级 PDF 文档。',
        ],
        tags: ['开源玩具'],
        evidenceLevel: 'full_content',
        isEnglishTitle: true,
        sources: [
          {
            platform: 'GitHub',
            url: 'https://github.com/',
            label: '查看代码',
          },
        ],
        media: [],
      },
    ],
  };
}

export function createSampleAnimeZinePlan(assetsDir: string): EditionPlan {
  const sampleMediaDir = join(assetsDir, 'themes', '_shared', 'sample_media');
  const game16x9 = fileToDataUri(join(sampleMediaDir, 'sample_game_16x9.jpg'));
  const anime3x4 = fileToDataUri(join(sampleMediaDir, 'sample_anime_3x4.jpg'));
  const web1x1 = fileToDataUri(join(sampleMediaDir, 'sample_web_1x1.jpg'));

  return {
    editionId: 'sample_anime_012',
    issueNo: 12,
    issueType: 'magazine',
    themeId: 'anime_zine',
    language: 'zh',
    title: '作画神回、像素神作与周末必补的高能宝藏！',
    subtitle:
      '这期专门把 3:4 番剧海报、16:9 实机图、1:1 方图与无图吐槽全部排进漫画分镜里，每一张外部网图都能稳稳融进潮漫节奏！',
    topicBanner: '秋季新番作画大赏 × 独立游戏特辑',
    publishedDate: '2026-11-26',
    exploreDurationLabel: '1h 30m',
    weatherLine: '高能 · 宜补番',
    personaName: '治愈系小旅人',
    frogEditorNote:
      '呱！这期直接火力全开——我把刚抓回来的番剧竖海报、游戏实机横图和毒舌避雷吐槽全都按漫画分镜排进这一本特刊里了！翻到喜欢的记得戳角落印章哦！',
    leadArticle: {
      itemUid: 'anime_lead_01',
      eyebrow: '3:4 番剧海报分镜示范',
      title: '《雨夜电车与旧书店》第 9 话口碑炸裂：6 分钟零台词，仅凭雨滴光影封神！',
      deck: '《雨夜电车》3:4 剧场海报与第 9 话作画拆解',
      paragraphs: [
        '本周在 Bangumi 与海外作画社区刷屏的十月黑马。原画团队刻意放弃廉价数码光污染，用厚重的纸面噪点与手绘赛璐璐色块搭出雨夜电车的湿润空气感——短短六分钟无对白长镜头，把两位主角的心事讲得荡气回肠。',
      ],
      frogTake: '“呱！！这集我倒回去看了三遍！竖版视觉海报完整留白不裁头，周末务必戴耳机补完！”',
      tags: ['十月新番', '作画神回', 'Bangumi 8.6'],
      evidenceLevel: 'full_content',
      sources: [
        {
          platform: 'Bangumi',
          url: 'https://bgm.tv/',
          publishedAt: '2026-11-25',
          label: '直达条目与讨论',
        },
        {
          platform: 'Sakugabooru',
          url: 'https://www.sakugabooru.com/',
        },
      ],
      media: anime3x4
        ? [
            {
              url: anime3x4,
              width: 750,
              height: 1000,
              figTag: 'POSTER · 3:4',
              caption: '《雨夜电车与旧书店》3:4 官方视觉海报',
            },
          ]
        : [],
    },
    briefItems: [],
    featureArticles: [
      {
        itemUid: 'anime_game_01',
        eyebrow: '16:9 实机截图 · INDIE GAME',
        title: '《像素邮差物语》中文试玩版：Steam 96% 好评治愈神作！',
        deck: '独立像素游戏 16:9 实机画面直击',
        paragraphs: [
          '两人独立团队打磨三年，全篇零纯黑硬边，在海滨小镇骑单车送报、听邻里八卦，试玩 45 分钟手感清脆还不肝！',
        ],
        tags: ['独立游戏'],
        evidenceLevel: 'full_content',
        sources: [
          {
            platform: 'Steam 96%',
            url: 'https://store.steampowered.com/',
            author: '免费 Demo',
            label: '下载试玩',
          },
        ],
        media: game16x9
          ? [
              {
                url: game16x9,
                width: 1600,
                height: 900,
                figTag: 'SCENE // 16:9',
                caption: '《像素邮差物语》海滨街道实机截图',
              },
            ]
          : [],
      },
      {
        itemUid: 'anime_tsukkomi_01',
        eyebrow: '毒舌蛙快评 · 无图吐槽分镜',
        title: '号称“彻底颠覆二次元渲染”的新开源引擎？别急着 Star，先看实测！',
        deck: '毒舌蛙吐槽：本周避雷清单',
        paragraphs: [
          '昨天在社交平台上被营销号吹上天的某三渲二 Shader 仓库，青蛙翻完 GitHub Issues 后发现：宣传片里最炸裂的描边效果其实依赖未开源插件，默认配置帧率直接腰斩。',
        ],
        frogTake: '“标题写得比大结局还燃，点进去文档才三行……先观望两个版本再说吧呱！”',
        tags: ['社区热议', '防标题党'],
        evidenceLevel: 'full_content',
        sources: [
          {
            platform: 'GitHub',
            url: 'https://github.com/',
            label: '实测原帖',
          },
          {
            platform: 'Reddit',
            url: 'https://www.reddit.com/',
          },
        ],
        media: [],
      },
      {
        itemUid: 'anime_web_01',
        eyebrow: '1:1 方图宝藏 · CREATIVE WEB',
        title: 'Mossy Window：浏览器里会下雨的像素苔藓窗',
        paragraphs: ['极简离线 Canvas 小玩具，随本地实时天气滴落像素细雨，挂在副屏写代码超解压。'],
        tags: ['Web Gem'],
        evidenceLevel: 'full_content',
        sources: [
          {
            platform: 'Web Gem',
            url: 'https://example.com/mossy-window',
            label: '在线打开',
          },
        ],
        media: web1x1
          ? [
              {
                url: web1x1,
                width: 800,
                height: 800,
                figTag: '1:1',
                caption: '像素苔藓雨窗方图',
              },
            ]
          : [],
      },
    ],
  };
}
