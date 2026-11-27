import { describe, expect, it, vi } from 'vitest';
import { AppSettingsSchema, type WorkerEvent } from '@shared/types';
import { WorkerRuntime } from '../src/worker/runtime';

describe('WorkerRuntime RPC & lifecycle', () => {
  it('handles ping, secret sync (without leaking secret), feedback, and graceful shutdown', async () => {
    const events: WorkerEvent[] = [];
    const onShutdownRequested = vi.fn();

    const runtime = new WorkerRuntime({
      appDataDir: '/tmp/paperboy-test',
      assetsDir: '/tmp/paperboy-assets',
      version: '0.1.0-test',
      dbPath: ':memory:',
      enableScheduler: false,
      emitEvent: (ev) => events.push(ev),
      onShutdownRequested,
    });

    const pingRes = await runtime.handleRequest({
      kind: 'rpc:request',
      id: 'req-1',
      method: 'worker:ping',
      params: undefined,
    });
    expect(pingRes.ok).toBe(true);
    if (pingRes.ok) {
      expect(pingRes.result).toMatchObject({ ok: true, pid: process.pid });
    }

    const secretKey = 'sk-live-do-not-expose';
    const syncRes = await runtime.handleRequest({
      kind: 'rpc:request',
      id: 'req-2',
      method: 'worker:sync-secrets',
      params: {
        llmApiKey: secretKey,
        searchApiKey: null,
        settings: AppSettingsSchema.parse({ personaId: 'gentle_traveler' }),
      },
    });
    expect(syncRes.ok).toBe(true);
    expect(runtime.getInMemorySecrets().llmApiKey).toBe(secretKey);

    // Health response reports presence flag, never the raw API key
    const healthRes = await runtime.handleRequest({
      kind: 'rpc:request',
      id: 'req-3',
      method: 'engine:health',
      params: undefined,
    });
    expect(healthRes.ok).toBe(true);
    expect(JSON.stringify(healthRes)).not.toContain(secretKey);
    if (healthRes.ok) {
      expect(healthRes.result).toMatchObject({
        ready: true,
        hasLlmApiKey: true,
        personaId: 'gentle_traveler',
      });
    }

    // Feedback RPC returns persona reaction
    const fbRes = await runtime.handleRequest({
      kind: 'rpc:request',
      id: 'req-4',
      method: 'feedback:submit',
      params: {
        edition: 'ed012',
        item: 'item01',
        vote: 'up',
        source: 'protocol',
      },
    });
    expect(fbRes.ok).toBe(true);
    if (fbRes.ok) {
      expect(fbRes.result).toMatchObject({
        recorded: true,
        reaction: 'happy_hop',
      });
    }

    // Shutdown clears in-memory secrets and notifies host
    const shutdownRes = await runtime.handleRequest({
      kind: 'rpc:request',
      id: 'req-5',
      method: 'worker:shutdown',
      params: undefined,
    });
    expect(shutdownRes.ok).toBe(true);
    expect(runtime.isShuttingDown()).toBe(true);
    expect(runtime.getInMemorySecrets().llmApiKey).toBeNull();
    expect(onShutdownRequested).toHaveBeenCalledTimes(1);
    expect(events.some((ev) => ev.type === 'engine.status')).toBe(true);
  });
});
