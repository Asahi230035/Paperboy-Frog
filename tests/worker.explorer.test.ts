import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { WorkerEvent } from '@shared/types';
import { buildBangumiItem, sanitizeBangumiSummary } from '../src/worker/connectors/bangumi';
import {
  canonicalizeUrl,
  computeItemUid,
  decodeResponseBytes,
  type BaseConnector,
  type ContentItem,
} from '../src/worker/connectors/base';
import { ConnectorRegistry } from '../src/worker/connectors/registry';
import { cleanRssSnippet, selectDefaultRssFeeds } from '../src/worker/connectors/rss';
import { parseSteamAppDetails } from '../src/worker/connectors/steam';
import { extractWebArticleFromHtml, isMojibakeText } from '../src/worker/connectors/webExtractor';
import { inferFriendlySourceFromUrl } from '../src/worker/connectors/webSearchRss';
import { ExploreBudgetLimiter } from '../src/worker/explorer/budget';
import {
  curateEditionPlan,
  formatConciseTopicLabel,
  sanitizeScrapedFallbackText,
  scoreContentItems,
} from '../src/worker/explorer/curator';
import { deduplicateContentItems } from '../src/worker/explorer/dedup';
import { filterRelevantItems } from '../src/worker/explorer/explorerAgent';
import { repairCommonJsonIssues } from '../src/worker/llm/client';
import { PersonaManager } from '../src/worker/persona/loader';
import { WorkerRuntime } from '../src/worker/runtime';

const assetsDir = resolve(process.cwd(), 'assets');

describe('Connectors, Readability, Dedup, Budget Fuse & End-to-End Explorer', () => {
  it('canonicalizes URLs stripping tracking params and extracts clean Readability text + og:image', () => {
    const cleanA = canonicalizeUrl(
      'https://Example.COM/blog/pixel-frog/?utm_source=hn&b=2&a=1&fbclid=xyz#section',
    );
    const cleanB = canonicalizeUrl('https://example.com/blog/pixel-frog?a=1&b=2');
    expect(cleanA).toBe(cleanB);
    expect(computeItemUid(cleanA)).toBe(computeItemUid(cleanB));

    const html = `<!doctype html><html><head>
      <title>Handcrafted Pixel Art in 2026</title>
      <meta property="og:image" content="/img/cover.png" />
    </head><body>
      <article>
        <h1>Handcrafted Pixel Art in 2026</h1>
        <p>${'Pixel art with hue-shifted shading and cohesive color ramps creates warm nostalgia across modern indie titles. '.repeat(5)}</p>
      </article>
    </body></html>`;

    const extracted = extractWebArticleFromHtml(html, 'https://indie.example.com/post/1');
    expect(extracted.evidenceLevel).toBe('full_content');
    expect(extracted.ogImage).toBe('https://indie.example.com/img/cover.png');
    expect(extracted.textContent).toContain('hue-shifted shading');
  });

  it('enforces hard budget circuit-breaker limits and deduplicates/merges cross-platform items', () => {
    const limiter = new ExploreBudgetLimiter({
      maxSearchRounds: 1,
      maxHttpRequests: 2,
      maxLlmTokens: 1000,
    });
    expect(limiter.consumeRound()).toBe(true);
    expect(limiter.consumeRound()).toBe(false);
    expect(limiter.consumeHttpRequests(2)).toBe(true);
    expect(limiter.consumeHttpRequests(1)).toBe(false);
    expect(limiter.isExhausted()).toBe(true);

    const now = new Date().toISOString();
    const urlA = canonicalizeUrl('https://github.com/frog/pixel-tool');
    const urlB = canonicalizeUrl('https://news.ycombinator.com/item?id=999');
    const deliveredUrl = canonicalizeUrl('https://example.com/already-read');

    const rawItems: ContentItem[] = [
      {
        uid: computeItemUid(urlA),
        sourcePlatform: 'GitHub',
        title: 'Pixel Tool for Indie Sprites',
        canonicalUrl: urlA,
        fetchedAt: now,
        evidenceLevel: 'snippet',
        rawText: 'A crisp sprite packing tool.',
        mediaUrls: [],
        tags: ['GitHub'],
        isEvergreen: true,
      },
      {
        uid: computeItemUid(urlB),
        sourcePlatform: 'HN',
        title: 'Pixel Tool for Indie Sprites!',
        canonicalUrl: urlB,
        fetchedAt: now,
        evidenceLevel: 'full_content',
        rawText: 'Full discussion and technical deep dive about Pixel Tool for Indie Sprites.',
        mediaUrls: [],
        tags: ['HN'],
        isEvergreen: false,
      },
      {
        uid: computeItemUid(deliveredUrl),
        sourcePlatform: 'RSS',
        title: 'Old Read Article',
        canonicalUrl: deliveredUrl,
        fetchedAt: now,
        evidenceLevel: 'full_content',
        rawText: 'Already delivered yesterday.',
        mediaUrls: [],
        tags: ['RSS'],
        isEvergreen: true,
      },
    ];

    const deduped = deduplicateContentItems(rawItems, new Set([computeItemUid(deliveredUrl)]));
    expect(deduped).toHaveLength(1);
    expect(deduped[0]!.evidenceLevel).toBe('full_content');
    expect(deduped[0]!.secondarySources).toEqual([{ platform: 'HN', url: urlB }]);

    // Negative memory penalizes matching items
    const scored = scoreContentItems(
      deduped,
      ['Pixel'],
      [
        {
          id: 'm1',
          category: 'negative',
          content: '少推：Pixel',
          confidence: 0.9,
          sourceRef: null,
          createdAt: now,
        },
      ],
    );
    expect(scored[0]!.qualityScore).toBeLessThan(80);
  });

  it('runs full WorkerRuntime dialogue -> explorer -> TSX HTML -> mark-rendered -> claim闭环', async () => {
    const events: WorkerEvent[] = [];
    const now = new Date().toISOString();

    const mockConnector: BaseConnector = {
      id: 'mock_open_web',
      supportedDomains: ['*'],
      requiresApiKey: false,
      explore: async () => [
        {
          uid: computeItemUid('https://github.com/paperboy-frog/pixel-zine-kit'),
          sourcePlatform: 'GitHub',
          title: 'pixel-zine-kit: Local-First A4 Magazine Typesetter',
          author: 'frog-dev',
          canonicalUrl: 'https://github.com/paperboy-frog/pixel-zine-kit',
          publishedAt: '2026-11-25',
          fetchedAt: now,
          evidenceLevel: 'full_content',
          rawText:
            '一个专注本地离线出版的开源排版套件，通过 React 静态渲染与 Chromium 打印管线生成高质感报纸与杂志 PDF。',
          mediaUrls: [],
          tags: ['GitHub', '开源'],
          isEvergreen: true,
        },
        {
          uid: computeItemUid('https://store.steampowered.com/app/987654'),
          sourcePlatform: 'Steam',
          title: '《海风送报员》中文试玩版上线',
          author: 'Harbor Studio',
          canonicalUrl: 'https://store.steampowered.com/app/987654',
          publishedAt: '2026-11-26',
          fetchedAt: now,
          evidenceLevel: 'metadata_only',
          rawText: 'Steam 商店独立像素游戏条目。',
          mediaUrls: [],
          tags: ['独立游戏', 'Steam'],
          isEvergreen: true,
        },
        {
          uid: computeItemUid('https://news.ycombinator.com/item?id=555123'),
          sourcePlatform: 'HN',
          title: 'Local-First Reading Tools Without Cloud Subscriptions',
          author: 'slowweb',
          canonicalUrl: 'https://news.ycombinator.com/item?id=555123',
          publishedAt: '2026-11-26',
          fetchedAt: now,
          evidenceLevel: 'full_content',
          rawText:
            'A lively community thread reviewing offline-first personal publishing tools and why readers are embracing finite weekly zines.',
          mediaUrls: [],
          tags: ['HN', '开源'],
          isEvergreen: true,
        },
      ],
    };

    const runtime = new WorkerRuntime({
      appDataDir: '/tmp/paperboy-e2e',
      assetsDir,
      version: '0.1.0-e2e',
      dbPath: ':memory:',
      connectorRegistry: new ConnectorRegistry([mockConnector]),
      enableScheduler: false,
      enableWebEnrichment: false,
      emitEvent: (ev) => events.push(ev),
    });

    try {
      // Single-sentence fast path with item cap + confirm
      const t1 = await runtime.handleRequest({
        kind: 'rpc:request',
        id: '1',
        method: 'chat:turn',
        params: {
          sessionId: 'e2e',
          text: '帮我快速逛 5 分钟独立游戏和开源项目，最多 5 条做成青蛙杂志',
        },
      });
      expect(t1.ok).toBe(true);

      const t2 = await runtime.handleRequest({
        kind: 'rpc:request',
        id: '2',
        method: 'chat:turn',
        params: { sessionId: 'e2e', text: '确认出发', quickReplyId: 'confirm_go' },
      });
      expect(t2.ok).toBe(true);

      // Wait briefly for the async explorer run to emit edition.ready_to_render
      let renderEvent: Extract<WorkerEvent, { type: 'edition.ready_to_render' }> | undefined;
      for (let i = 0; i < 40; i += 1) {
        renderEvent = events.find(
          (e): e is Extract<WorkerEvent, { type: 'edition.ready_to_render' }> =>
            e.type === 'edition.ready_to_render',
        );
        if (renderEvent) break;
        await new Promise((r) => setTimeout(r, 25));
      }

      expect(renderEvent).toBeDefined();
      expect(renderEvent!.payload.issueType).toBe('magazine');
      expect(renderEvent!.payload.html).toContain('FROG<span>.</span>ZINE');
      expect(renderEvent!.payload.html).toContain('paperboyfrog://feedback?');
      expect(renderEvent!.payload.html).not.toMatch(/<script[\s>]/i);

      // Main process marks rendered PDF staged -> Worker exposes it in edition:pending
      const markRes = await runtime.handleRequest({
        kind: 'rpc:request',
        id: '3',
        method: 'edition:mark-rendered',
        params: {
          editionId: renderEvent!.payload.editionId,
          pdfPath: '/tmp/staged/issue1.pdf',
          qaReportJson: JSON.stringify({ passed: true, pageCount: 2 }),
        },
      });
      expect(markRes.ok).toBe(true);

      const pendingRes = await runtime.handleRequest({
        kind: 'rpc:request',
        id: '4',
        method: 'edition:pending',
        params: undefined,
      });
      expect(pendingRes.ok).toBe(true);
      if (pendingRes.ok) {
        expect(pendingRes.result).toHaveLength(1);
      }

      // Claim edition -> pending queue becomes empty
      const claimRes = await runtime.handleRequest({
        kind: 'rpc:request',
        id: '5',
        method: 'edition:claim',
        params: {
          editionId: renderEvent!.payload.editionId,
          deliveredPath: '/tmp/desktop/2026-11-26_No.001_test.pdf',
        },
      });
      expect(claimRes.ok).toBe(true);

      const pendingAfter = await runtime.handleRequest({
        kind: 'rpc:request',
        id: '6',
        method: 'edition:pending',
        params: undefined,
      });
      expect(pendingAfter.ok).toBe(true);
      if (pendingAfter.ok) {
        expect(pendingAfter.result).toHaveLength(0);
      }
    } finally {
      await runtime.handleRequest({
        kind: 'rpc:request',
        id: '99',
        method: 'worker:shutdown',
        params: undefined,
      });
    }
  });

  it('enriches Steam/Bangumi metadata, strips HN RSS wrapper noise, filters off-topic items, and omits fake frogTake on stubs', async () => {
    // 1. Steam appdetails parsing produces rich description + screenshots
    const steamParsed = parseSteamAppDetails(4196770, 'Indie GameDev Sim', {
      name: 'Indie GameDev Sim',
      short_description:
        '一款从零搭建像素独立游戏工作室的模拟经营作品，包含自研引擎、展会宣发与玩家口碑系统。',
      developers: ['Pixel Desk Studio'],
      genres: [{ description: '模拟' }, { description: '独立' }],
      release_date: { date: '2026 年 11 月' },
      header_image: 'https://cdn.example.com/header.jpg',
      screenshots: [{ path_thumbnail: 'https://cdn.example.com/shot1.jpg' }],
    });
    expect(steamParsed.evidenceLevel).toBe('snippet');
    expect(steamParsed.description).toContain('模拟经营作品');
    expect(steamParsed.description).toContain('Pixel Desk Studio');
    expect(steamParsed.mediaUrls).toHaveLength(2);

    // 2. Bangumi infobox dump sanitizer rejects raw sidebar strings while keeping clean plot summaries
    expect(
      sanitizeBangumiSummary(
        '中文名: 冰之城墙 第二季 话数: * 放送开始: 2026年10月1日 放送星期: 星期四',
      ),
    ).toBe('');
    const bgmItem = buildBangumiItem(
      { id: 12345, name: 'Koori no Jouheki 2', name_cn: '冰之城墙 第二季' },
      {
        id: 12345,
        name_cn: '冰之城墙 第二季',
        summary:
          '不擅长与人亲近的高中生小雪，在新学期里渐渐与几位性格迥异的同学建立起温和而微妙的距离感。',
        rating: { score: 8.2, total: 1420 },
        date: '2026-10-01',
        total_episodes: 12,
        images: { large: 'https://lain.bgm.tv/pic/cover/l/test.jpg' },
      },
      '2026-11-26T00:00:00.000Z',
    );
    expect(bgmItem.rawText).toContain('小雪');
    expect(bgmItem.rawText).toContain('8.2');
    expect(bgmItem.rawText).not.toContain('话数: *');

    // 3. RSS topic routing avoids hnrss.org for game+anime, and strips hnrss link wrappers
    const gameAnimeFeeds = selectDefaultRssFeeds({
      topics: ['独立游戏', '动漫与新番'],
      keywords: ['indie game', 'anime'],
      issueType: 'magazine',
    });
    expect(gameAnimeFeeds.some((u) => u.includes('hnrss.org'))).toBe(false);
    expect(
      cleanRssSnippet(
        'Article URL: https://www.makeuseof.com/samsung-tv-plus/ Comments URL: https://news.ycombinator.com/item?id=50654354 Points: 4 # Comments: 0',
      ),
    ).toBe('');

    // 4. ConnectorRegistry skips generalist HN when focused domain connectors match
    const defaultRegistry = ConnectorRegistry.createDefaultPublicRegistry();
    const chosenIds = defaultRegistry
      .selectForQuery({
        topics: ['独立游戏', '动漫与新番'],
        keywords: ['indie game', 'anime'],
        issueType: 'magazine',
      })
      .map((c) => c.id);
    expect(chosenIds).toContain('steam');
    expect(chosenIds).toContain('bangumi');
    expect(chosenIds).not.toContain('hackernews');

    // 5. Off-topic relevance filter drops stray Samsung TV articles in a game+anime issue
    const now = '2026-11-26T00:00:00.000Z';
    const scoredMixed = scoreContentItems(
      [
        {
          uid: 'g1',
          sourcePlatform: 'Steam',
          title: 'Indie GameDev Sim',
          canonicalUrl: 'https://store.steampowered.com/app/1/',
          fetchedAt: now,
          evidenceLevel: 'snippet',
          rawText: 'Pixel indie studio management game.',
          mediaUrls: [],
          tags: ['Steam', '独立游戏'],
          isEvergreen: true,
          clusterKey: 'indie_gamedev_sim',
          secondarySources: [],
        },
        {
          uid: 'a1',
          sourcePlatform: 'Bangumi',
          title: '冰之城墙 第二季',
          canonicalUrl: 'https://bgm.tv/subject/1',
          fetchedAt: now,
          evidenceLevel: 'snippet',
          rawText: '当季校园番剧续作。',
          mediaUrls: [],
          tags: ['Bangumi', '新番'],
          isEvergreen: true,
          clusterKey: 'ice_wall_s2',
          secondarySources: [],
        },
        {
          uid: 'tv1',
          sourcePlatform: 'Hacker News: Front Page',
          title: 'Samsung TV has 650 free channels behind one button',
          canonicalUrl: 'https://makeuseof.com/samsung-tv-plus',
          fetchedAt: now,
          evidenceLevel: 'metadata_only',
          rawText: '',
          mediaUrls: [],
          tags: ['RSS'],
          isEvergreen: true,
          clusterKey: 'samsung_tv_channels',
          secondarySources: [],
        },
      ],
      ['独立游戏', '动漫与新番'],
      [],
    );
    const filtered = filterRelevantItems(scoredMixed, ['独立游戏', '动漫与新番'], 2);
    expect(filtered.map((i) => i.uid)).not.toContain('tv1');

    // 6. Offline curator does NOT attach fake template frogTake to snippet/feature stubs
    const pm = new PersonaManager(assetsDir);
    const plan = await curateEditionPlan({
      editionId: 'ed_clean_1',
      issueNo: 4,
      taskSpec: {
        topicSummary: '独立游戏 × 动漫与新番',
        topics: ['独立游戏', '动漫与新番'],
        durationMinutes: 5,
        issueType: 'magazine',
        minItems: 2,
        maxItems: 4,
      },
      language: 'zh',
      candidates: filtered,
      persona: pm.load('gentle_traveler'),
      personaManager: pm,
      llmClient: null,
      budget: new ExploreBudgetLimiter(),
    });
    expect(plan.title).toBe('独立游戏 × 动漫与新番');
    expect(plan.title).not.toContain('深度精选特刊');
    expect(plan.leadArticle.frogTake).toBeUndefined();
    expect(plan.featureArticles[0]?.frogTake).toBeUndefined();
  });

  it('strictly rejects completely off-topic articles and executes the 3-stage LLM enrichment + final review pipeline', async () => {
    const now = '2026-11-26T00:00:00.000Z';
    const unrelatedItems = scoreContentItems(
      [
        {
          uid: 'off_1',
          sourcePlatform: 'GitHub',
          title: 'Rust Kernel Memory Allocator',
          canonicalUrl: 'https://github.com/example/rust-alloc',
          fetchedAt: now,
          evidenceLevel: 'full_content',
          rawText: 'A systems programming memory allocator in Rust.',
          mediaUrls: [],
          tags: ['Rust', 'Systems'],
          isEvergreen: true,
          clusterKey: 'rust_alloc',
          secondarySources: [],
        },
      ],
      ['手冲咖啡器具'],
      [],
    );

    // Must return empty instead of silently publishing Rust articles under a Coffee title!
    expect(
      filterRelevantItems(unrelatedItems, ['手冲咖啡器具'], 1, ['pour over coffee', '咖啡器具']),
    ).toEqual([]);

    // Verify full 3-stage editorial pipeline (LLM enrichment -> off-topic drop -> final review polish)
    const pm = new PersonaManager(assetsDir);
    const persona = pm.load('snarky_editor');

    const mixedCandidates = scoreContentItems(
      [
        {
          uid: 'coffee_01',
          sourcePlatform: 'Coffee Journal',
          title: 'V60 锥形滤杯与平底滤杯萃取率对比实测',
          canonicalUrl: 'https://example.com/coffee/v60-vs-flat',
          fetchedAt: now,
          evidenceLevel: 'full_content',
          rawText:
            '实测 20 组耶加雪菲浅烘豆发现，92℃ 水温配合分段注水时，V60 酸质更明亮，平底滤杯甜感与醇厚度更稳定，萃取率集中在 20.1% 到 21.4% 之间。团队进一步记录了粗细研磨、闷蒸时间、粉水比 1:15 与 1:16 对尾段苦涩度的影响，并邀请 6 位咖啡师盲测打分，发现平底滤杯在流速波动下依然保持均匀萃取，而 V60 在精细控流下能够拉开更立体的花香与柑橘尾韵层次，两种滤杯在不同冲煮习惯下各有清晰边界。',
          mediaUrls: [],
          tags: ['手冲咖啡', '器具'],
          isEvergreen: true,
          clusterKey: 'v60_flat_test',
          secondarySources: [],
        },
        {
          uid: 'noise_02',
          sourcePlatform: 'Random News',
          title: 'Unrelated Smartphone Rumor',
          canonicalUrl: 'https://example.com/phone/rumor',
          fetchedAt: now,
          evidenceLevel: 'full_content',
          rawText: 'Unrelated phone spec leaks.',
          mediaUrls: [],
          tags: ['Phone'],
          isEvergreen: false,
          clusterKey: 'phone_rumor',
          secondarySources: [],
        },
      ],
      ['手冲咖啡器具'],
      [],
    );

    const llmCalls: string[] = [];
    const fakeLlmClient = {
      isConfigured: () => true,
      completeJson: async (req: { userPrompt: string }) => {
        llmCalls.push(req.userPrompt);
        if (llmCalls.length === 1) {
          // Stage 2: Deep LLM Enrichment + relevance filter
          return {
            tokensUsed: 900,
            model: 'mock-strong',
            data: {
              issueTitle: '手冲咖啡器具实测特辑',
              issueSubtitle: '从水温曲线到滤杯几何结构，一篇看懂浅烘豆萃取差异。',
              frogEditorNote:
                '哼，这回老编替你把蹭热度的器材广告全挡在门外，只留下拿实测数据说话的手冲咖啡器具硬核对比。',
              articles: [
                {
                  itemUid: 'coffee_01',
                  isOnTopic: true,
                  relevanceScore: 96,
                  eyebrow: '手冲实测',
                  headline: 'V60 对比平底滤杯：20 组浅烘豆实测揭示萃取风味边界',
                  deck: '同样是 92℃ 分段注水，锥形与平底的甜感与酸质走向截然不同。',
                  paragraphs: [
                    '针对手冲爱好者争论已久的滤杯结构问题，本次实测选用同一批次浅烘耶加雪菲，在 92℃ 恒定水温与相同研磨度下完成 20 组对照萃取。结果显示，V60 锥形滤杯凭借更快下水流速，放大了柑橘与花香酸质层次。',
                    '相对地，平底滤杯在 20.1% 至 21.4% 的萃取区间内呈现出更高的甜感稳定性与顺滑醇厚度，容错率明显优于锥形结构，适合日常稳定出杯。',
                  ],
                  pullQuote: '92℃ 分段注水下，V60 胜在酸质明亮度，平底滤杯赢在甜感稳定度。',
                  frogTake:
                    '哼，总算不是玄学“入口丝滑”水文，拿 20 组数据对比滤杯才配进老编的报袋，呱！',
                },
                {
                  itemUid: 'noise_02',
                  isOnTopic: false,
                  relevanceScore: 10,
                  eyebrow: '无关',
                  headline: '无关条目',
                  paragraphs: ['无关内容。'],
                  frogTake: '跑题内容应过滤。',
                },
              ],
            },
          };
        }

        // Stage 3: Final Pre-Template Review Pass
        return {
          tokensUsed: 400,
          model: 'mock-strong',
          data: {
            approved: true,
            reviewNotes: '已核对主题一致性与毒舌老编口吻，并精修导语。',
            issueTitle: '手冲咖啡器具硬核实测志',
            articlePatches: [
              {
                itemUid: 'coffee_01',
                frogTake:
                  '哼，拒绝玄学吹水，20 组实测把 V60 和平底滤杯讲得明明白白，这才够格上头版，呱！',
              },
            ],
          },
        };
      },
    };

    const reviewStages: string[] = [];
    const plan = await curateEditionPlan({
      editionId: 'ed_coffee_01',
      issueNo: 1,
      taskSpec: {
        topicSummary: '手冲咖啡器具',
        topics: ['手冲咖啡器具'],
        durationMinutes: 5,
        issueType: 'newspaper',
        minItems: 1,
        maxItems: 1,
      },
      language: 'zh',
      candidates: mixedCandidates,
      persona,
      personaManager: pm,
      llmClient: fakeLlmClient as never,
      budget: new ExploreBudgetLimiter(),
      onReviewStage: (rep) => reviewStages.push(rep ? 'reviewed' : 'reviewing'),
    });

    // Both Enrichment (call 1) and Final Review (call 2) executed!
    expect(llmCalls).toHaveLength(2);
    expect(reviewStages).toEqual(['reviewing', 'reviewed']);
    // Off-topic item dropped, exact 1 item kept, final review title & frogTake applied!
    expect(plan.title).toBe('手冲咖啡器具硬核实测志');
    expect(plan.briefItems).toHaveLength(0);
    expect(plan.featureArticles).toHaveLength(0);
    expect(plan.leadArticle.itemUid).toBe('coffee_01');
    expect(plan.leadArticle.paragraphs).toHaveLength(2);
    expect(plan.leadArticle.frogTake).toContain('呱');
  });

  it('sanitizes scraped boilerplate, shortens long topic briefs, maps friendly source domains, and survives per-item LLM overlength', async () => {
    expect(inferFriendlySourceFromUrl('https://bbs.nga.cn/read.php?tid=12345')).toBe(
      'NGA 玩家社区',
    );
    expect(inferFriendlySourceFromUrl('https://www.gamersky.com/news/202606/1.shtml')).toBe(
      '游民星空',
    );
    expect(inferFriendlySourceFromUrl('https://www.example.org/post/1')).toBe('example.org');

    const concise = formatConciseTopicLabel(
      '围绕《鸣潮》角色卡提希娅的一期主题读物：角色设定与背景故事、剧情线梳理、玩家口碑与持有率/强度讨论、二创与同人热度。',
    );
    expect(concise).toBe('《鸣潮》角色卡提希娅');

    const cleaned = sanitizeScrapedFallbackText(
      '鸣潮工坊 2026-06-07 15:56:34 评论 导语：《鸣潮》3.4版本更新解析😭😭 正文内容如下。',
    );
    expect(cleaned).not.toContain('2026-06-07 15:56:34');
    expect(cleaned).not.toContain('😭');
    expect(cleaned).toContain('《鸣潮》3.4版本更新解析');

    expect(JSON.parse(repairCommonJsonIssues('{"a": 1, "b": [1, 2,],}'))).toEqual({
      a: 1,
      b: [1, 2],
    });

    // Resilient per-article enrichment: 1 malformed item + 1 overlong frogTake must NOT kill the valid article
    const pm = new PersonaManager(assetsDir);
    const persona = pm.load('gentle_traveler');
    const candidates = scoreContentItems(
      [
        {
          uid: 'wuwa_01',
          sourcePlatform: '游民星空',
          title: '卡提希娅机制与配队深度拆解',
          canonicalUrl: 'https://www.gamersky.com/news/wuwa-01',
          fetchedAt: '2026-11-27T00:00:00.000Z',
          evidenceLevel: 'full_content',
          rawText: '卡提希娅作为高机动迅刀角色，技能机制围绕双形态切换与共鸣回路展开。',
          mediaUrls: [],
          tags: ['鸣潮'],
          isEvergreen: true,
          clusterKey: 'wuwa_01',
          secondarySources: [],
        },
      ],
      ['鸣潮'],
      [],
    );

    const fakeLlm = {
      isConfigured: () => true,
      completeJson: async () => ({
        tokensUsed: 600,
        model: 'mock',
        data: {
          issueTitle: '卡提希娅专题特刊',
          issueSubtitle: '聚焦角色机制与剧情线索',
          frogEditorNote: '呱，这一期替你把卡提希娅的机制与讨论都理清楚了，泡杯茶慢慢翻阅吧。',
          articles: [
            { itemUid: '', headline: '' }, // malformed entry should be skipped cleanly
            {
              itemUid: 'wuwa_01',
              isOnTopic: true,
              relevanceScore: 95,
              eyebrow: '深度解析',
              headline: '卡提希娅双形态机制与实战配队全梳理',
              paragraphs: [
                '卡提希娅的战斗循环围绕双形态切换展开，合理衔接共鸣回路可显著提升站场爆发效率。',
              ],
              frogTake: '呱！'.repeat(160), // > 260 chars: should clamp gracefully instead of throwing!
            },
          ],
        },
      }),
    };

    const plan = await curateEditionPlan({
      editionId: 'ed_wuwa_resilient',
      issueNo: 15,
      taskSpec: {
        topicSummary: '围绕《鸣潮》角色卡提希娅的一期主题读物：角色设定与背景故事',
        topics: ['鸣潮'],
        durationMinutes: 5,
        issueType: 'magazine',
        minItems: 1,
        maxItems: 1,
      },
      language: 'zh',
      candidates,
      persona,
      personaManager: pm,
      llmClient: fakeLlm as never,
      budget: new ExploreBudgetLimiter(),
    });

    expect(plan.title).toBe('卡提希娅专题特刊');
    expect(plan.leadArticle.title).toBe('卡提希娅双形态机制与实战配队全梳理');
    expect((plan.leadArticle.frogTake ?? '').length).toBeLessThanOrEqual(260);
    // Offline fallback check: when LLM is null, no duplicate deck is generated
    const offlinePlan = await curateEditionPlan({
      editionId: 'ed_wuwa_offline',
      issueNo: 16,
      taskSpec: {
        topicSummary: '围绕《鸣潮》角色卡提希娅的一期主题读物：角色设定与背景故事',
        topics: ['鸣潮'],
        durationMinutes: 5,
        issueType: 'magazine',
        minItems: 1,
        maxItems: 1,
      },
      language: 'zh',
      candidates,
      persona,
      personaManager: pm,
      llmClient: null,
      budget: new ExploreBudgetLimiter(),
    });
    expect(offlinePlan.title).toBe('《鸣潮》角色卡提希娅');
    expect(offlinePlan.leadArticle.deck).toBeUndefined();
  });

  it('decodes GB2312/GBK legacy Chinese HTML via header, meta tag, or auto-fallback and rejects mojibake prose', () => {
    const expectedChinese = '新海诚：携日本票房冠军影片《你的名字。》到中国';
    const gbkBytes = new Uint8Array([
      208, 194, 186, 163, 179, 207, 163, 186, 208, 175, 200, 213, 177, 190, 198, 177, 183, 191, 185,
      218, 190, 252, 211, 176, 198, 172, 161, 182, 196, 227, 181, 196, 195, 251, 215, 214, 161, 163,
      161, 183, 181, 189, 214, 208, 185, 250,
    ]);

    // 1. Explicit HTTP Content-Type charset=GB2312
    expect(decodeResponseBytes(gbkBytes, 'text/html; charset=GB2312')).toBe(expectedChinese);

    // 2. HTML <meta http-equiv="Content-Type" content="text/html; charset=gbk"> with no HTTP charset
    const prefix = new TextEncoder().encode(
      '<html><head><meta http-equiv="Content-Type" content="text/html; charset=gbk"></head><body><p>',
    );
    const suffix = new TextEncoder().encode('</p></body></html>');
    const htmlBytes = new Uint8Array(prefix.length + gbkBytes.length + suffix.length);
    htmlBytes.set(prefix, 0);
    htmlBytes.set(gbkBytes, prefix.length);
    htmlBytes.set(suffix, prefix.length + gbkBytes.length);
    expect(decodeResponseBytes(htmlBytes, 'text/html')).toContain(expectedChinese);

    // 3. Missing charset header and missing meta tag -> automatic GB18030 fallback
    expect(decodeResponseBytes(gbkBytes, 'text/html')).toBe(expectedChinese);

    // 4. Normal UTF-8 Chinese remains untouched
    const utf8Bytes = new TextEncoder().encode(expectedChinese);
    expect(decodeResponseBytes(utf8Bytes, 'text/html; charset=utf-8')).toBe(expectedChinese);

    // 5. Severely corrupted U+FFFD mojibake is rejected by extractor & fallback sanitizer
    const mojibakeBody =
      '\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD°\uFFFD\uFFFD\uFFFD 21\uFFFDq\uFFFD '.repeat(12);
    expect(isMojibakeText(mojibakeBody)).toBe(true);
    expect(isMojibakeText(expectedChinese)).toBe(false);
    expect(sanitizeScrapedFallbackText(mojibakeBody)).toBe('');

    const corruptedHtml = `<!doctype html><html><head><title>${expectedChinese}</title></head><body><article><h1>${expectedChinese}</h1><p>${mojibakeBody}</p></article></body></html>`;
    const extracted = extractWebArticleFromHtml(
      corruptedHtml,
      'http://media.people.com.cn/n1/test.html',
    );
    expect(extracted.textContent).toBe('');
    expect(extracted.evidenceLevel).toBe('metadata_only');
  });
});
