import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AudioSettingsSchema,
  type WorkerEvent,
  type WorkerRpcContract,
  type WorkerRpcMethod,
} from '@shared/index';
import { SettingsStore } from '../src/main/settingsStore';
import { isInQuietHours, shouldPlaySound } from '../src/renderer/audio/soundManager';
import { computeItemUid, type BaseConnector } from '../src/worker/connectors/base';
import { ConnectorRegistry } from '../src/worker/connectors/registry';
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
    id: `ja_${seq}`,
    method,
    params,
  });
  if (!res.ok) {
    throw new Error(`RPC ${method} failed: ${res.error.message}`);
  }
  return res.result as WorkerRpcContract[M]['result'];
}

describe('Journal UX Closure & Pixel Audio Policy', () => {
  it('supports edition:retry on failed prints, task cancel/run-now/retry, and memory create/update/delete', async () => {
    let runNo = 0;
    const mockConnector: BaseConnector = {
      id: 'journal_mock',
      supportedDomains: ['*'],
      requiresApiKey: false,
      explore: async () => {
        runNo += 1;
        return ['Alpha', 'Beta', 'Gamma'].map((word, idx) => {
          const url = `https://example.com/journal/${runNo}/${word.toLowerCase()}`;
          return {
            uid: computeItemUid(url),
            sourcePlatform: 'MockPress',
            title: `${word} Journal Story R${runNo} N${idx + 1}`,
            canonicalUrl: url,
            fetchedAt: new Date().toISOString(),
            evidenceLevel: 'full_content' as const,
            rawText: `Detailed verified journal story ${word} for round ${runNo}.`,
            mediaUrls: [],
            tags: ['Tech'],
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
      // 1. Sample edition fails -> edition:retry re-emits edition.ready_to_render
      const sample = await invokeRpc(runtime, 'edition:sample', { themeId: 'classic_newspaper' });
      await invokeRpc(runtime, 'edition:mark-failed', {
        editionId: sample.id,
        errorMessage: 'Simulated jam',
      });
      const failedEd = await invokeRpc(runtime, 'edition:get', { editionId: sample.id });
      expect(failedEd?.status).toBe('failed');

      const renderBefore = events.filter((e) => e.type === 'edition.ready_to_render').length;
      const retried = await invokeRpc(runtime, 'edition:retry', { editionId: sample.id });
      expect(retried.status).toBe('rendering');
      expect(events.filter((e) => e.type === 'edition.ready_to_render').length).toBe(
        renderBefore + 1,
      );

      // 2. Delayed task (120m) stays pending -> cancel -> retry triggers immediate quick run
      const delayed = await invokeRpc(runtime, 'task:create', {
        topicSummary: '延时测试选题',
        topics: ['科技与开源'],
        durationMinutes: 120,
        issueType: 'newspaper',
        minItems: 3,
        maxItems: 5,
      });
      expect(delayed.status).toBe('pending');

      const cancelRes = await invokeRpc(runtime, 'task:cancel', { taskId: delayed.id });
      expect(cancelRes.cancelled).toBe(true);

      const tasksAfterCancel = await invokeRpc(runtime, 'task:list', undefined);
      expect(tasksAfterCancel.find((t) => t.id === delayed.id)?.status).toBe('cancelled');

      const retriedTask = await invokeRpc(runtime, 'task:retry', { taskId: delayed.id });
      expect(retriedTask.durationMinutes).toBeLessThanOrEqual(15);

      for (let i = 0; i < 40; i += 1) {
        if (events.filter((e) => e.type === 'edition.ready_to_render').length >= renderBefore + 2) {
          break;
        }
        await new Promise((r) => setTimeout(r, 20));
      }
      expect(events.filter((e) => e.type === 'edition.ready_to_render').length).toBe(
        renderBefore + 2,
      );

      // 3. Another delayed task -> task:run-now triggers it immediately
      const delayed2 = await invokeRpc(runtime, 'task:create', {
        topicSummary: '立即唤醒测试',
        topics: ['科技与开源'],
        durationMinutes: 120,
        issueType: 'magazine',
        minItems: 3,
        maxItems: 5,
      });
      const runNow = await invokeRpc(runtime, 'task:run-now', { taskId: delayed2.id });
      expect(runNow.triggered).toBe(true);

      for (let i = 0; i < 40; i += 1) {
        if (events.filter((e) => e.type === 'edition.ready_to_render').length >= renderBefore + 3) {
          break;
        }
        await new Promise((r) => setTimeout(r, 20));
      }
      expect(events.filter((e) => e.type === 'edition.ready_to_render').length).toBe(
        renderBefore + 3,
      );

      // 4. Manual memory create -> inline update -> soft delete
      const createdMem = await invokeRpc(runtime, 'memory:create', {
        category: 'negative',
        content: '少推：标题党软文',
      });
      expect(createdMem.category).toBe('negative');
      expect(createdMem.sourceRef).toBe('manual');

      const updatedMem = await invokeRpc(runtime, 'memory:update', {
        id: createdMem.id,
        category: 'goal',
        content: '近期专注 Rust 异步实践',
      });
      expect(updatedMem.category).toBe('goal');
      expect(updatedMem.content).toBe('近期专注 Rust 异步实践');

      const delMem = await invokeRpc(runtime, 'memory:delete', { id: createdMem.id });
      expect(delMem.deleted).toBe(true);
    } finally {
      await invokeRpc(runtime, 'worker:shutdown', undefined);
    }
  });

  it('evaluates overnight/daytime quiet hours, per-category audio toggles, and nested SettingsStore audio patches', () => {
    // Overnight window 23:00 -> 07:00
    expect(isInQuietHours(23, 23, 7)).toBe(true);
    expect(isInQuietHours(2, 23, 7)).toBe(true);
    expect(isInQuietHours(6, 23, 7)).toBe(true);
    expect(isInQuietHours(7, 23, 7)).toBe(false);
    expect(isInQuietHours(14, 23, 7)).toBe(false);

    // Daytime window 13:00 -> 15:00 & degenerate equal window
    expect(isInQuietHours(14, 13, 15)).toBe(true);
    expect(isInQuietHours(15, 13, 15)).toBe(false);
    expect(isInQuietHours(12, 12, 12)).toBe(false);

    const defaults = AudioSettingsSchema.parse({});
    expect(shouldPlaySound('deliver_bell', defaults, 10)).toBe(true);
    expect(shouldPlaySound('deliver_bell', defaults, 2)).toBe(false);
    expect(shouldPlaySound('deliver_bell', defaults, 2, true)).toBe(true);

    expect(shouldPlaySound('fish_splash', { ...defaults, enableActivitySounds: false }, 10)).toBe(
      false,
    );
    expect(shouldPlaySound('frog_croak', { ...defaults, enableAmbientCroak: false }, 10)).toBe(
      false,
    );
    expect(shouldPlaySound('bubble_open', { ...defaults, muted: true }, 10)).toBe(false);

    // SettingsStore merges partial audio patch without clobbering other fields
    const dir = mkdtempSync(join(tmpdir(), 'paperboy-audio-settings-'));
    tempDirs.push(dir);
    const store = new SettingsStore(join(dir, 'settings.json'), join(dir, 'Issues'));
    const updated1 = store.update({ audio: { volume: 0.7, quietStartHour: 22 } });
    expect(updated1.audio.volume).toBe(0.7);
    expect(updated1.audio.quietStartHour).toBe(22);
    expect(updated1.audio.enableUiSounds).toBe(true);

    const updated2 = store.update({ audio: { muted: true } });
    expect(updated2.audio.muted).toBe(true);
    expect(updated2.audio.volume).toBe(0.7);
    expect(updated2.audio.quietStartHour).toBe(22);
  });
});
