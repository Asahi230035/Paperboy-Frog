import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EditionPlanSchema,
  validateEditionPlanBindings,
  type EditionPlan,
} from '../src/shared/edition';
import {
  paginateArticlesByWeight,
  paginateEditorialBlocks,
} from '../src/worker/publisher/pagination';
import { renderEditionHtml } from '../src/worker/publisher/renderEditionHtml';

const ASSETS_DIR = join(process.cwd(), 'assets');

function buildModularTestPlan(
  themeId: 'classic_newspaper' | 'frog_zine' | 'anime_zine',
): EditionPlan {
  return EditionPlanSchema.parse({
    editionId: `ed_mod_${themeId}`,
    issueNo: 18,
    issueType: themeId === 'classic_newspaper' ? 'newspaper' : 'magazine',
    themeId,
    language: 'zh',
    title: '轻量化青蛙 Agent 特辑',
    subtitle: '打破死板编排，以模块化版面块自由重组纸质阅读节奏',
    topicBanner: '轻量化 Agent 与独立出版',
    publishedDate: '2026-11-27',
    exploreDurationLabel: '5m',
    weatherLine: '微晴 · 宜读慢报',
    personaName: '治愈系小旅人',
    frogEditorNote:
      '呱，这期我们试着用全新的模块化积木来排整份刊物：有双源整合头题、有横评对比栏，还有案头金句墙与桌角随笔。',
    leadArticle: {
      itemUid: 'art_lead_syn',
      sourceUids: ['raw_u1', 'raw_u2'],
      eyebrow: '整合头题',
      title: '当桌面小青蛙学会自主规划版面',
      deck: '从硬编码流水线迈向轻量化工具自治与多源深度整合',
      paragraphs: [
        '第一段详述轻量化 ReAct 循环如何让小青蛙根据实时检索结果决定是否追加搜索与深读原文，彻底摆脱单一线性管道的僵化限制。',
        '第二段展示经过像素尺寸探测与比例裁剪后的高清配图如何与模块化组件协同，在 A4 纸面上保持印刷级留白与呼吸感。',
      ],
      highlights: ['支持多源合并撰写专题', '真实像素尺寸探测与防断图内联'],
      frogTake: '呱，版面像荷叶一样舒展开了！',
      layoutVariant: 'hero',
      tags: ['Agent', '排版'],
      evidenceLevel: 'full_content',
      sources: [
        { platform: 'GitHub', url: 'https://example.com/u1', label: '阅读原文' },
        { platform: 'HN', url: 'https://example.com/u2', label: '阅读原文' },
      ],
      media: [],
      spotKind: 'tech',
    },
    briefItems: [
      {
        itemUid: 'raw_u3',
        sourceUids: ['raw_u3'],
        eyebrow: '简讯',
        title: '本地离线 PDF 渲染质量再升级',
        paragraphs: ['通过离屏 DOM 密度自适应与图片内联，离线打开同样清晰稳定。'],
        frogTake: '呱，断网也能安心翻报。',
        layoutVariant: 'compact',
        tags: ['PDF'],
        evidenceLevel: 'snippet',
        sources: [{ platform: 'Web', url: 'https://example.com/u3', label: '阅读原文' }],
        media: [],
      },
    ],
    featureArticles: [
      {
        itemUid: 'raw_u4',
        sourceUids: ['raw_u4'],
        eyebrow: '深度对比',
        title: '原生工具循环 vs 重型编排框架实测',
        paragraphs: [
          '在本地桌面宠物场景中，轻量原生循环不仅启动速度更快，而且能够精准对接步数与 Token 熔断机制。',
        ],
        highlights: ['零外部框架膨胀', '全模型 JSON 降级兼容'],
        frogTake: '呱，小身材也有大智慧。',
        layoutVariant: 'feature',
        tags: ['Architecture'],
        evidenceLevel: 'full_content',
        sources: [{ platform: 'Blog', url: 'https://example.com/u4', label: '阅读原文' }],
        media: [],
      },
    ],
    treasurePick: {
      itemUid: 'raw_u5',
      sourceUids: ['raw_u5'],
      eyebrow: '冷门宝藏',
      title: '复古铅印排版手册在线归档',
      paragraphs: ['收录上世纪独立画报的网格比例与留白美学，非常适合排版参考。'],
      frogTake: '呱，翻了一页就舍不得合上。',
      tags: ['Design'],
      evidenceLevel: 'snippet',
      sources: [{ platform: 'Archive', url: 'https://example.com/u5', label: '阅读原文' }],
      media: [],
      spotKind: 'treasure',
    },
    blocks: [
      {
        id: 'blk_compare_1',
        kind: 'comparison_panel',
        kicker: '横评对照',
        heading: '架构选型观察室',
        transitionNote: '呱，先来看看轻量化路线和传统重框架的直观差异。',
        articleUids: ['raw_u4'],
      },
      {
        id: 'blk_quote_1',
        kind: 'quote_callout',
        heading: '案头金句',
        quoteText: '让内容决定版面，而不是让版面裁切内容。',
        quoteAttribution: 'Paperboy Frog 编集部',
        frogComment: '呱，这句话值得贴在打字机旁边。',
        spotKind: 'creative',
        articleUids: [],
      },
      {
        id: 'blk_wire_1',
        kind: 'brief_wire',
        heading: '电讯速览',
        articleUids: ['raw_u3'],
      },
      {
        id: 'blk_frog_1',
        kind: 'frog_column',
        heading: '桌角青蛙手记',
        frogComment: '呱，明天还想逛什么方向？点开气泡跟我闲聊两句就能记下来。',
        spotKind: 'book',
        articleUids: [],
      },
      {
        id: 'blk_treasure_1',
        kind: 'treasure_corner',
        heading: '青蛙拾遗角',
        articleUids: ['raw_u5'],
        spotKind: 'treasure',
      },
    ],
  });
}

describe('Modular Editorial Blocks & Multi-Theme Adaptation', () => {
  it('validates multi-source synthesized articles against allowed pool', () => {
    const plan = buildModularTestPlan('frog_zine');
    const pool = [
      {
        uid: 'raw_u1',
        canonicalUrl: 'https://example.com/u1',
        evidenceLevel: 'full_content' as const,
      },
      {
        uid: 'raw_u2',
        canonicalUrl: 'https://example.com/u2',
        evidenceLevel: 'full_content' as const,
      },
      { uid: 'raw_u3', canonicalUrl: 'https://example.com/u3', evidenceLevel: 'snippet' as const },
      {
        uid: 'raw_u4',
        canonicalUrl: 'https://example.com/u4',
        evidenceLevel: 'full_content' as const,
      },
      { uid: 'raw_u5', canonicalUrl: 'https://example.com/u5', evidenceLevel: 'snippet' as const },
    ];
    const check = validateEditionPlanBindings(plan, pool);
    expect(check.valid).toBe(true);
    expect(check.errors).toEqual([]);
  });

  it('paginates modular blocks across balanced A4 pages without dropping blocks', () => {
    const plan = buildModularTestPlan('classic_newspaper');
    const articleMap = new Map([
      [plan.leadArticle.itemUid, plan.leadArticle],
      ...plan.briefItems.map((a) => [a.itemUid, a] as const),
      ...plan.featureArticles.map((a) => [a.itemUid, a] as const),
      ...(plan.treasurePick ? [[plan.treasurePick.itemUid, plan.treasurePick] as const] : []),
    ]);

    const pages = paginateEditorialBlocks(plan.blocks!, articleMap, 650);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    const totalBlocks = pages.reduce((acc, p) => acc + p.length, 0);
    expect(totalBlocks).toBe(plan.blocks!.length);
  });

  it('renders modular blocks cleanly across all 3 flagship themes with zero scripts', () => {
    for (const themeId of ['classic_newspaper', 'frog_zine', 'anime_zine'] as const) {
      const plan = buildModularTestPlan(themeId);
      const html = renderEditionHtml(plan, ASSETS_DIR);

      expect(html).not.toMatch(/<script[\s>]/i);
      expect(html).toContain('mod-page-stack');
      expect(html).toContain('mod-compare-wrap');
      expect(html).toContain('mod-quote-box');
      expect(html).toContain('mod-frog-column');
      expect(html).toContain('mod-treasure-card');
      expect(html).toContain('让内容决定版面');
      expect(html).toContain('paperboyfrog://feedback');
    }
  });

  it('packs 6 medium/short articles tightly via 2-column pagination without 1-card orphan pages', () => {
    const base = buildModularTestPlan('anime_zine').briefItems[0]!;
    const sixArticles = Array.from({ length: 6 }, (_, i) => ({
      ...base,
      itemUid: `short_${i + 1}`,
      title: `短讯条目 ${i + 1}：Rust 与 WebAssembly 生态观察`,
      paragraphs: [
        '这是一段大约一百字的紧凑简讯内容，用来验证双栏分页器不会因为把两栏当成一栏叠加而把每条短内容强行拆到单独一页。',
      ],
    }));

    const pages = paginateArticlesByWeight(sixArticles, 940, 6);
    expect(pages.length).toBeLessThanOrEqual(2);
    expect(pages.every((p) => p.length >= 2)).toBe(true);
  });

  it('uses stacked 2-column hero layout for landscape photo + long lead copy to avoid right-column whitespace', () => {
    const plan = buildModularTestPlan('anime_zine');
    plan.leadArticle.media = [
      {
        url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
        width: 1280,
        height: 720,
        caption: '16:9 现场横图',
      },
    ];
    plan.leadArticle.paragraphs = [
      '复旦大学与阿里巴巴联合启动开源生态培养计划，将全栈开源工具链与真实工业课题引入课堂教学，让学生在真实场景中锤炼工程能力。',
      '双方合作采取课题制，首批十八个项目涵盖算力与系统工程、智能体与模型演进、多模态与具身智能三大方向，鼓励跨学科组队实践。',
      '项目成果将反哺开源社区，帮助更多学习者形成从理论研究到开源协作的完整闭环，真正把课堂知识沉淀为公共技术财富。',
    ];

    const animeHtml = renderEditionHtml(plan, ASSETS_DIR);
    expect(animeHtml).toContain('hero-stacked');
    expect(animeHtml).toContain('hero-two-col-body');

    const zineHtml = renderEditionHtml({ ...plan, themeId: 'frog_zine' }, ASSETS_DIR);
    expect(zineHtml).toContain('hero-stacked');
    expect(zineHtml).toContain('zine-two-col-body');
  });

  it('uses stacked 2-column hero layout for portrait photo + long lead copy without empty split wrapper', () => {
    const plan = buildModularTestPlan('frog_zine');
    plan.leadArticle.media = [
      {
        url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
        width: 600,
        height: 900,
        caption: '3:4 角色竖版立绘',
      },
    ];
    plan.leadArticle.paragraphs = [
      '围绕《鸣潮》角色卡提希娅的机制拆解与剧情梳理：角色定位兼具高机动与爆发循环，技能衔接与队伍轴线节奏是实战收益的关键。',
      '武器与声骸选择方面，优先关注与角色核心倍率直接挂钩的主副词条，避免盲目堆叠低收益属性，并结合自身抽卡预算权衡复刻池优先级。',
      '社区二创与同人讨论热度持续走高，从剧情演出细节到角色设定考据均产出了大量优质图文整理，适合新老玩家一并顺藤查阅。',
    ];

    const zineHtml = renderEditionHtml(plan, ASSETS_DIR);
    expect(zineHtml).toContain('hero-stacked');
    expect(zineHtml).toContain('portrait-media');
    expect(zineHtml).toContain('zine-two-col-body');
    // Standalone hero media must NOT wrap a portrait image inside an empty 96px side-split grid
    expect(zineHtml).not.toContain(
      '<div class="zine-split-portrait"><figure class="media-figure media-portrait zine-media"><div class="media-frame"><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=" alt="3:4 角色竖版立绘"/></div></figure><div></div></div>',
    );

    const animeHtml = renderEditionHtml({ ...plan, themeId: 'anime_zine' }, ASSETS_DIR);
    expect(animeHtml).toContain('hero-stacked');
    expect(animeHtml).toContain('portrait-media');
    expect(animeHtml).toContain('hero-two-col-body');
  });
});
