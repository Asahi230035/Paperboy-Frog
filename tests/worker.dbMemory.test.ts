import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/worker/db/client';
import { contentItems } from '../src/worker/db/schema';
import { MemoryService } from '../src/worker/memory/memoryService';
import { PersonaManager } from '../src/worker/persona/loader';

const assetsDir = resolve(process.cwd(), 'assets');

describe('SQLite 8-table Drizzle DB & MemoryService', () => {
  it('initializes all 8 core tables and supports MemoryService CRUD & feedback weight updates', async () => {
    const handle = openDatabase(':memory:');
    try {
      const tables = handle.raw
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all() as Array<{ name: string }>;
      const names = tables.map((t) => t.name);

      expect(names).toEqual(
        expect.arrayContaining([
          'user_profile',
          'memory_items',
          'explore_tasks',
          'content_items',
          'editions',
          'edition_items',
          'feedback_events',
          'source_stats',
        ]),
      );

      const memory = new MemoryService(handle.db);
      const added = await memory.add('long_term', '喜欢独立像素游戏');
      expect(added.confidence).toBe(0.8);

      // Re-adding same memory bumps confidence without duplicating
      const bumped = await memory.add('long_term', '喜欢独立像素游戏');
      expect(bumped.id).toBe(added.id);
      expect(bumped.confidence).toBeGreaterThan(0.8);

      // Update content
      const updated = await memory.update({
        id: added.id,
        content: '非常喜欢独立像素与叙事游戏',
      });
      expect(updated.content).toBe('非常喜欢独立像素与叙事游戏');

      // Seed a content item and submit up/down PDF feedback
      await handle.db.insert(contentItems).values({
        uid: 'it_pixel_001',
        sourcePlatform: 'Steam',
        title: '像素邮差物语',
        author: 'Tide & Ink',
        canonicalUrl: 'https://store.steampowered.com/app/12345',
        publishedAt: '2026-11-25',
        evidenceLevel: 'full_content',
        rawText: '一款治愈系像素送报游戏',
        mediaUrlsJson: '[]',
        tagsJson: JSON.stringify(['独立游戏', '像素美术']),
        clusterKey: 'pixel_postman',
        isEvergreen: true,
        qualityScore: 88,
        fetchedAt: new Date().toISOString(),
      });

      const persona = new PersonaManager(assetsDir).load('gentle_traveler');
      const fbUp = await memory.recordFeedback(
        { edition: 'ed_001', item: 'it_pixel_001', vote: 'up', source: 'protocol' },
        persona,
      );
      expect(fbUp.recorded).toBe(true);
      expect(fbUp.reaction).toBe('happy_hop');

      const active = await memory.listActive();
      expect(active.some((m) => m.category === 'long_term' && m.content.includes('独立游戏'))).toBe(
        true,
      );

      // Soft delete hides memory from active list
      expect(await memory.softDelete(added.id)).toBe(true);
      const afterDelete = await memory.listActive();
      expect(afterDelete.some((m) => m.id === added.id)).toBe(false);
    } finally {
      handle.close();
    }
  });
});
