import { integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const userProfile = sqliteTable('user_profile', {
  id: text('id').primaryKey(),
  personaId: text('persona_id').notNull().default('gentle_traveler'),
  deliveryDir: text('delivery_dir').notNull().default(''),
  autoOpenPdf: integer('auto_open_pdf', { mode: 'boolean' }).notNull().default(true),
  updatedAt: text('updated_at').notNull(),
});

export const memoryItems = sqliteTable('memory_items', {
  id: text('id').primaryKey(),
  category: text('category').notNull(), // long_term | goal | tracking | negative | aesthetic
  content: text('content').notNull(),
  confidence: real('confidence').notNull().default(0.8),
  sourceRef: text('source_ref'),
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at'),
});

export const exploreTasks = sqliteTable('explore_tasks', {
  id: text('id').primaryKey(),
  topicSummary: text('topic_summary').notNull(),
  specJson: text('spec_json').notNull(),
  durationMinutes: integer('duration_minutes').notNull().default(15),
  recurrence: text('recurrence'),
  status: text('status').notNull().default('pending'), // pending | exploring | curating | completed | failed | cancelled
  tokenBudget: integer('token_budget').notNull().default(24000),
  tokensUsed: integer('tokens_used').notNull().default(0),
  scheduledDueAt: text('scheduled_due_at'),
  createdAt: text('created_at').notNull(),
});

export const contentItems = sqliteTable('content_items', {
  uid: text('uid').primaryKey(),
  sourcePlatform: text('source_platform').notNull(),
  title: text('title').notNull(),
  author: text('author'),
  canonicalUrl: text('canonical_url').notNull(),
  publishedAt: text('published_at'),
  evidenceLevel: text('evidence_level').notNull(), // full_content | snippet | metadata_only
  rawText: text('raw_text'),
  mediaUrlsJson: text('media_urls_json').notNull().default('[]'),
  tagsJson: text('tags_json').notNull().default('[]'),
  clusterKey: text('cluster_key').notNull(),
  isEvergreen: integer('is_evergreen', { mode: 'boolean' }).notNull().default(false),
  qualityScore: real('quality_score').notNull().default(0),
  fetchedAt: text('fetched_at').notNull(),
});

export const editions = sqliteTable('editions', {
  id: text('id').primaryKey(),
  issueNo: integer('issue_no').notNull(),
  taskId: text('task_id').references(() => exploreTasks.id, { onDelete: 'set null' }),
  issueType: text('issue_type').notNull(), // newspaper | magazine
  themeId: text('theme_id').notNull(),
  title: text('title').notNull(),
  planJson: text('plan_json').notNull(),
  htmlPath: text('html_path'),
  pdfPath: text('pdf_path'),
  qaReportJson: text('qa_report_json'),
  status: text('status').notNull().default('draft'), // draft | rendering | ready_to_claim | claimed | failed
  createdAt: text('created_at').notNull(),
  claimedAt: text('claimed_at'),
});

export const editionItems = sqliteTable(
  'edition_items',
  {
    editionId: text('edition_id')
      .notNull()
      .references(() => editions.id, { onDelete: 'cascade' }),
    itemUid: text('item_uid')
      .notNull()
      .references(() => contentItems.uid, { onDelete: 'cascade' }),
    sectionName: text('section_name').notNull(),
    rank: integer('rank').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.editionId, table.itemUid] })],
);

export const feedbackEvents = sqliteTable('feedback_events', {
  id: text('id').primaryKey(),
  editionId: text('edition_id').notNull(),
  itemUid: text('item_uid').notNull(),
  vote: text('vote').notNull(), // up | down
  source: text('source').notNull().default('protocol'), // protocol | bubble
  createdAt: text('created_at').notNull(),
});

export const sourceStats = sqliteTable(
  'source_stats',
  {
    sourcePlatform: text('source_platform').notNull(),
    domain: text('domain').notNull(),
    attempts: integer('attempts').notNull().default(0),
    hits: integer('hits').notNull().default(0),
    avgQuality: real('avg_quality').notNull().default(0),
    lastError: text('last_error'),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.sourcePlatform, table.domain] })],
);

export const schema = {
  userProfile,
  memoryItems,
  exploreTasks,
  contentItems,
  editions,
  editionItems,
  feedbackEvents,
  sourceStats,
};
