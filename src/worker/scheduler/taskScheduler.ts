import { randomUUID } from 'node:crypto';
import { asc, desc, eq } from 'drizzle-orm';
import {
  ExploreTaskCreateSchema,
  type ExploreTask,
  type ExploreTaskCreate,
  type WorkerEvent,
} from '@shared/types';
import type { PaperboyDb } from '../db/client';
import { exploreTasks } from '../db/schema';
import type { ExplorerAgent } from '../explorer/explorerAgent';

/**
 * Flexible time-window task scheduler with FIFO draining & local sleep/wake catch-up compensation.
 */
export class TaskScheduler {
  private readonly db: PaperboyDb;
  private readonly explorer: ExplorerAgent;
  private readonly emitEvent?: (event: WorkerEvent) => void;
  private pollTimer: NodeJS.Timeout | null = null;
  private runningTaskId: string | null = null;
  private cancelledTaskIds = new Set<string>();
  private stopped = false;

  constructor(db: PaperboyDb, explorer: ExplorerAgent, emitEvent?: (event: WorkerEvent) => void) {
    this.db = db;
    this.explorer = explorer;
    this.emitEvent = emitEvent;
  }

  start(pollIntervalMs = 30_000): void {
    this.stopped = false;
    if (this.pollTimer) return;
    // Immediately check for overdue tasks missed during OS sleep/shutdown
    void this.checkDueTasks();
    this.pollTimer = setInterval(() => {
      void this.checkDueTasks();
    }, pollIntervalMs);
  }

  stop(): void {
    this.stopped = true;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async listTasks(): Promise<ExploreTask[]> {
    const rows = await this.db
      .select()
      .from(exploreTasks)
      .orderBy(desc(exploreTasks.createdAt))
      .limit(20);

    return rows.map((row) => {
      let issueType: ExploreTask['issueType'] = 'auto';
      try {
        const spec = JSON.parse(row.specJson) as Partial<ExploreTaskCreate>;
        if (spec.issueType) issueType = spec.issueType;
      } catch {
        // default auto
      }
      return {
        id: row.id,
        topicSummary: row.topicSummary,
        durationMinutes: row.durationMinutes,
        recurrence: row.recurrence,
        issueType,
        status: row.status as ExploreTask['status'],
        createdAt: row.createdAt,
        scheduledDueAt: row.scheduledDueAt,
      };
    });
  }

  async createTask(
    spec: ExploreTaskCreate,
    triggerImmediatelyIfQuick = true,
  ): Promise<ExploreTask> {
    const id = `task_${randomUUID().slice(0, 10)}`;
    const now = new Date();
    // Quick tasks (<= 15m) start exploring right away; longer windows schedule their target due time
    const dueAt =
      spec.durationMinutes <= 15 ? now : new Date(now.getTime() + spec.durationMinutes * 60_000);

    await this.db.insert(exploreTasks).values({
      id,
      topicSummary: spec.topicSummary,
      specJson: JSON.stringify(spec),
      durationMinutes: spec.durationMinutes,
      recurrence: spec.recurrence ?? null,
      status: 'pending',
      tokenBudget: 64_000,
      tokensUsed: 0,
      scheduledDueAt: dueAt.toISOString(),
      createdAt: now.toISOString(),
    });

    if (triggerImmediatelyIfQuick && spec.durationMinutes <= 15 && !this.stopped) {
      void this.executeById(id, spec, spec.recurrence ?? null);
    }

    return {
      id,
      topicSummary: spec.topicSummary,
      durationMinutes: spec.durationMinutes,
      recurrence: spec.recurrence ?? null,
      issueType: spec.issueType,
      status: 'pending',
      createdAt: now.toISOString(),
      scheduledDueAt: dueAt.toISOString(),
    };
  }

  async cancelTask(taskId: string): Promise<boolean> {
    const found = await this.db
      .select()
      .from(exploreTasks)
      .where(eq(exploreTasks.id, taskId))
      .limit(1);
    const row = found[0];
    if (!row) return false;
    if (row.status === 'completed' || row.status === 'cancelled') {
      return false;
    }

    this.cancelledTaskIds.add(taskId);
    await this.db
      .update(exploreTasks)
      .set({ status: 'cancelled' })
      .where(eq(exploreTasks.id, taskId));

    if (this.runningTaskId === taskId) {
      this.emitEvent?.({
        type: 'task.progress',
        payload: {
          taskId,
          stage: 'failed',
          percent: 100,
          message: '任务已由用户手动中止。',
        },
      });
    }
    return true;
  }

  async runTaskNow(taskId: string): Promise<boolean> {
    const found = await this.db
      .select()
      .from(exploreTasks)
      .where(eq(exploreTasks.id, taskId))
      .limit(1);
    const row = found[0];
    if (!row || row.status !== 'pending') return false;

    const nowIso = new Date().toISOString();
    await this.db
      .update(exploreTasks)
      .set({ scheduledDueAt: nowIso })
      .where(eq(exploreTasks.id, taskId));

    if (!this.stopped && !this.runningTaskId) {
      const spec = ExploreTaskCreateSchema.parse(JSON.parse(row.specJson));
      void this.executeById(row.id, spec, row.recurrence);
    }
    return true;
  }

  async retryTask(taskId: string): Promise<ExploreTask> {
    const found = await this.db
      .select()
      .from(exploreTasks)
      .where(eq(exploreTasks.id, taskId))
      .limit(1);
    const row = found[0];
    if (!row) {
      throw new Error(`找不到任务：${taskId}`);
    }

    const parsed = ExploreTaskCreateSchema.safeParse(JSON.parse(row.specJson));
    if (!parsed.success) {
      throw new Error('该任务的历史配置已损坏，无法直接重跑，请重新向小青蛙派单。');
    }

    return this.createTask(
      {
        ...parsed.data,
        durationMinutes: Math.min(parsed.data.durationMinutes, 15),
      },
      true,
    );
  }

  /**
   * Checks for any pending tasks whose scheduledDueAt has passed (including after OS sleep/reboot),
   * executing them in FIFO order so earlier tasks are never starved.
   */
  async checkDueTasks(): Promise<number> {
    if (this.stopped || this.runningTaskId) return 0;

    const pending = await this.db
      .select()
      .from(exploreTasks)
      .where(eq(exploreTasks.status, 'pending'))
      .orderBy(asc(exploreTasks.createdAt));

    const nowMs = Date.now();
    let triggered = 0;

    for (const row of pending) {
      const dueMs = row.scheduledDueAt ? Date.parse(row.scheduledDueAt) : 0;
      if (Number.isNaN(dueMs) || dueMs <= nowMs) {
        try {
          const spec = JSON.parse(row.specJson) as ExploreTaskCreate;
          await this.executeById(row.id, spec, row.recurrence);
          triggered += 1;
        } catch (error) {
          console.error(`[scheduler] Task ${row.id} failed:`, error);
          await this.db
            .update(exploreTasks)
            .set({ status: 'failed' })
            .where(eq(exploreTasks.id, row.id));
        }
        break;
      }
    }

    return triggered;
  }

  private async executeById(
    taskId: string,
    spec: ExploreTaskCreate,
    recurrence: string | null = null,
  ): Promise<void> {
    if (this.stopped || this.runningTaskId) return;
    this.runningTaskId = taskId;
    let succeeded = false;
    try {
      await this.explorer.runTask(taskId, spec);
      if (this.cancelledTaskIds.has(taskId)) {
        await this.db
          .update(exploreTasks)
          .set({ status: 'cancelled' })
          .where(eq(exploreTasks.id, taskId));
      } else {
        succeeded = true;
      }
    } catch (error) {
      console.error(`[scheduler] Explorer run failed for ${taskId}:`, error);
      await this.db
        .update(exploreTasks)
        .set({ status: 'failed' })
        .where(eq(exploreTasks.id, taskId));
      this.emitEvent?.({
        type: 'task.progress',
        payload: {
          taskId,
          stage: 'failed',
          percent: 100,
          message: '探索过程遇到网络或模型异常，已安全中止。',
        },
      });
      this.emitEvent?.({
        type: 'pet.react',
        payload: {
          action: 'take_note',
          miniBubbleText: '呱…刚刚路上信号断了，任务先收进报袋，稍后再试试吧。',
          durationMs: 4200,
        },
      });
    } finally {
      this.cancelledTaskIds.delete(taskId);
      this.runningTaskId = null;
    }

    // If recurring daily, schedule the next cycle automatically after completion
    if (succeeded && recurrence === 'daily' && !this.stopped) {
      await this.createTask({ ...spec, durationMinutes: 1440, recurrence: 'daily' }, false).catch(
        (err) => {
          console.error(`[scheduler] Failed to schedule next daily cycle for ${taskId}:`, err);
        },
      );
    }

    // Immediately drain any other due pending tasks without waiting for the next poll interval
    if (!this.stopped) {
      queueMicrotask(() => {
        if (!this.stopped) {
          void this.checkDueTasks();
        }
      });
    }
  }
}
