import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type {
  FeedbackSubmitInput,
  FeedbackSubmitResult,
  MemoryCategory,
  MemoryItem,
  MemoryUpdateInput,
} from '@shared/types';
import type { PaperboyDb } from '../db/client';
import { contentItems, feedbackEvents, memoryItems } from '../db/schema';
import type { PersonaConfig } from '../persona/loader';

export class MemoryService {
  private readonly db: PaperboyDb;

  constructor(db: PaperboyDb) {
    this.db = db;
  }

  async listActive(): Promise<MemoryItem[]> {
    const rows = await this.db
      .select()
      .from(memoryItems)
      .where(isNull(memoryItems.deletedAt))
      .orderBy(desc(memoryItems.createdAt));

    return rows.map((row) => ({
      id: row.id,
      category: row.category as MemoryCategory,
      content: row.content,
      confidence: row.confidence,
      sourceRef: row.sourceRef,
      createdAt: row.createdAt,
    }));
  }

  async add(
    category: MemoryCategory,
    content: string,
    confidence = 0.8,
    sourceRef: string | null = null,
  ): Promise<MemoryItem> {
    const cleaned = content.trim();
    const existing = await this.db
      .select()
      .from(memoryItems)
      .where(
        and(
          isNull(memoryItems.deletedAt),
          eq(memoryItems.category, category),
          eq(memoryItems.content, cleaned),
        ),
      );

    if (existing[0]) {
      const bumped = Math.min(1, Number((existing[0].confidence + 0.08).toFixed(2)));
      await this.db
        .update(memoryItems)
        .set({ confidence: bumped })
        .where(eq(memoryItems.id, existing[0].id));
      return {
        id: existing[0].id,
        category: existing[0].category as MemoryCategory,
        content: existing[0].content,
        confidence: bumped,
        sourceRef: existing[0].sourceRef,
        createdAt: existing[0].createdAt,
      };
    }

    const record: MemoryItem = {
      id: `mem_${randomUUID().slice(0, 12)}`,
      category,
      content: cleaned,
      confidence,
      sourceRef,
      createdAt: new Date().toISOString(),
    };

    await this.db.insert(memoryItems).values({
      id: record.id,
      category: record.category,
      content: record.content,
      confidence: record.confidence,
      sourceRef: record.sourceRef,
      createdAt: record.createdAt,
      deletedAt: null,
    });

    return record;
  }

  async update(input: MemoryUpdateInput): Promise<MemoryItem> {
    const existing = await this.db
      .select()
      .from(memoryItems)
      .where(and(eq(memoryItems.id, input.id), isNull(memoryItems.deletedAt)));

    const current = existing[0];
    if (!current) {
      throw new Error(`Memory item not found: ${input.id}`);
    }

    const nextCategory = input.category ?? (current.category as MemoryCategory);
    await this.db
      .update(memoryItems)
      .set({
        content: input.content.trim(),
        category: nextCategory,
      })
      .where(eq(memoryItems.id, input.id));

    return {
      id: current.id,
      category: nextCategory,
      content: input.content.trim(),
      confidence: current.confidence,
      sourceRef: current.sourceRef,
      createdAt: current.createdAt,
    };
  }

  async softDelete(id: string): Promise<boolean> {
    const existing = await this.db
      .select()
      .from(memoryItems)
      .where(and(eq(memoryItems.id, id), isNull(memoryItems.deletedAt)));

    if (!existing[0]) return false;

    await this.db
      .update(memoryItems)
      .set({ deletedAt: new Date().toISOString() })
      .where(eq(memoryItems.id, id));
    return true;
  }

  async recordFeedback(
    input: FeedbackSubmitInput,
    persona: PersonaConfig,
  ): Promise<FeedbackSubmitResult> {
    const now = new Date().toISOString();
    await this.db.insert(feedbackEvents).values({
      id: `fb_${randomUUID().slice(0, 12)}`,
      editionId: input.edition,
      itemUid: input.item,
      vote: input.vote,
      source: input.source,
      createdAt: now,
    });

    // Enrich user preference memory using the referenced article's tags/platform if available
    const itemRows = await this.db
      .select()
      .from(contentItems)
      .where(eq(contentItems.uid, input.item));
    const matchedItem = itemRows[0];

    if (matchedItem) {
      let tags: string[] = [];
      try {
        const parsed = JSON.parse(matchedItem.tagsJson);
        if (Array.isArray(parsed)) tags = parsed.filter((t): t is string => typeof t === 'string');
      } catch {
        tags = [];
      }

      const topicLabel =
        tags.length > 0
          ? tags.slice(0, 2).join(' / ')
          : `${matchedItem.sourcePlatform} · ${matchedItem.title.slice(0, 24)}`;

      if (input.vote === 'up') {
        await this.add('long_term', `偏爱：${topicLabel}`, 0.86, input.item);
      } else {
        await this.add('negative', `少推：${topicLabel}`, 0.86, input.item);
      }
    }

    const isUp = input.vote === 'up';
    return {
      recorded: true,
      replyText: isUp ? persona.feedback_lines.up : persona.feedback_lines.down,
      reaction: isUp ? 'happy_hop' : 'take_note',
    };
  }

  async captureTopicPreferences(topics: readonly string[]): Promise<void> {
    for (const topic of topics.slice(0, 3)) {
      const cleaned = topic.trim();
      if (cleaned.length >= 2) {
        await this.add('long_term', `关注领域：${cleaned}`, 0.78, 'dialogue');
      }
    }
  }
}
