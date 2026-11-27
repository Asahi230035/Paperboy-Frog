import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LlmConfigSchema,
  type WorkerEvent,
  type WorkerRpcContract,
  type WorkerRpcMethod,
} from '@shared/index';
import { resolveSafeAssetPath } from '../src/main/assetProtocol';
import { deliverPdfAtomically, resolveAllowedEditionPdfPath } from '../src/main/fileDelivery';
import { isAllowedPdfRenderRequest } from '../src/main/pdfRenderer';
import { ArxivConnector } from '../src/worker/connectors/arxiv';
import {
  computeItemUid,
  fetchTextWithTimeout,
  isPublicHttpUrl,
  type BaseConnector,
} from '../src/worker/connectors/base';
import { ConnectorRegistry } from '../src/worker/connectors/registry';
import { RssConnector } from '../src/worker/connectors/rss';
import { extractWebArticleFromHtml } from '../src/worker/connectors/webExtractor';
import { sourceStats } from '../src/worker/db/schema';
import { ExploreBudgetLimiter } from '../src/worker/explorer/budget';
import { curateEditionPlan, type ScoredContentItem } from '../src/worker/explorer/curator';
import { UnifiedLlmClient } from '../src/worker/llm/client';
import { PersonaManager } from '../src/worker/persona/loader';
import { WorkerRuntime } from '../src/worker/runtime';

const assetsDir = resolve(process.cwd(), 'assets');

let seq = 0;
async function invokeRpc<M extends WorkerRpcMethod>(
  runtime: WorkerRuntime,
  method: M,
  params: WorkerRpcContract[M]['params'],
): Promise<WorkerRpcContract[M]['result']> {
  seq += 1;
  const res = await runtime.handleRequest({
    kind: 'rpc:request',
    id: `audit_${seq}`,
    method,
    params,
  });
  if (!res.ok) {
    throw new Error(`RPC ${method} failed: ${res.error.message}`);
  }
  return res.result as WorkerRpcContract[M]['result'];
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 1 Audit Regression Suite', () => {
  it('isolates source_stats rows by composite primary key (sourcePlatform, domain)', async () => {
    let callCount = 0;
    const mockConnector: BaseConnector = {
      id: 'multi_domain_src',
      supportedDomains: ['*'],
      requiresApiKey: false,
      explore: async (query) => {
        callCount += 1;
        const domain = query.topics[0] ?? 'general';
        const labels = ['Alpha', 'Beta', 'Gamma'];
        return [1, 2, 3].map((idx) => {
          const url = `https://example.com/${encodeURIComponent(domain)}/${callCount}/${idx}`;
          return {
            uid: computeItemUid(url),
            sourcePlatform: 'MockSrc',
            title: `${domain} ${labels[idx - 1]} Dispatch Round${callCount} Item${idx}`,
            canonicalUrl: url,
            fetchedAt: new Date().toISOString(),
            evidenceLevel: 'full_content' as const,
            rawText: `Verified article body for ${domain} item ${idx} with enough detail for curation.`,
            mediaUrls: [],
            tags: [domain],
            isEvergreen: true,
          };
        });
      },
    };

    const events: WorkerEvent[] = [];
    const runtime = new WorkerRuntime({
      appDataDir: tmpdir(),
      assetsDir,
      version: '0.1.0',
      dbPath: ':memory:',
      connectorRegistry: new ConnectorRegistry([mockConnector]),
      enableScheduler: false,
      enableWebEnrichment: false,
      emitEvent: (ev) => events.push(ev),
    });

    try {
      await runtime.handleRequest({
        kind: 'rpc:request',
        id: 't1',
        method: 'task:create',
        params: {
          topicSummary: '科技与开源',
          topics: ['科技与开源'],
          durationMinutes: 5,
          issueType: 'newspaper',
          minItems: 3,
          maxItems: 5,
        },
      });
      // Wait for first task to finish
      for (let i = 0; i < 40; i += 1) {
        if (events.filter((e) => e.type === 'edition.ready_to_render').length >= 1) break;
        await new Promise((r) => setTimeout(r, 20));
      }

      // Run second task on a different domain, then a third on domain B again
      await runtime.handleRequest({
        kind: 'rpc:request',
        id: 't2',
        method: 'task:create',
        params: {
          topicSummary: '独立游戏',
          topics: ['独立游戏'],
          durationMinutes: 5,
          issueType: 'magazine',
          minItems: 3,
          maxItems: 5,
        },
      });
      await runtime.handleRequest({
        kind: 'rpc:request',
        id: 't3',
        method: 'task:create',
        params: {
          topicSummary: '独立游戏',
          topics: ['独立游戏'],
          durationMinutes: 5,
          issueType: 'magazine',
          minItems: 3,
          maxItems: 5,
        },
      });

      // Both queued tasks should drain back-to-back without waiting for poll timer!
      for (let i = 0; i < 60; i += 1) {
        if (events.filter((e) => e.type === 'edition.ready_to_render').length >= 3) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      expect(events.filter((e) => e.type === 'edition.ready_to_render')).toHaveLength(3);

      const rows = await runtime.getDatabaseHandle().db.select().from(sourceStats);
      const techRow = rows.find((r) => r.domain === '科技与开源');
      const gameRow = rows.find((r) => r.domain === '独立游戏');
      expect(techRow?.attempts).toBe(1);
      expect(techRow?.hits).toBe(3);
      expect(gameRow?.attempts).toBe(2);
      expect(gameRow?.hits).toBe(6);
    } finally {
      await runtime.handleRequest({
        kind: 'rpc:request',
        id: 'shutdown',
        method: 'worker:shutdown',
        params: undefined,
      });
    }
  });

  it('supports exact edition:get lookup and chat:reset clearing stale dialogue state', async () => {
    const runtime = new WorkerRuntime({
      appDataDir: tmpdir(),
      assetsDir,
      version: '0.1.0',
      dbPath: ':memory:',
      connectorRegistry: new ConnectorRegistry(),
      enableScheduler: false,
      enableWebEnrichment: false,
      emitEvent: () => undefined,
    });

    try {
      // Advance dialogue to GUIDING_FORMAT
      const turn1 = await invokeRpc(runtime, 'chat:turn', {
        sessionId: 'default',
        text: '科技与开源',
        quickReplyId: 'topic_tech',
      });
      expect(turn1.dialogueState).toBe('GUIDING_FORMAT');

      // Reset session when user closes & reopens bubble
      const resetRes = await invokeRpc(runtime, 'chat:reset', { sessionId: 'default' });
      expect(resetRes.reset).toBe(true);

      // Sending a fresh topic now starts cleanly instead of carrying over previous topics
      const turn2 = await invokeRpc(runtime, 'chat:turn', {
        sessionId: 'default',
        text: '独立游戏',
        quickReplyId: 'topic_game',
      });
      expect(turn2.dialogueState).toBe('GUIDING_FORMAT');
      expect(turn2.replyText).not.toContain('科技与开源');

      // Exact edition:get returns sample edition by ID and null for unknown ID
      const sample = await invokeRpc(runtime, 'edition:sample', { themeId: 'frog_zine' });
      const fetched = await invokeRpc(runtime, 'edition:get', { editionId: sample.id });
      expect(fetched?.id).toBe(sample.id);

      const missing = await invokeRpc(runtime, 'edition:get', { editionId: 'ed_nonexistent' });
      expect(missing).toBeNull();
    } finally {
      await invokeRpc(runtime, 'worker:shutdown', undefined);
    }
  });

  it('blocks private/loopback URLs in isPublicHttpUrl and decodes XML entities in ArxivConnector', async () => {
    expect(isPublicHttpUrl('https://github.com/paperboy-frog')).toBe(true);
    expect(isPublicHttpUrl('http://localhost:8080/admin')).toBe(false);
    expect(isPublicHttpUrl('http://127.0.0.1/secret')).toBe(false);
    expect(isPublicHttpUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isPublicHttpUrl('http://10.0.0.5/internal')).toBe(false);
    expect(isPublicHttpUrl('http://192.168.1.1/router')).toBe(false);
    expect(isPublicHttpUrl('http://[::1]/loopback')).toBe(false);
    expect(isPublicHttpUrl('file:///etc/passwd')).toBe(false);

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed>
        <entry>
          <id>https://arxiv.org/abs/2611.00001</id>
          <title>A &amp; B: &quot;Fast&quot; &lt;Pixel&gt; Rendering&#39;s Future</title>
          <summary>We study A &amp; B &gt; C with O(n) memory.</summary>
          <published>2026-11-25T00:00:00Z</published>
          <author><name>Ada &amp; Grace</name></author>
        </entry>
      </feed>`;

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(xml, {
        status: 200,
        headers: { 'content-type': 'application/atom+xml' },
      }),
    );

    const connector = new ArxivConnector();
    const items = await connector.explore(
      { topics: ['AI'], keywords: ['pixel'], issueType: 'newspaper' },
      3,
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe('A & B: "Fast" <Pixel> Rendering\'s Future');
    expect(items[0]?.rawText).toBe('We study A & B > C with O(n) memory.');
    expect(items[0]?.author).toBe('Ada & Grace');
  });

  it('sends Gemini API key via x-goog-api-key header (not URL) and surfaces API error details', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Model gemini-bad not found' } }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const client = new UnifiedLlmClient(
      LlmConfigSchema.parse({
        presetId: 'gemini',
        provider: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        model: 'gemini-bad',
      }),
      'secret-gemini-key',
    );

    const res = await client.testConnection();
    expect(res.ok).toBe(false);
    expect(res.message).toContain('Model gemini-bad not found');

    const [calledUrl, init] = fetchSpy.mock.calls[0]!;
    expect(String(calledUrl)).not.toContain('secret-gemini-key');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('secret-gemini-key');
  });

  it('handles malformed percent-encoding safely in resolveSafeAssetPath and preserves persona name in English plans', async () => {
    expect(resolveSafeAssetPath(assetsDir, 'paperboy-asset://local/%E0%A4%A')).toBeNull();
    expect(resolveSafeAssetPath(assetsDir, 'paperboy-asset://local/../package.json')).toBeNull();
    expect(
      resolveSafeAssetPath(assetsDir, 'paperboy-asset://local/ui/ui_manifest.json'),
    ).toBeTruthy();

    const personaManager = new PersonaManager(assetsDir);
    const customPersona = {
      ...personaManager.load('gentle_traveler'),
      id: 'snarky_editor',
      name: '毒舌拾荒老编',
    };
    const item: ScoredContentItem = {
      uid: 'it_persona_test',
      sourcePlatform: 'GitHub',
      title: 'Test Project',
      canonicalUrl: 'https://github.com/example/test-project',
      fetchedAt: '2026-11-26T00:00:00.000Z',
      evidenceLevel: 'full_content',
      rawText: 'A verified test article body with concrete details for English edition check.',
      mediaUrls: [],
      tags: ['GitHub'],
      isEvergreen: true,
      clusterKey: 'test_project',
      secondarySources: [],
      qualityScore: 90,
    };

    const plan = await curateEditionPlan({
      editionId: 'ed_persona_en',
      issueNo: 1,
      taskSpec: {
        topicSummary: 'Open Source',
        topics: ['科技与开源'],
        durationMinutes: 5,
        issueType: 'newspaper',
        minItems: 3,
        maxItems: 5,
      },
      language: 'en',
      candidates: [item],
      persona: customPersona,
      personaManager,
      llmClient: null,
      budget: new ExploreBudgetLimiter(),
    });
    expect(plan.personaName).toBe('毒舌拾荒老编');
  });

  it('blocks IPv4-mapped IPv6, internal domains, credentials, and HTTP redirect SSRF', async () => {
    // Extended SSRF URL validation
    expect(isPublicHttpUrl('http://[::ffff:127.0.0.1]/admin')).toBe(false);
    expect(isPublicHttpUrl('http://[::ffff:169.254.169.254]/latest/meta-data')).toBe(false);
    expect(isPublicHttpUrl('http://[::ffff:10.0.0.1]/internal')).toBe(false);
    expect(isPublicHttpUrl('http://[fe80::1]/link-local')).toBe(false);
    expect(isPublicHttpUrl('http://[febf::1]/link-local')).toBe(false);
    expect(isPublicHttpUrl('http://[fc00::1]/ula')).toBe(false);
    expect(isPublicHttpUrl('http://metadata.google.internal/computeMetadata')).toBe(false);
    expect(isPublicHttpUrl('https://user:pass@example.com/secret')).toBe(false);
    expect(isPublicHttpUrl('http://224.0.0.1/multicast')).toBe(false);

    // Non-HTTP LLM baseUrl rejected by schema, while local Ollama HTTP stays allowed
    expect(LlmConfigSchema.safeParse({ baseUrl: 'file:///etc/passwd' }).success).toBe(false);
    expect(LlmConfigSchema.safeParse({ baseUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(LlmConfigSchema.safeParse({ baseUrl: 'http://localhost:11434/v1' }).success).toBe(true);

    // Redirect-to-loopback SSRF must be aborted before contacting loopback
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1:8080/internal-admin' },
      }),
    );
    await expect(fetchTextWithTimeout('https://example.com/bounce')).rejects.toThrow(/non-public/i);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // RSS connector must reject private feed URLs without hitting fetch
    const rssFetchSpy = vi.spyOn(globalThis, 'fetch');
    const rss = new RssConnector();
    const rssItems = await rss.explore(
      {
        topics: ['tech'],
        keywords: [],
        issueType: 'newspaper',
        rssFeeds: ['http://127.0.0.1:9999/private.xml'],
      },
      3,
    );
    expect(rssItems).toEqual([]);
    expect(rssFetchSpy).not.toHaveBeenCalled();

    // Web extractor must drop non-public og:image URLs
    const extracted = extractWebArticleFromHtml(
      `<html><head><meta property="og:image" content="http://169.254.169.254/latest/meta-data/"/></head><body><article><p>${'A'.repeat(300)}</p></article></body></html>`,
      'https://example.com/post',
    );
    expect(extracted.ogImage).toBeUndefined();
  });

  it('prevents XML double-unescaping & invalid codepoint crashes in ArxivConnector', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed>
        <entry>
          <id>https://arxiv.org/abs/2611.00002</id>
          <title>Escaped &amp;lt;tag&amp;gt; &#999999999; Test</title>
          <summary>Safe &amp;amp; sound &#x110000; check.</summary>
          <published>2026-11-26T00:00:00Z</published>
          <author><name>Tester</name></author>
        </entry>
      </feed>`;

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(xml, {
        status: 200,
        headers: { 'content-type': 'application/atom+xml' },
      }),
    );

    const connector = new ArxivConnector();
    const items = await connector.explore(
      { topics: ['AI'], keywords: ['test'], issueType: 'newspaper' },
      3,
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe('Escaped &lt;tag&gt; Test');
    expect(items[0]?.rawText).toBe('Safe &amp; sound check.');
  });

  it('hardens PDF renderer request filtering, asset/portrait symlink checks, and edition PDF path allowlist', () => {
    const allowedMain = new Set(['file:///tmp/paperboy-edition-1.html']);
    expect(
      isAllowedPdfRenderRequest('file:///tmp/paperboy-edition-1.html', 'mainFrame', allowedMain),
    ).toBe(true);
    expect(isAllowedPdfRenderRequest('file:///etc/passwd', 'image', allowedMain)).toBe(false);
    expect(isAllowedPdfRenderRequest('file:///etc/passwd', 'mainFrame', allowedMain)).toBe(false);
    expect(isAllowedPdfRenderRequest('data:image/png;base64,AAAA', 'image', allowedMain)).toBe(
      true,
    );
    expect(
      isAllowedPdfRenderRequest('https://cdn.example.com/cover.jpg', 'image', allowedMain),
    ).toBe(true);
    expect(
      isAllowedPdfRenderRequest('https://cdn.example.com/script.js', 'script', allowedMain),
    ).toBe(false);
    expect(isAllowedPdfRenderRequest('http://127.0.0.1:11434/api', 'image', allowedMain)).toBe(
      false,
    );
    expect(
      isAllowedPdfRenderRequest('http://[::ffff:127.0.0.1]/img.png', 'image', allowedMain),
    ).toBe(false);

    // Temp workspace to verify symlink escape, extension check, and directory rejection
    const workDir = mkdtempSync(join(tmpdir(), 'paperboy-sec-'));
    const allowedDir = join(workDir, 'allowed');
    const outsideDir = join(workDir, 'outside');
    try {
      deliverPdfAtomically(allowedDir, 'issue_001.pdf', Buffer.from('%PDF-1.4\n%%EOF'));
      deliverPdfAtomically(outsideDir, 'secret.pdf', Buffer.from('%PDF-1.4\n%%EOF'));
      writeFileSync(join(allowedDir, 'evil.command'), '#!/bin/sh\necho hi', 'utf8');
      symlinkSync(join(outsideDir, 'secret.pdf'), join(allowedDir, 'escape.pdf'));

      // Valid PDF inside allowed root passes
      expect(
        resolveAllowedEditionPdfPath(join(allowedDir, 'issue_001.pdf'), [allowedDir]),
      ).toBeTruthy();
      // Symlink escaping allowed root must be rejected
      expect(resolveAllowedEditionPdfPath(join(allowedDir, 'escape.pdf'), [allowedDir])).toBeNull();
      // Non-PDF executable file inside allowed root must be rejected
      expect(
        resolveAllowedEditionPdfPath(join(allowedDir, 'evil.command'), [allowedDir]),
      ).toBeNull();
      // Directory path itself must be rejected
      expect(resolveAllowedEditionPdfPath(allowedDir, [allowedDir])).toBeNull();
      // Traversal filename in deliverPdfAtomically must be rejected
      expect(() =>
        deliverPdfAtomically(allowedDir, '../outside.pdf', Buffer.from('%PDF-1.4\n%%EOF')),
      ).toThrow(/Invalid delivery file name/i);

      // Asset protocol rejects directories, wrong host, and escaping symlinks
      expect(resolveSafeAssetPath(assetsDir, 'paperboy-asset://local/ui')).toBeNull();
      expect(
        resolveSafeAssetPath(assetsDir, 'paperboy-asset://evil/ui/ui_manifest.json'),
      ).toBeNull();
      symlinkSync(join(outsideDir, 'secret.pdf'), join(allowedDir, 'link.png'));
      expect(resolveSafeAssetPath(allowedDir, 'paperboy-asset://local/link.png')).toBeNull();

      // PersonaManager must reject traversal portrait paths and fall back to default portrait
      const customDir = join(workDir, 'personas');
      const pm = new PersonaManager(assetsDir, customDir);
      const saved = pm.saveCustomYaml(`id: traversal_test
name: 测试青蛙
description: 测试路径遍历防护。
portrait: ../../package.json
voice_rules:
  - 说话简洁。
onboarding_style:
  greeting: "你好"
  ask_duration: "多久"
  ask_format: "版式"
  depart_ack: "出发"
feedback_lines:
  up: "赞"
  down: "踩"
editor_note_prompt: "写一段简短手记。"
`);
      expect(saved.portraitAsset).toBe('ui/personas/persona_gentle_traveler.png');
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });
});
