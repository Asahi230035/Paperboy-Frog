import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PdfQaReportSchema,
  resolveMediaSlot,
  validateEditionPlanBindings,
  type AllowedSourceReference,
} from '@shared/edition';
import { parsePaperboyProtocolUrl } from '@shared/protocol';
import { resolveCuratedFormat, type ScoredContentItem } from '../src/worker/explorer/curator';
import {
  createSampleAnimeZinePlan,
  createSampleNewspaperPlan,
  createSampleZinePlan,
  listEditorialThemes,
  renderEditionHtml,
} from '../src/worker/publisher';

const assetsDir = resolve(process.cwd(), 'assets');

describe('4-Layer Editorial Publisher & EditionPlan Contract', () => {
  it('routes media aspect ratios into the 5 editorial containers', () => {
    expect(resolveMediaSlot([])).toBe('none');
    expect(resolveMediaSlot([{ url: 'https://a.test/1.jpg', width: 1600, height: 900 }])).toBe(
      'landscape',
    );
    expect(resolveMediaSlot([{ url: 'https://a.test/2.jpg', width: 750, height: 1000 }])).toBe(
      'portrait',
    );
    expect(resolveMediaSlot([{ url: 'https://a.test/3.jpg', width: 800, height: 800 }])).toBe(
      'square',
    );
    expect(
      resolveMediaSlot([
        { url: 'https://a.test/1.jpg', width: 1600, height: 900 },
        { url: 'https://a.test/2.jpg', width: 1600, height: 900 },
      ]),
    ).toBe('gallery_2');
  });

  it('enforces programmatic itemUid, canonical URL, and metadata_only anti-hallucination bindings', () => {
    const plan = createSampleNewspaperPlan(assetsDir);
    const allArticles = [
      plan.leadArticle,
      ...plan.briefItems,
      ...plan.featureArticles,
      ...(plan.treasurePick ? [plan.treasurePick] : []),
    ];
    const pool: AllowedSourceReference[] = allArticles.map((a) => ({
      uid: a.itemUid,
      canonicalUrl: a.sources[0]!.url,
      evidenceLevel: a.evidenceLevel,
    }));

    expect(validateEditionPlanBindings(plan, pool)).toEqual({ valid: true, errors: [] });

    // Unknown itemUid should be rejected
    const badPool = pool.filter((p) => p.uid !== plan.leadArticle.itemUid);
    const missingRes = validateEditionPlanBindings(plan, badPool);
    expect(missingRes.valid).toBe(false);
    expect(missingRes.errors[0]).toContain(plan.leadArticle.itemUid);

    // metadata_only item with multi-paragraph fabricated depth must be rejected
    const metaPool = pool.map((p) =>
      p.uid === plan.leadArticle.itemUid ? { ...p, evidenceLevel: 'metadata_only' as const } : p,
    );
    const metaRes = validateEditionPlanBindings(plan, metaPool);
    expect(metaRes.valid).toBe(false);
    expect(metaRes.errors[0]).toMatch(/metadata_only/);
  });

  it('renders all registered themes (newspaper, frog_zine, anime_zine) with escaped HTML, zero <script>, and valid feedback links', () => {
    expect(listEditorialThemes().map((t) => t.id)).toEqual(
      expect.arrayContaining(['classic_newspaper', 'frog_zine', 'anime_zine']),
    );

    const newspaperPlan = createSampleNewspaperPlan(assetsDir);
    // Inject XSS attempt into title to verify React static auto-escaping
    newspaperPlan.briefItems[0]!.title = 'SQLite <script>alert("xss")</script> 3.50';

    const newsHtml = renderEditionHtml(newspaperPlan, assetsDir);
    expect(newsHtml).not.toMatch(/<script[\s>]/i);
    expect(newsHtml).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(newsHtml).toContain('THE <span class="accent">FROG</span> POST');
    expect(newsHtml).toContain('NO.012');

    const zinePlan = createSampleZinePlan(assetsDir);
    const zineHtml = renderEditionHtml(zinePlan, assetsDir);
    expect(zineHtml).not.toMatch(/<script[\s>]/i);
    expect(zineHtml).toContain('FROG<span>.</span>ZINE');
    expect(zineHtml).toContain('ISSUE 012');

    const animePlan = createSampleAnimeZinePlan(assetsDir);
    animePlan.leadArticle.title = '《雨夜电车》<img src=x onerror=alert(1)>';
    const animeHtml = renderEditionHtml(animePlan, assetsDir);
    expect(animeHtml).not.toMatch(/<script[\s>]/i);
    expect(animeHtml).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(animeHtml).toContain('FROG<span class="bang">!</span>');
    expect(animeHtml).toContain('sticker-overlap-br');
    expect(animeHtml).toContain('sticker-overlap-tr');
    expect(animeHtml).toContain('cover-art-bg');

    // Every embedded paperboyfrog:// link across all 3 themes must pass strict protocol whitelist
    for (const html of [newsHtml, zineHtml, animeHtml]) {
      const feedbackMatches = html.match(/paperboyfrog:\/\/[^"']+/g) ?? [];
      expect(feedbackMatches.length).toBeGreaterThanOrEqual(8);
      for (const rawHref of feedbackMatches) {
        const decoded = rawHref.replace(/&amp;/g, '&');
        expect(parsePaperboyProtocolUrl(decoded).ok).toBe(true);
      }
    }
  });

  it('supports English bilingual rendering and pure text-only degradation without placeholder boxes', () => {
    const enZine = createSampleZinePlan(assetsDir);
    enZine.language = 'en';
    enZine.leadArticle.media = []; // Content has no real image -> must use clean pure-text layout

    const html = renderEditionHtml(enZine, assetsDir);
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('ANNOTATED CONTENTS');
    expect(html).toContain('cover-highlights-grid');
    expect(html).toContain('grid-template-columns:1fr');
    expect(html).not.toContain('class="hero-art-box"');
  });

  it('dynamically extends all 3 themes across multiple A4 pages for 10+ item editions and alternates anime covers', () => {
    const makeExtraArticle = (i: number) => ({
      itemUid: `extra_${i}`,
      eyebrow: `EXT ${i}`,
      title: `Extended Curated Pick #${i}`,
      paragraphs: [
        `Detailed multi-sentence editorial coverage for extended item #${i} exploring the architecture, trade-offs, and community discussion behind this release in depth.`,
        `Second paragraph adding concrete benchmarks, adoption context, and practical takeaways for readers following this domain closely.`,
      ],
      frogTake: `“呱！第 ${i} 条拓展卡片细节也很扎实！”`,
      tags: ['Extra'],
      evidenceLevel: 'full_content' as const,
      sources: [{ platform: 'GitHub', url: `https://github.com/example/ext-${i}` }],
      media: [],
    });

    // 1. Newspaper with 10 rich features -> extends across multiple inside pages without crowding
    const newsPlan = createSampleNewspaperPlan(assetsDir);
    newsPlan.featureArticles = Array.from({ length: 10 }, (_, idx) => makeExtraArticle(idx + 1));
    const newsHtml = renderEditionHtml(newsPlan, assetsDir);
    expect(newsHtml).toContain('PAGE 02');
    expect(newsHtml).toContain('PAGE 03');
    expect(newsHtml).toContain('Extended Curated Pick #10');

    // 2. Frog Zine with 11 rich features -> Cover + Page 2 + Page 3 + Page 4
    const zinePlan = createSampleZinePlan(assetsDir);
    zinePlan.featureArticles = Array.from({ length: 11 }, (_, idx) => makeExtraArticle(idx + 1));
    const zineHtml = renderEditionHtml(zinePlan, assetsDir);
    expect(zineHtml).toContain('PAGE 03');
    expect(zineHtml).toContain('PAGE 04');
    expect(zineHtml).toContain('Extended Curated Pick #11');

    // 3. Anime Zine with 9 features + odd issueNo -> Page 3 & Page 4 extra manga spreads + costar cover
    const animePlanEven = createSampleAnimeZinePlan(assetsDir);
    animePlanEven.issueNo = 12;
    const animePlanOdd = createSampleAnimeZinePlan(assetsDir);
    animePlanOdd.issueNo = 13;
    animePlanOdd.featureArticles = Array.from({ length: 9 }, (_, idx) => makeExtraArticle(idx + 1));
    const animeEvenHtml = renderEditionHtml(animePlanEven, assetsDir);
    const animeOddHtml = renderEditionHtml(animePlanOdd, assetsDir);
    expect(animeOddHtml).toContain('extra-manga-grid');
    expect(animeOddHtml).toContain('PAGE 03');
    expect(animeOddHtml).toContain('PAGE 04');
    expect(animeOddHtml).toContain('Extended Curated Pick #9');
    // Even vs odd issue should render distinct cover visual data URIs
    const coverEven = animeEvenHtml.match(/class="cover-art-bg" src="([^"]+)"/)?.[1];
    const coverOdd = animeOddHtml.match(/class="cover-art-bg" src="([^"]+)"/)?.[1];
    expect(coverEven).toBeTruthy();
    expect(coverOdd).toBeTruthy();
    expect(coverOdd).not.toBe(coverEven);
  });

  it('preserves overflow newspaper briefs, renders TOC page numbers, links all multi-sources, and routes auto themes cleanly', () => {
    // 1. Newspaper with 5 briefs (briefs 4 & 5 must flow onto Page 2, never silently dropped!)
    const newsPlan = createSampleNewspaperPlan(assetsDir);
    newsPlan.featureArticles = [];
    newsPlan.treasurePick = undefined;
    newsPlan.leadArticle.media = [
      {
        url: 'https://example.com/poster.jpg',
        width: 600,
        height: 800,
        caption: 'Vertical Poster',
      },
    ];
    newsPlan.leadArticle.sources = [
      { platform: 'GitHub', url: 'https://github.com/example/primary' },
      { platform: 'HN', url: 'https://news.ycombinator.com/item?id=101' },
    ];
    newsPlan.briefItems = Array.from({ length: 5 }, (_, idx) => ({
      itemUid: `brief_${idx + 1}`,
      eyebrow: `BRIEF ${idx + 1}`,
      title: `Brief Story Number ${idx + 1}`,
      paragraphs: [`Concise verified report for brief #${idx + 1}.`],
      tags: ['News'],
      evidenceLevel: 'full_content' as const,
      sources: [{ platform: 'HN', url: `https://news.ycombinator.com/item?id=${idx + 1}` }],
      media: [],
    }));

    const newsHtml = renderEditionHtml(newsPlan, assetsDir);
    expect(newsHtml).toContain('PAGE 01 / 02');
    expect(newsHtml).toContain('PAGE 02 / 02');
    expect(newsHtml).toContain('Brief Story Number 4');
    expect(newsHtml).toContain('Brief Story Number 5');
    expect(newsHtml).toContain('class="single-col-body"');
    expect(newsHtml).toContain(
      'href="https://news.ycombinator.com/item?id=101" class="src-badge-link"',
    );

    // 2. Frog Zine renders TOC real page numbers (P.02, P.03) and clickable secondary source links
    const zinePlan = createSampleZinePlan(assetsDir);
    zinePlan.leadArticle.sources = [
      { platform: 'Steam', url: 'https://store.steampowered.com/app/1' },
      { platform: 'Reddit', url: 'https://reddit.com/r/indiegaming/comments/abc' },
    ];
    zinePlan.featureArticles = Array.from({ length: 4 }, (_, idx) => ({
      itemUid: `zf_${idx + 1}`,
      eyebrow: `PICK ${idx + 1}`,
      title: `Zine Story ${idx + 1}`,
      paragraphs: [`Editorial story paragraph ${idx + 1}.`],
      tags: ['Indie'],
      evidenceLevel: 'full_content' as const,
      sources: [{ platform: 'RSS', url: `https://example.com/zine/${idx + 1}` }],
      media: [],
    }));
    const zineHtml = renderEditionHtml(zinePlan, assetsDir);
    expect(zineHtml).toContain('<span class="toc-page-pill">P.02</span>');
    expect(zineHtml).toContain('<span class="toc-page-pill">P.03</span>');
    expect(zineHtml).toContain('PAGE 02 / 03');
    expect(zineHtml).toContain(
      'href="https://reddit.com/r/indiegaming/comments/abc" class="z-src-link"',
    );

    // 3. Auto-mode format routing across fast news, visual/design zine, and anime zine
    const mkCandidate = (overrides: Partial<ScoredContentItem>): ScoredContentItem => ({
      uid: 'u1',
      sourcePlatform: 'HN',
      title: 'Fast Release',
      canonicalUrl: 'https://example.com/1',
      fetchedAt: '2026-11-26T00:00:00.000Z',
      evidenceLevel: 'full_content',
      rawText: 'Verified text.',
      mediaUrls: [],
      tags: [],
      isEvergreen: false,
      clusterKey: 'c1',
      secondarySources: [],
      qualityScore: 80,
      ...overrides,
    });

    expect(
      resolveCuratedFormat(
        {
          topicSummary: '科技快讯',
          topics: ['科技快讯'],
          durationMinutes: 5,
          issueType: 'auto',
          minItems: 3,
          maxItems: 7,
        },
        [mkCandidate({ sourcePlatform: 'HN', isEvergreen: false })],
      ).themeId,
    ).toBe('classic_newspaper');

    expect(
      resolveCuratedFormat(
        {
          topicSummary: '设计与创意',
          topics: ['设计与创意'],
          durationMinutes: 5,
          issueType: 'auto',
          minItems: 3,
          maxItems: 7,
        },
        [
          mkCandidate({
            sourcePlatform: 'RSS',
            isEvergreen: true,
            mediaUrls: ['https://example.com/a.jpg'],
          }),
        ],
      ).themeId,
    ).toBe('frog_zine');

    expect(
      resolveCuratedFormat(
        {
          topicSummary: '动漫与新番',
          topics: ['动漫与新番'],
          durationMinutes: 5,
          issueType: 'auto',
          minItems: 3,
          maxItems: 7,
        },
        [mkCandidate({ sourcePlatform: 'Bangumi', tags: ['动漫'] })],
      ).themeId,
    ).toBe('anime_zine');

    // 4. QA report schema supports verticalOverflow + autoCompactedSheets
    const qa = PdfQaReportSchema.parse({
      passed: true,
      horizontalOverflow: false,
      verticalOverflow: false,
      autoCompactedSheets: 1,
      brokenImagesCount: 0,
      brokenImagesHidden: 0,
      invalidLinks: [],
      pageCount: 2,
      byteSize: 42000,
      warnings: [],
    });
    expect(qa.autoCompactedSheets).toBe(1);
    expect(qa.verticalOverflow).toBe(false);
  });

  it('routes short/no-image items into compact index strips across all 3 themes without stretched boxes', () => {
    const shortBrief = (uid: string, title: string) => ({
      itemUid: uid,
      eyebrow: 'Steam',
      title,
      paragraphs: ['Short verified store note under 100 chars.'],
      tags: ['Steam'],
      evidenceLevel: 'metadata_only' as const,
      sources: [{ platform: 'Steam', url: `https://store.steampowered.com/app/${uid}/` }],
      media: [],
    });

    const newsPlan = createSampleNewspaperPlan(assetsDir);
    newsPlan.featureArticles = [
      newsPlan.featureArticles[0]!,
      shortBrief('1001', 'Compact News Wire Note'),
    ];
    expect(renderEditionHtml(newsPlan, assetsDir)).toContain('class="wire-strip"');

    const zinePlan = createSampleZinePlan(assetsDir);
    zinePlan.featureArticles = [shortBrief('1002', 'Compact Zine Pocket Note')];
    expect(renderEditionHtml(zinePlan, assetsDir)).toContain('class="zine-pocket-index"');

    const animePlan = createSampleAnimeZinePlan(assetsDir);
    animePlan.featureArticles = [
      animePlan.featureArticles[0]!,
      animePlan.featureArticles[1]!,
      animePlan.featureArticles[2]!,
      shortBrief('1003', 'Compact Manga Memo'),
    ];
    expect(renderEditionHtml(animePlan, assetsDir)).toContain('class="manga-wire-strip"');
  });

  it('auto-overflows long enriched newspaper briefs & features onto inside pages to prevent Page 1 text overlap', () => {
    const heavyPlan = createSampleNewspaperPlan(assetsDir);
    const longPara =
      '这是一段包含具体参数、架构细节与实测对比的深度报刊正文段落，涵盖性能基准、开发者工作流与部署方案，用来模拟大模型深度润色后的长篇幅稿件，确保头版绝不会因为文字过长而发生上下区块重叠或截断。';
    heavyPlan.leadArticle.paragraphs = [longPara, longPara, longPara];
    heavyPlan.leadArticle.frogTake = '呱，这篇实测细节很扎实，适合泡杯热茶细读！';
    heavyPlan.briefItems = [1, 2, 3].map((i) => ({
      itemUid: `heavy_brief_${i}`,
      eyebrow: `深度快讯 ${i}`,
      title: `长篇富内容简讯测试标题第 ${i} 则：涵盖架构拆解与部署细节`,
      paragraphs: [longPara, longPara],
      frogTake: `呱，第 ${i} 条简讯的青蛙短评。`,
      tags: ['开源'],
      evidenceLevel: 'full_content' as const,
      sources: [{ platform: 'GitHub', url: `https://github.com/example/heavy-${i}` }],
      media: [],
    }));
    heavyPlan.featureArticles = [
      {
        itemUid: 'heavy_feat_1',
        eyebrow: '深度专稿',
        title: 'Expo 跨端架构实战长文',
        paragraphs: [longPara, longPara],
        frogTake: '呱，跨端开发省心方案。',
        tags: ['GitHub'],
        evidenceLevel: 'full_content' as const,
        sources: [{ platform: 'GitHub', url: 'https://github.com/expo/expo' }],
        media: [],
      },
    ];

    const html = renderEditionHtml(heavyPlan, assetsDir);
    // Page 1 front-grid CSS must never shrink below intrinsic height (no min-height: 0)
    expect(html).not.toMatch(/\.front-grid\s*\{[^}]*min-height:\s*0/);
    // Excess heavy briefs & feature must spill cleanly onto Page 2+
    expect(html).toContain('PAGE 01 / 0');
    expect(html).toContain('PAGE 02 / 0');
    // Frog commentary renders cleanly inside THE FROG POST
    expect(html).toContain('class="frog-take-note"');
    // Page 1 should hold at most 1-2 heavy briefs (not cramming all 3 long briefs into the right column)
    const page1Html = html.split('</section>')[0] ?? '';
    const briefsOnPage1 = (page1Html.match(/class="brief-item"/g) ?? []).length;
    expect(briefsOnPage1).toBeLessThanOrEqual(2);
    // Heavy feature story should not be squeezed into Page 1 bottom-band
    expect(page1Html).not.toContain('class="sub-story"');
  });
});
