import { randomUUID } from 'node:crypto';
import {
  MessageChannelMain,
  utilityProcess,
  type MessagePortMain,
  type UtilityProcess,
} from 'electron';
import type {
  HostRpcResponse,
  WorkerEvent,
  WorkerPortMessage,
  WorkerRpcContract,
  WorkerRpcMethod,
  WorkerRpcRequest,
  EngineHealth,
} from '@shared/index';
import { processImageWithNativeImage } from './imageBridge';
import type { SecretStore } from './secretStore';
import type { SettingsStore } from './settingsStore';

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: NodeJS.Timeout;
}

export interface WorkerManagerOptions {
  workerEntryPath: string;
  appDataDir: string;
  assetsDir: string;
  appVersion: string;
  secretStore: SecretStore;
  settingsStore: SettingsStore;
  onEvent: (event: WorkerEvent) => void;
  onHealthChange?: (health: EngineHealth) => void;
  maxRestarts?: number;
  heartbeatIntervalMs?: number;
}

export class WorkerManager {
  private readonly options: WorkerManagerOptions;
  private readonly maxRestarts: number;
  private readonly heartbeatIntervalMs: number;

  private child: UtilityProcess | null = null;
  private port: MessagePortMain | null = null;
  private pendingCalls = new Map<string, PendingCall>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private restartTimer: NodeJS.Timeout | null = null;

  private shuttingDown = false;
  private status: EngineHealth['status'] = 'stopped';
  private workerRestarts = 0;
  private startedAt = 0;
  private lastError: string | undefined;
  private lastKnownHealth: EngineHealth;

  constructor(options: WorkerManagerOptions) {
    this.options = options;
    this.maxRestarts = options.maxRestarts ?? 3;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 15_000;
    this.lastKnownHealth = this.buildLocalHealth();
  }

  private buildLocalHealth(): EngineHealth {
    const settings = this.options.settingsStore.get();
    const secretStatus = this.options.secretStore.getStatus();
    return {
      ready: this.status === 'ready',
      status: this.status,
      pid: this.child?.pid ?? null,
      uptimeMs: this.startedAt > 0 ? Math.max(0, Date.now() - this.startedAt) : 0,
      personaId: settings.personaId,
      connectorCount: 0,
      workerRestarts: this.workerRestarts,
      hasLlmApiKey: secretStatus.hasLlmApiKey,
      version: this.options.appVersion,
      lastError: this.lastError,
    };
  }

  private notifyHealth(health: EngineHealth): void {
    this.lastKnownHealth = health;
    this.options.onHealthChange?.(health);
    this.options.onEvent({ type: 'engine.status', payload: health });
  }

  async start(): Promise<EngineHealth> {
    this.shuttingDown = false;
    this.clearTimers();
    this.status = 'starting';
    this.lastError = undefined;
    this.notifyHealth(this.buildLocalHealth());

    const child = utilityProcess.fork(this.options.workerEntryPath, [], {
      serviceName: 'paperboy-frog-worker',
      stdio: 'pipe',
      env: {
        ...process.env,
        APP_DATA_DIR: this.options.appDataDir,
        ASSETS_DIR: this.options.assetsDir,
        PAPERBOY_APP_VERSION: this.options.appVersion,
      },
    });

    this.child = child;
    this.startedAt = Date.now();

    child.stdout?.on('data', (chunk: Buffer) => {
      const line = chunk.toString('utf8').trim();
      if (line) console.log(`[worker] ${line}`);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const line = chunk.toString('utf8').trim();
      if (line) console.error(`[worker:err] ${line}`);
    });

    const { port1, port2 } = new MessageChannelMain();
    this.port = port1;

    port1.on('message', (event) => {
      this.handlePortMessage(event.data as WorkerPortMessage);
    });
    port1.start();

    child.on('exit', (code) => {
      this.handleWorkerExit(child, code);
    });

    // Transfer port2 to the utilityProcess worker
    child.postMessage({ type: 'worker:port' }, [port2]);

    try {
      await this.invoke('worker:ping', undefined, 8_000);
      await this.syncSecretsToWorker();
      const health = await this.invoke('engine:health', undefined, 5_000);
      this.status = 'ready';
      const mergedHealth: EngineHealth = {
        ...health,
        status: 'ready',
        workerRestarts: this.workerRestarts,
      };
      this.notifyHealth(mergedHealth);
      this.startHeartbeat();
      return mergedHealth;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.lastError = `Worker startup failed: ${message}`;
      this.status = 'error';
      const failedHealth = this.buildLocalHealth();
      this.notifyHealth(failedHealth);
      throw error;
    }
  }

  async syncSecretsToWorker(): Promise<void> {
    if (!this.child || !this.port) return;
    const secrets = this.options.secretStore.getDecryptedSecrets();
    const settings = this.options.settingsStore.get();
    await this.invoke('worker:sync-secrets', {
      llmApiKey: secrets.llmApiKey,
      searchApiKey: secrets.searchApiKey,
      settings,
    });
  }

  async getHealth(): Promise<EngineHealth> {
    if (this.status !== 'ready' || !this.port) {
      return this.buildLocalHealth();
    }
    try {
      const remote = await this.invoke('engine:health', undefined, 3_000);
      const merged: EngineHealth = {
        ...remote,
        status: 'ready',
        workerRestarts: this.workerRestarts,
      };
      this.lastKnownHealth = merged;
      return merged;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      return this.buildLocalHealth();
    }
  }

  getLastKnownHealth(): EngineHealth {
    return this.lastKnownHealth;
  }

  async restart(): Promise<EngineHealth> {
    await this.shutdown();
    this.workerRestarts = 0;
    return this.start();
  }

  invoke<M extends WorkerRpcMethod>(
    method: M,
    params: WorkerRpcContract[M]['params'],
    timeoutMs = 10_000,
  ): Promise<WorkerRpcContract[M]['result']> {
    if (!this.port || !this.child) {
      return Promise.reject(new Error(`Worker is not running (status=${this.status})`));
    }

    const id = randomUUID();
    const request: WorkerRpcRequest<M> = {
      kind: 'rpc:request',
      id,
      method,
      params,
    };

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingCalls.delete(id);
        reject(new Error(`Worker RPC "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pendingCalls.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });

      try {
        this.port!.postMessage(request);
      } catch (err) {
        clearTimeout(timer);
        this.pendingCalls.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    this.clearTimers();

    const activeChild = this.child;
    if (!activeChild) {
      this.status = 'stopped';
      this.notifyHealth(this.buildLocalHealth());
      return;
    }

    const exitPromise = new Promise<void>((resolve) => {
      activeChild.once('exit', () => resolve());
    });

    if (this.port) {
      try {
        await this.invoke('worker:shutdown', undefined, 2_500);
      } catch {
        // Fallback to force termination below
      }
    }

    const exitedGracefully = await Promise.race([
      exitPromise.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2_000)),
    ]);

    if (!exitedGracefully) {
      try {
        activeChild.kill();
      } catch {
        // Ignore if already exited
      }
    }

    this.cleanupTransport('Worker shut down');
    this.child = null;
    this.status = 'stopped';
    this.notifyHealth(this.buildLocalHealth());
  }

  private handlePortMessage(message: WorkerPortMessage | undefined): void {
    if (!message || typeof message !== 'object') return;

    if (message.kind === 'rpc:response') {
      const pending = this.pendingCalls.get(message.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pendingCalls.delete(message.id);
      if (message.ok) {
        pending.resolve(message.result);
      } else {
        pending.reject(new Error(`[${message.error.code}] ${message.error.message}`));
      }
      return;
    }

    if (message.kind === 'worker:event') {
      this.options.onEvent(message.event);
      return;
    }

    if (message.kind === 'host:request') {
      if (message.method === 'host:process-image') {
        const result = processImageWithNativeImage(message.params);
        const response: HostRpcResponse = {
          kind: 'host:response',
          id: message.id,
          ok: true,
          result,
        };
        try {
          this.port?.postMessage(response);
        } catch {
          // ignore if port closed during shutdown
        }
      }
    }
  }

  private handleWorkerExit(exitedChild: UtilityProcess, code: number): void {
    if (this.child !== exitedChild) return;

    this.clearTimers();
    this.cleanupTransport(`Worker exited with code ${code}`);
    this.child = null;

    if (this.shuttingDown) {
      this.status = 'stopped';
      this.notifyHealth(this.buildLocalHealth());
      return;
    }

    this.lastError = `Worker exited unexpectedly (code ${code})`;
    if (this.workerRestarts >= this.maxRestarts) {
      this.status = 'error';
      this.notifyHealth(this.buildLocalHealth());
      return;
    }

    this.workerRestarts += 1;
    this.status = 'restarting';
    this.notifyHealth(this.buildLocalHealth());

    const backoffMs = 1_000 * 2 ** (this.workerRestarts - 1);
    this.restartTimer = setTimeout(() => {
      void this.start().catch((err) => {
        console.error('[workerManager] Auto-restart failed:', err);
      });
    }, backoffMs);
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (this.status !== 'ready') return;
      void this.invoke('worker:ping', undefined, 4_000).catch((err) => {
        console.error('[workerManager] Heartbeat failed:', err);
        this.lastError = err instanceof Error ? err.message : String(err);
      });
    }, this.heartbeatIntervalMs);
  }

  private cleanupTransport(reason: string): void {
    for (const [, pending] of this.pendingCalls) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    }
    this.pendingCalls.clear();

    if (this.port) {
      try {
        this.port.close();
      } catch {
        // Ignore close errors
      }
      this.port = null;
    }
  }

  private clearTimers(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }
}
