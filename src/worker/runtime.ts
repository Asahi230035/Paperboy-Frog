import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { desc, eq, inArray } from 'drizzle-orm';
import {
  AppSettingsSchema,
  EditionPlanSchema,
  type AppSettings,
  type EditionSummary,
  type EngineHealth,
  type WorkerEvent,
  type WorkerRpcContract,
  type WorkerRpcMethod,
  type WorkerRpcRequest,
  type WorkerRpcResponse,
} from '@shared/index';
import { ConnectorRegistry } from './connectors/registry';
import { FrogChatAgent } from './agent/chatAgent';
import { openDatabase, type DatabaseHandle } from './db/client';
import { editions, exploreTasks, userProfile } from './db/schema';
import { DialogueManager } from './dialogue/dialogueManager';
import { ExplorerAgent } from './explorer/explorerAgent';
import { UnifiedLlmClient } from './llm/client';
import type { ImageTransformFn } from './media/imageProcessor';
import { MemoryService } from './memory/memoryService';
import { PersonaManager } from './persona/loader';
import {
  createSampleAnimeZinePlan,
  createSampleNewspaperPlan,
  createSampleZinePlan,
  renderEditionHtml,
} from './publisher';
import { TaskScheduler } from './scheduler/taskScheduler';

export interface WorkerRuntimeOptions {
  appDataDir: string;
  assetsDir: string;
  version: string;
  emitEvent: (event: WorkerEvent) => void;
  onShutdownRequested?: () => void;
  /** Optional override (e.g. ':memory:' for unit tests) */
  dbPath?: string;
  connectorRegistry?: ConnectorRegistry;
  enableScheduler?: boolean;
  enableWebEnrichment?: boolean;
  transformImage?: ImageTransformFn;
}

interface RuntimeSecrets {
  llmApiKey: string | null;
  searchApiKey: string | null;
}

/**
 * Core RPC dispatcher running inside the Electron utilityProcess.
 * Integrates SQLite persistence, persona loader, dialogue FSM, memory service,
 * dual-engine open connectors, autonomous explorer, and flexible task scheduler.
 */
export class WorkerRuntime {
  private readonly options: WorkerRuntimeOptions;
  private readonly startedAt = Date.now();
  private readonly dbHandle: DatabaseHandle;
  private readonly personaManager: PersonaManager;
  private readonly memoryService: MemoryService;
  private readonly dialogueManager: DialogueManager;
  private readonly chatAgent: FrogChatAgent;
  private readonly connectorRegistry: ConnectorRegistry;
  private readonly explorerAgent: ExplorerAgent;
  private readonly taskScheduler: TaskScheduler;
  private readonly recoveryPromise: Promise<void>;

  private settings: AppSettings = AppSettingsSchema.parse({});
  private secrets: RuntimeSecrets = { llmApiKey: null, searchApiKey: null };
  private shuttingDown = false;

  constructor(options: WorkerRuntimeOptions) {
    this.options = options;
    const resolvedDbPath = options.dbPath ?? join(options.appDataDir, 'data.db');
    this.dbHandle = openDatabase(resolvedDbPath);
    this.personaManager = new PersonaManager(
      options.assetsDir,
      join(options.appDataDir, 'personas'),
    );
    this.memoryService = new MemoryService(this.dbHandle.db);
    this.dialogueManager = new DialogueManager();
    this.connectorRegistry =
      options.connectorRegistry ?? ConnectorRegistry.createDefaultPublicRegistry();

    this.explorerAgent = new ExplorerAgent({
      db: this.dbHandle.db,
      assetsDir: options.assetsDir,
      registry: this.connectorRegistry,
      memoryService: this.memoryService,
      personaManager: this.personaManager,
      getRuntimeConfig: () => ({
        settings: this.settings,
        llmApiKey: this.secrets.llmApiKey,
        searchApiKey: this.secrets.searchApiKey,
      }),
      emitEvent: options.emitEvent,
      enableWebEnrichment: options.enableWebEnrichment,
      transformImage: options.transformImage,
    });

    this.taskScheduler = new TaskScheduler(this.dbHandle.db, this.explorerAgent, options.emitEvent);

    this.chatAgent = new FrogChatAgent({
      dialogueManager: this.dialogueManager,
      memoryService: this.memoryService,
      personaManager: this.personaManager,
      connectorRegistry: this.connectorRegistry,
      listRecentEditions: () => this.listEditionSummaries(),
      listRecentTasks: () => this.taskScheduler.listTasks(),
      launchEditorialTask: async (spec) => {
        await this.memoryService.captureTopicPreferences(spec.topics);
        return this.taskScheduler.createTask(spec, true);
      },
    });
    this.recoveryPromise = this.recoverInterruptedWork().catch(() => undefined);
    if (options.enableScheduler !== false) {
      void this.recoveryPromise.then(() => {
        if (!this.shuttingDown) {
          this.taskScheduler.start();
        }
      });
    }
  }

  getInMemorySecrets(): Readonly<RuntimeSecrets> {
    return this.secrets;
  }

  getSettings(): AppSettings {
    return this.settings;
  }

  isShuttingDown(): boolean {
    return this.shuttingDown;
  }

  getDatabaseHandle(): DatabaseHandle {
    return this.dbHandle;
  }

  async handleRequest(request: WorkerRpcRequest): Promise<WorkerRpcResponse> {
    try {
      await this.recoveryPromise;
      const result = await this.dispatch(request.method, request.params);
      return {
        kind: 'rpc:response',
        id: request.id,
        ok: true,
        result,
      };
    } catch (error) {
      const code = error instanceof RpcError ? error.code : 'WORKER_INTERNAL_ERROR';
      const message = error instanceof Error ? error.message : String(error);
      return {
        kind: 'rpc:response',
        id: request.id,
        ok: false,
        error: { code, message },
      };
    }
  }

  private async dispatch<M extends WorkerRpcMethod>(
    method: M,
    params: WorkerRpcContract[M]['params'],
  ): Promise<WorkerRpcContract[M]['result']> {
    switch (method) {
      case 'worker:ping': {
        return {
          ok: true,
          pid: process.pid,
          uptimeMs: Math.max(0, Date.now() - this.startedAt),
        } as WorkerRpcContract[M]['result'];
      }

      case 'worker:sync-secrets': {
        const payload = params as WorkerRpcContract['worker:sync-secrets']['params'];
        this.secrets = {
          llmApiKey: payload.llmApiKey,
          searchApiKey: payload.searchApiKey,
        };
        this.settings = AppSettingsSchema.parse(payload.settings);
        await this.syncProfileRow();

        const result: WorkerRpcContract['worker:sync-secrets']['result'] = {
          synced: true,
          hasLlmApiKey: Boolean(this.secrets.llmApiKey),
        };
        this.options.emitEvent({
          type: 'engine.status',
          payload: this.buildHealth(),
        });
        this.options.emitEvent({
          type: 'settings.changed',
          payload: this.settings,
        });
        this.options.emitEvent({
          type: 'persona.changed',
          payload: this.personaManager.loadSummary(this.settings.personaId),
        });
        return result as WorkerRpcContract[M]['result'];
      }

      case 'worker:shutdown': {
        this.shuttingDown = true;
        this.taskScheduler.stop();
        this.secrets = { llmApiKey: null, searchApiKey: null };
        this.dbHandle.close();
        this.options.onShutdownRequested?.();
        return { ok: true } as WorkerRpcContract[M]['result'];
      }

      case 'engine:health': {
        return this.buildHealth() as WorkerRpcContract[M]['result'];
      }

      case 'llm:test': {
        const client = new UnifiedLlmClient(this.settings.llm, this.secrets.llmApiKey);
        return (await client.testConnection()) as WorkerRpcContract[M]['result'];
      }

      case 'chat:turn': {
        const input = params as WorkerRpcContract['chat:turn']['params'];
        const persona = this.personaManager.load(this.settings.personaId);
        const llmClient = new UnifiedLlmClient(this.settings.llm, this.secrets.llmApiKey);
        const output = await this.chatAgent.handleTurn(
          input,
          persona,
          llmClient,
          this.settings.outputLanguage,
        );
        return output as WorkerRpcContract[M]['result'];
      }

      case 'chat:reset': {
        const input = params as WorkerRpcContract['chat:reset']['params'];
        this.chatAgent.resetSession(input.sessionId);
        return { reset: true } as WorkerRpcContract[M]['result'];
      }

      case 'task:list': {
        return (await this.taskScheduler.listTasks()) as WorkerRpcContract[M]['result'];
      }

      case 'task:create': {
        const input = params as WorkerRpcContract['task:create']['params'];
        await this.memoryService.captureTopicPreferences(input.topics);
        return (await this.taskScheduler.createTask(input, true)) as WorkerRpcContract[M]['result'];
      }

      case 'task:cancel': {
        const input = params as WorkerRpcContract['task:cancel']['params'];
        const cancelled = await this.taskScheduler.cancelTask(input.taskId);
        return { cancelled } as WorkerRpcContract[M]['result'];
      }

      case 'task:run-now': {
        const input = params as WorkerRpcContract['task:run-now']['params'];
        const triggered = await this.taskScheduler.runTaskNow(input.taskId);
        return { triggered } as WorkerRpcContract[M]['result'];
      }

      case 'task:retry': {
        const input = params as WorkerRpcContract['task:retry']['params'];
        return (await this.taskScheduler.retryTask(input.taskId)) as WorkerRpcContract[M]['result'];
      }

      case 'edition:list': {
        const list = await this.listEditionSummaries();
        return list as WorkerRpcContract[M]['result'];
      }

      case 'edition:get': {
        const input = params as WorkerRpcContract['edition:get']['params'];
        const found = await this.dbHandle.db
          .select()
          .from(editions)
          .where(eq(editions.id, input.editionId))
          .limit(1);
        const row = found[0];
        if (!row) {
          return null as WorkerRpcContract[M]['result'];
        }
        const summary: EditionSummary = {
          id: row.id,
          issueNo: row.issueNo,
          issueType: row.issueType as EditionSummary['issueType'],
          themeId: row.themeId,
          title: row.title,
          status: row.status as EditionSummary['status'],
          pdfPath: row.pdfPath,
          createdAt: row.createdAt,
        };
        return summary as WorkerRpcContract[M]['result'];
      }

      case 'edition:pending': {
        const rows = await this.dbHandle.db
          .select()
          .from(editions)
          .where(eq(editions.status, 'ready_to_claim'))
          .orderBy(desc(editions.createdAt));

        const list: EditionSummary[] = rows.map((row) => ({
          id: row.id,
          issueNo: row.issueNo,
          issueType: row.issueType as EditionSummary['issueType'],
          themeId: row.themeId,
          title: row.title,
          status: row.status as EditionSummary['status'],
          pdfPath: row.pdfPath,
          createdAt: row.createdAt,
        }));
        return list as WorkerRpcContract[M]['result'];
      }

      case 'edition:sample': {
        const input = params as WorkerRpcContract['edition:sample']['params'];
        const latest = await this.dbHandle.db
          .select({ issueNo: editions.issueNo })
          .from(editions)
          .orderBy(desc(editions.issueNo))
          .limit(1);
        const nextIssueNo = (latest[0]?.issueNo ?? 0) + 1;
        const editionId = `ed_sample_${randomUUID().slice(0, 8)}`;

        const basePlan =
          input.themeId === 'anime_zine'
            ? createSampleAnimeZinePlan(this.options.assetsDir)
            : input.themeId === 'frog_zine'
              ? createSampleZinePlan(this.options.assetsDir)
              : createSampleNewspaperPlan(this.options.assetsDir);

        const plan = {
          ...basePlan,
          editionId,
          issueNo: nextIssueNo,
          publishedDate: new Date().toISOString().slice(0, 10),
        };

        const html = renderEditionHtml(plan, this.options.assetsDir);
        const now = new Date().toISOString();

        await this.dbHandle.db.insert(editions).values({
          id: editionId,
          issueNo: plan.issueNo,
          taskId: null,
          issueType: plan.issueType,
          themeId: plan.themeId,
          title: plan.title,
          planJson: JSON.stringify(plan),
          htmlPath: null,
          pdfPath: null,
          qaReportJson: null,
          status: 'rendering',
          createdAt: now,
          claimedAt: null,
        });

        this.options.emitEvent({
          type: 'edition.ready_to_render',
          payload: {
            editionId,
            issueNo: plan.issueNo,
            issueType: plan.issueType,
            themeId: plan.themeId,
            title: plan.title,
            html,
          },
        });

        const summary: EditionSummary = {
          id: editionId,
          issueNo: plan.issueNo,
          issueType: plan.issueType,
          themeId: plan.themeId,
          title: plan.title,
          status: 'rendering',
          pdfPath: null,
          createdAt: now,
        };
        return summary as WorkerRpcContract[M]['result'];
      }

      case 'edition:mark-rendered': {
        const input = params as WorkerRpcContract['edition:mark-rendered']['params'];
        const found = await this.dbHandle.db
          .select()
          .from(editions)
          .where(eq(editions.id, input.editionId));
        const row = found[0];
        if (!row) {
          throw new RpcError('NOT_FOUND', `Edition not found: ${input.editionId}`);
        }

        await this.dbHandle.db
          .update(editions)
          .set({
            status: 'ready_to_claim',
            pdfPath: input.pdfPath,
            qaReportJson: input.qaReportJson,
          })
          .where(eq(editions.id, input.editionId));

        const summary: EditionSummary = {
          id: row.id,
          issueNo: row.issueNo,
          issueType: row.issueType as EditionSummary['issueType'],
          themeId: row.themeId,
          title: row.title,
          status: 'ready_to_claim',
          pdfPath: input.pdfPath,
          createdAt: row.createdAt,
        };
        return summary as WorkerRpcContract[M]['result'];
      }

      case 'edition:mark-failed': {
        const input = params as WorkerRpcContract['edition:mark-failed']['params'];
        await this.dbHandle.db
          .update(editions)
          .set({
            status: 'failed',
            qaReportJson: JSON.stringify({ error: input.errorMessage }),
          })
          .where(eq(editions.id, input.editionId));
        return { updated: true } as WorkerRpcContract[M]['result'];
      }

      case 'edition:claim': {
        const input = params as WorkerRpcContract['edition:claim']['params'];
        const found = await this.dbHandle.db
          .select()
          .from(editions)
          .where(eq(editions.id, input.editionId));
        const row = found[0];
        if (!row) {
          throw new RpcError('NOT_FOUND', `Edition not found: ${input.editionId}`);
        }

        const deliveredPath = input.deliveredPath ?? row.pdfPath ?? '';
        await this.dbHandle.db
          .update(editions)
          .set({
            status: 'claimed',
            pdfPath: deliveredPath,
            claimedAt: new Date().toISOString(),
          })
          .where(eq(editions.id, input.editionId));

        return {
          editionId: row.id,
          deliveredPath,
          opened: false,
        } as WorkerRpcContract[M]['result'];
      }

      case 'edition:retry': {
        const input = params as WorkerRpcContract['edition:retry']['params'];
        const found = await this.dbHandle.db
          .select()
          .from(editions)
          .where(eq(editions.id, input.editionId))
          .limit(1);
        const row = found[0];
        if (!row) {
          throw new RpcError('NOT_FOUND', `找不到对应期数：${input.editionId}`);
        }

        let parsedPlan;
        try {
          parsedPlan = EditionPlanSchema.parse(JSON.parse(row.planJson));
        } catch {
          throw new RpcError('INVALID_PLAN', '该期原始排版方案已损坏或不完整，无法直接重新印刷。');
        }

        const html = renderEditionHtml(parsedPlan, this.options.assetsDir);
        await this.dbHandle.db
          .update(editions)
          .set({
            status: 'rendering',
            qaReportJson: null,
          })
          .where(eq(editions.id, row.id));

        this.options.emitEvent({
          type: 'edition.ready_to_render',
          payload: {
            editionId: row.id,
            issueNo: parsedPlan.issueNo,
            issueType: parsedPlan.issueType,
            themeId: parsedPlan.themeId,
            title: parsedPlan.title,
            html,
          },
        });

        const summary: EditionSummary = {
          id: row.id,
          issueNo: parsedPlan.issueNo,
          issueType: parsedPlan.issueType,
          themeId: parsedPlan.themeId,
          title: parsedPlan.title,
          status: 'rendering',
          pdfPath: row.pdfPath,
          createdAt: row.createdAt,
        };
        return summary as WorkerRpcContract[M]['result'];
      }

      case 'feedback:submit': {
        const input = params as WorkerRpcContract['feedback:submit']['params'];
        const persona = this.personaManager.load(this.settings.personaId);
        return (await this.memoryService.recordFeedback(
          input,
          persona,
        )) as WorkerRpcContract[M]['result'];
      }

      case 'memory:list': {
        return (await this.memoryService.listActive()) as WorkerRpcContract[M]['result'];
      }

      case 'memory:create': {
        const input = params as WorkerRpcContract['memory:create']['params'];
        return (await this.memoryService.add(
          input.category,
          input.content,
          0.95,
          'manual',
        )) as WorkerRpcContract[M]['result'];
      }

      case 'memory:update': {
        const input = params as WorkerRpcContract['memory:update']['params'];
        return (await this.memoryService.update(input)) as WorkerRpcContract[M]['result'];
      }

      case 'memory:delete': {
        const input = params as WorkerRpcContract['memory:delete']['params'];
        const deleted = await this.memoryService.softDelete(input.id);
        return { deleted } as WorkerRpcContract[M]['result'];
      }

      case 'persona:list': {
        return this.personaManager.listSummaries() as WorkerRpcContract[M]['result'];
      }

      case 'persona:get-active': {
        return this.personaManager.loadSummary(
          this.settings.personaId,
        ) as WorkerRpcContract[M]['result'];
      }

      case 'persona:save-custom': {
        const input = params as WorkerRpcContract['persona:save-custom']['params'];
        const saved = this.personaManager.saveCustomYaml(input.yamlText);
        if (this.settings.personaId === saved.id) {
          this.options.emitEvent({
            type: 'persona.changed',
            payload: saved,
          });
        }
        return saved as WorkerRpcContract[M]['result'];
      }

      case 'persona:delete-custom': {
        const input = params as WorkerRpcContract['persona:delete-custom']['params'];
        const deleted = this.personaManager.deleteCustom(input.id);
        if (deleted && this.settings.personaId === input.id) {
          this.settings = { ...this.settings, personaId: 'gentle_traveler' };
          await this.syncProfileRow();
          this.options.emitEvent({
            type: 'persona.changed',
            payload: this.personaManager.loadSummary('gentle_traveler'),
          });
        }
        return {
          deleted,
          activePersonaId: this.settings.personaId,
        } as WorkerRpcContract[M]['result'];
      }

      default: {
        throw new RpcError('UNKNOWN_METHOD', `Unsupported worker RPC method: ${String(method)}`);
      }
    }
  }

  private async listEditionSummaries(): Promise<EditionSummary[]> {
    const rows = await this.dbHandle.db
      .select()
      .from(editions)
      .orderBy(desc(editions.createdAt))
      .limit(30);

    return rows.map((row) => ({
      id: row.id,
      issueNo: row.issueNo,
      issueType: row.issueType as EditionSummary['issueType'],
      themeId: row.themeId,
      title: row.title,
      status: row.status as EditionSummary['status'],
      pdfPath: row.pdfPath,
      createdAt: row.createdAt,
    }));
  }

  private async recoverInterruptedWork(): Promise<void> {
    await this.dbHandle.db
      .update(exploreTasks)
      .set({ status: 'failed' })
      .where(inArray(exploreTasks.status, ['exploring', 'curating']));
    await this.dbHandle.db
      .update(editions)
      .set({ status: 'failed' })
      .where(eq(editions.status, 'rendering'));
  }

  private async syncProfileRow(): Promise<void> {
    const now = new Date().toISOString();
    await this.dbHandle.db
      .insert(userProfile)
      .values({
        id: 'default',
        personaId: this.settings.personaId,
        deliveryDir: this.settings.deliveryDir,
        autoOpenPdf: this.settings.autoOpenPdf,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userProfile.id,
        set: {
          personaId: this.settings.personaId,
          deliveryDir: this.settings.deliveryDir,
          autoOpenPdf: this.settings.autoOpenPdf,
          updatedAt: now,
        },
      });
  }

  private buildHealth(): EngineHealth {
    return {
      ready: !this.shuttingDown,
      status: this.shuttingDown ? 'stopped' : 'ready',
      pid: process.pid,
      uptimeMs: Math.max(0, Date.now() - this.startedAt),
      personaId: this.settings.personaId,
      connectorCount: this.connectorRegistry.count(),
      workerRestarts: 0,
      hasLlmApiKey: Boolean(this.secrets.llmApiKey),
      version: this.options.version,
    };
  }
}

export class RpcError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
  }
}
