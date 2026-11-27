import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AppSettingsSchema,
  type WorkerEvent,
  type WorkerRpcContract,
  type WorkerRpcMethod,
} from '@shared/index';
import { ConnectorRegistry } from '../src/worker/connectors/registry';
import { DialogueManager } from '../src/worker/dialogue/dialogueManager';
import { ExploreBudgetLimiter } from '../src/worker/explorer/budget';
import { curateEditionPlan, type ScoredContentItem } from '../src/worker/explorer/curator';
import { PersonaManager } from '../src/worker/persona/loader';
import { WorkerRuntime } from '../src/worker/runtime';

const assetsDir = resolve(process.cwd(), 'assets');
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

let seq = 0;
async function invokeRpc<M extends WorkerRpcMethod>(
  runtime: WorkerRuntime,
  method: M,
  params: WorkerRpcContract[M]['params'],
): Promise<WorkerRpcContract[M]['result']> {
  seq += 1;
  const res = await runtime.handleRequest({
    kind: 'rpc:request',
    id: `persona_${seq}`,
    method,
    params,
  });
  if (!res.ok) {
    throw new Error(`RPC ${method} failed: ${res.error.message}`);
  }
  return res.result as WorkerRpcContract[M]['result'];
}

const VALID_CUSTOM_YAML = `id: tea_master_frog
name: 煎茶道青蛙
description: 偏爱慢读与东方手账美学的煎茶青蛙。
voice_rules:
  - 语气温润克制，带一点茶室清香。
onboarding_style:
  greeting: "茶水刚沸，这趟想寻些什么好文章来佐茶？"
  ask_duration: "好，这壶茶打算泡多久再起刊？"
  ask_format: "想做成晨报、杂志，还是漫画蛙刊？"
  ask_count: "这一席准备收几篇？（3–20 篇）"
  confirm_prefix: "核对一下今日茶单："
  depart_ack: "火候刚好看好，我去外面采风，回来沏茶给你看。"
feedback_lines:
  up: "好茶记下了，下回再寻相近风味。"
  down: "明白，这道茶下次不再端上桌。"
delivery_lines:
  ready_to_claim: "新刊《{title}》随茶香送达，点我领取。"
  claimed: "已摆上桌面，趁热翻阅。"
  empty_result: "今日市集少见佳作，换个方向再逛逛吧。"
editor_note_prompt: "以煎茶青蛙口吻写 80-120 字卷首手记。"
`;

describe('Multi-Persona System (Built-in Packs + Custom YAML + Runtime Sync)', () => {
  it('loads all 3 built-in personas in canonical order with portraits and distinct dialogue/curator voices', async () => {
    const manager = new PersonaManager(assetsDir);
    const list = manager.listSummaries();
    expect(list.map((p) => p.id)).toEqual(['gentle_traveler', 'snarky_editor', 'retro_paperboy']);
    expect(list.every((p) => p.isBuiltin)).toBe(true);
    expect(list[1]?.portraitAsset).toBe('ui/personas/persona_snarky_editor.png');
    expect(list[2]?.portraitAsset).toBe('ui/personas/persona_retro_paperboy.png');

    // Verify snarky_editor dialogue lines (topic -> format -> count directly)
    const snarky = manager.load('snarky_editor');
    const dm = new DialogueManager();
    const t1 = dm.handleTurn(
      { sessionId: 'snarky', text: '科技与开源', quickReplyId: 'topic_tech' },
      snarky,
    );
    expect(t1.output.dialogueState).toBe('GUIDING_FORMAT');
    expect(t1.output.replyText).toContain('经典晨报');
    const t2 = dm.handleTurn(
      { sessionId: 'snarky', text: '青蛙杂志', quickReplyId: 'fmt_zine' },
      snarky,
    );
    expect(t2.output.dialogueState).toBe('GUIDING_COUNT');
    expect(t2.output.replyText).toContain('不注水');

    // Verify curator reflects retro_paperboy voice in fallback editor note & personaName
    const retro = manager.load('retro_paperboy');
    const candidate: ScoredContentItem = {
      uid: 'it_retro_1',
      sourcePlatform: 'GitHub',
      title: 'Type Foundry Notebook',
      canonicalUrl: 'https://github.com/example/type-foundry',
      fetchedAt: '2026-11-26T00:00:00.000Z',
      evidenceLevel: 'full_content',
      rawText: 'A detailed retrospective on hot-metal typography and modern print layouts.',
      mediaUrls: [],
      tags: ['Design'],
      isEvergreen: true,
      clusterKey: 'type_foundry',
      secondarySources: [],
      qualityScore: 91,
    };

    const plan = await curateEditionPlan({
      editionId: 'ed_retro_1',
      issueNo: 1,
      taskSpec: {
        topicSummary: '设计与排版',
        topics: ['设计与排版'],
        durationMinutes: 5,
        issueType: 'magazine',
        minItems: 3,
        maxItems: 5,
      },
      language: 'zh',
      candidates: [candidate],
      persona: retro,
      personaManager: manager,
      llmClient: null,
      budget: new ExploreBudgetLimiter(),
    });

    expect(plan.personaName).toBe('复古日系报童');
    expect(plan.frogEditorNote).toContain('油墨初干');
    expect(plan.leadArticle.frogTake).toContain('摘录入版');
  });

  it('saves, activates, updates, and deletes custom YAML personas with built-in protection and fallback', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'paperboy-persona-'));
    tempDirs.push(dir);
    const events: WorkerEvent[] = [];

    const runtime = new WorkerRuntime({
      appDataDir: dir,
      assetsDir,
      version: '0.1.0',
      dbPath: ':memory:',
      connectorRegistry: new ConnectorRegistry(),
      enableScheduler: false,
      enableWebEnrichment: false,
      emitEvent: (ev) => events.push(ev),
    });

    try {
      // Reject overwriting built-in persona ID
      await expect(
        invokeRpc(runtime, 'persona:save-custom', {
          yamlText: VALID_CUSTOM_YAML.replace('id: tea_master_frog', 'id: snarky_editor'),
        }),
      ).rejects.toThrow(/内置性格/);

      // Reject malformed YAML / missing fields
      await expect(
        invokeRpc(runtime, 'persona:save-custom', {
          yamlText: 'id: bad_only_id\nname: 缺字段',
        }),
      ).rejects.toThrow(/校验未通过/);

      // Save valid custom persona
      const saved = await invokeRpc(runtime, 'persona:save-custom', {
        yamlText: VALID_CUSTOM_YAML,
      });
      expect(saved.id).toBe('tea_master_frog');
      expect(saved.isBuiltin).toBe(false);
      expect(saved.portraitAsset).toBe('ui/personas/persona_gentle_traveler.png');

      const all = await invokeRpc(runtime, 'persona:list', undefined);
      expect(all.map((p) => p.id)).toContain('tea_master_frog');

      // Activate custom persona via worker:sync-secrets -> emits persona.changed
      await invokeRpc(runtime, 'worker:sync-secrets', {
        llmApiKey: null,
        searchApiKey: null,
        settings: AppSettingsSchema.parse({ personaId: 'tea_master_frog' }),
      });

      const active = await invokeRpc(runtime, 'persona:get-active', undefined);
      expect(active.id).toBe('tea_master_frog');
      expect(
        events.some((e) => e.type === 'persona.changed' && e.payload.id === 'tea_master_frog'),
      ).toBe(true);

      // Cannot delete built-in persona
      await expect(
        invokeRpc(runtime, 'persona:delete-custom', { id: 'retro_paperboy' }),
      ).rejects.toThrow(/内置性格包不可删除/);

      // Deleting the currently active custom persona gracefully falls back to gentle_traveler
      const del = await invokeRpc(runtime, 'persona:delete-custom', { id: 'tea_master_frog' });
      expect(del.deleted).toBe(true);
      expect(del.activePersonaId).toBe('gentle_traveler');

      const afterActive = await invokeRpc(runtime, 'persona:get-active', undefined);
      expect(afterActive.id).toBe('gentle_traveler');
    } finally {
      await invokeRpc(runtime, 'worker:shutdown', undefined);
    }
  });
});
