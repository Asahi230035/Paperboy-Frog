import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EditionPlanSchema,
  resolveMediaSlot,
  validateEditionPlanBindings,
  type EditionPlan,
} from '../src/shared/edition';
import { packFlowUnitsBestFit, paginateArticlesByWeight } from '../src/worker/publisher/pagination';
import { renderEditionHtml } from '../src/worker/publisher/renderEditionHtml';

const ASSETS_DIR = join(process.cwd(), 'assets');

function buildUnifiedTestPlan(
  themeId: 'classic_newspaper' | 'frog_zine' | 'anime_zine',
): EditionPlan {
  return EditionPlanSchema.parse({
    editionId: `ed_flow_${themeId}`,
    issueNo: 18,
    issueType: themeId === 'classic_newspaper' ? 'newspaper' : 'magazine',
    themeId,
    language: 'zh',
    title: '轻量化青蛙 Agent 特辑',
    subtitle: '以真实 DOM 测量装箱与分级深写重塑纸质阅读节奏',
    topicBanner: '轻量化 Agent 与独立出版',
    publishedDate: '2026-11-27',
    exploreDurationLabel: '5m',
    weatherLine: '微晴 · 宜读慢报',
    personaName: '治愈系小旅人',
    frogEditorNote:
      '呱，这期我们用统一的原子流模板配合离屏真实高度测量来排版，让每一页都自然饱满不留大片空白。',
    leadArticle: {
      itemUid: 'art_lead_syn',
      sourceUids: ['raw_u1', 'raw_u2'],
      eyebrow: '整合头题',
      title: '当桌面小青蛙学会自主规划采风与真高装箱',
      deck: '从双轨硬编码迈向统一原子流与离屏 DOM 精确测量',
      paragraphs: [
        '第一段详述阶段一 ReAct 采风官如何自主多轮检索与深读原文，优先确保饱满正文素材进入深写池，彻底告别短摘要硬充头题的空洞感。',
        '第二段展示经过清晰度分级与自然比例适配的高清配图如何与原子流容器协同，在 A4 纸面上保持印刷级留白与呼吸感。',
      ],
      highlights: ['支持多源合并撰写专题', '清晰度分级与自然纵横比防裁切'],
      frogTake: '呱，版面像荷叶一样舒展开了！',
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
        paragraphs: ['通过离屏 DOM 真实测量装箱与图片内联，离线打开同样清晰稳定。'],
        frogTake: '呱，断网也能安心翻报。',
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
          '同时将正文撰写收口为统一标准批处理与单篇定向修补闭环，避免了长对话上下文膨胀与截断风险。',
        ],
        frogTake: '呱，小身材也有大智慧。',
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
  });
}

describe('Unified Atomic-Flow Layout, Best-Fit Gap-Filling & Adaptive Media', () => {
  it('validates multi-source synthesized articles against allowed pool', () => {
    const plan = buildUnifiedTestPlan('frog_zine');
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

  it('packs atomic flow units with Best-Fit gap-filling to eliminate 30% bottom whitespace', () => {
    const units = [
      { id: 'lead', height: 560, gapFiller: false },
      { id: 'feature_pair_1', height: 480, gapFiller: false }, // too tall for page 1 (560+12+480=1052 > 940)
      { id: 'wire_pair_1', height: 220, gapFiller: true }, // fits cleanly into page 1's remaining 368px gap!
      { id: 'treasure_1', height: 180, gapFiller: true }, // fits cleanly into page 2!
    ];

    const pages = packFlowUnitsBestFit(units, 940, 12);
    expect(pages).toHaveLength(2);
    expect(pages[0]!.map((u) => u.id)).toEqual(['lead', 'wire_pair_1']);
    expect(pages[1]!.map((u) => u.id)).toEqual(['feature_pair_1', 'treasure_1']);
  });

  it('renders unified atomic-flow markup across all 3 flagship themes with zero scripts and colophon bank', () => {
    for (const themeId of ['classic_newspaper', 'frog_zine', 'anime_zine'] as const) {
      const plan = buildUnifiedTestPlan(themeId);
      const html = renderEditionHtml(plan, ASSETS_DIR);

      expect(html).not.toMatch(/<script[\s>]/i);
      expect(html).toContain('data-sheet-role="flow"');
      expect(html).toContain('class="flow-sheet-body"');
      expect(html).toContain('data-flow-unit=');
      expect(html).toContain('data-page-counter=');
      expect(html).toContain('data-tail-colophon="true"');
      expect(html).toContain('paperboyfrog://feedback');
    }
  });

  it('packs 6 medium/short articles tightly via 2-column pagination without 1-card orphan pages', () => {
    const base = buildUnifiedTestPlan('anime_zine').briefItems[0]!;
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

  it('uses stacked 2-column hero layout for landscape photo + long lead copy and adapts frog_zine portrait cover', () => {
    const plan = buildUnifiedTestPlan('anime_zine');
    plan.leadArticle.media = [
      {
        url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
        width: 1280,
        height: 720,
        caption: '16:9 现场横图',
        tier: 'editorial',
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
    expect(zineHtml).toContain('class="cover-photo-plate"');
  });

  it('adapts frog_zine cover cleanly for portrait posters and skips blurry thumbnail-tier images on cover', () => {
    const plan = buildUnifiedTestPlan('frog_zine');
    plan.leadArticle.media = [
      {
        url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
        width: 600,
        height: 900,
        caption: '3:4 角色竖版立绘',
        tier: 'editorial',
      },
    ];
    plan.leadArticle.paragraphs = [
      '围绕《鸣潮》角色卡提希娅的机制拆解与剧情梳理：角色定位兼具高机动与爆发循环，技能衔接与队伍轴线节奏是实战收益的关键。',
      '武器与声骸选择方面，优先关注与角色核心倍率直接挂钩的主副词条，避免盲目堆叠低收益属性，并结合自身抽卡预算权衡复刻池优先级。',
      '社区二创与同人讨论热度持续走高，从剧情演出细节到角色设定考据均产出了大量优质图文整理，适合新老玩家一并顺藤查阅。',
    ];

    const zineHtml = renderEditionHtml(plan, ASSETS_DIR);
    expect(zineHtml).toContain('cover-photo-plate is-portrait');
    expect(zineHtml).toContain('hero-stacked');
    expect(zineHtml).toContain('portrait-media');
    expect(zineHtml).toContain('zine-two-col-body');

    // Thumbnail-tier image (<480px) must NOT be blown up onto the cover and must route to compact square slot
    const thumbPlan = buildUnifiedTestPlan('frog_zine');
    thumbPlan.leadArticle.media = [
      {
        url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
        width: 360,
        height: 220,
        caption: 'Small thumbnail',
        tier: 'thumbnail',
      },
    ];
    expect(resolveMediaSlot(thumbPlan.leadArticle.media)).toBe('square');
    const thumbHtml = renderEditionHtml(thumbPlan, ASSETS_DIR);
    expect(thumbHtml).toContain('class="cover-typo-plate"');
    expect(thumbHtml).not.toContain('class="cover-photo-plate"');
  });
});
