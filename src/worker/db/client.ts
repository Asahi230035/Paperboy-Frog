import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { drizzle, type SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy';
import { schema } from './schema';

export type PaperboyDb = SqliteRemoteDatabase<typeof schema>;

export interface DatabaseHandle {
  db: PaperboyDb;
  raw: DatabaseSync;
  close(): void;
}

const INIT_DDL = `
CREATE TABLE IF NOT EXISTS user_profile (
  id TEXT PRIMARY KEY,
  persona_id TEXT NOT NULL DEFAULT 'gentle_traveler',
  delivery_dir TEXT NOT NULL DEFAULT '',
  auto_open_pdf INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_items (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  content TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.8,
  source_ref TEXT,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS explore_tasks (
  id TEXT PRIMARY KEY,
  topic_summary TEXT NOT NULL,
  spec_json TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 15,
  recurrence TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  token_budget INTEGER NOT NULL DEFAULT 24000,
  tokens_used INTEGER NOT NULL DEFAULT 0,
  scheduled_due_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS content_items (
  uid TEXT PRIMARY KEY,
  source_platform TEXT NOT NULL,
  title TEXT NOT NULL,
  author TEXT,
  canonical_url TEXT NOT NULL,
  published_at TEXT,
  evidence_level TEXT NOT NULL,
  raw_text TEXT,
  media_urls_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  cluster_key TEXT NOT NULL,
  is_evergreen INTEGER NOT NULL DEFAULT 0,
  quality_score REAL NOT NULL DEFAULT 0,
  fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS editions (
  id TEXT PRIMARY KEY,
  issue_no INTEGER NOT NULL,
  task_id TEXT REFERENCES explore_tasks(id) ON DELETE SET NULL,
  issue_type TEXT NOT NULL,
  theme_id TEXT NOT NULL,
  title TEXT NOT NULL,
  plan_json TEXT NOT NULL,
  html_path TEXT,
  pdf_path TEXT,
  qa_report_json TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL,
  claimed_at TEXT
);

CREATE TABLE IF NOT EXISTS edition_items (
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  item_uid TEXT NOT NULL REFERENCES content_items(uid) ON DELETE CASCADE,
  section_name TEXT NOT NULL,
  rank INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (edition_id, item_uid)
);

CREATE TABLE IF NOT EXISTS feedback_events (
  id TEXT PRIMARY KEY,
  edition_id TEXT NOT NULL,
  item_uid TEXT NOT NULL,
  vote TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'protocol',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_stats (
  source_platform TEXT NOT NULL,
  domain TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  hits INTEGER NOT NULL DEFAULT 0,
  avg_quality REAL NOT NULL DEFAULT 0,
  last_error TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (source_platform, domain)
);

CREATE INDEX IF NOT EXISTS idx_memory_active ON memory_items(deleted_at, category);
CREATE INDEX IF NOT EXISTS idx_content_cluster ON content_items(cluster_key);
CREATE INDEX IF NOT EXISTS idx_editions_status ON editions(status);
`;

function toSqlParams(params: unknown[]): SQLInputValue[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (typeof p === 'string' || typeof p === 'number' || typeof p === 'bigint') {
      return p;
    }
    if (p instanceof Uint8Array) return p;
    return String(p);
  });
}

function rowToTuple(row: unknown): unknown[] {
  if (Array.isArray(row)) return row;
  if (row && typeof row === 'object') {
    return Object.values(row as Record<string, unknown>);
  }
  return [row];
}

/**
 * Opens the local SQLite database using Node's built-in `node:sqlite` (WAL + foreign keys)
 * wrapped by Drizzle ORM, ensuring identical zero-ABI-mismatch behavior in both Node 24 & Electron 35.
 */
export function openDatabase(dbPath: string): DatabaseHandle {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const raw = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    raw.exec('PRAGMA journal_mode = WAL;');
  }
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec('PRAGMA busy_timeout = 5000;');
  raw.exec(INIT_DDL);

  const db = drizzle(
    async (sql, params, method) => {
      const stmt = raw.prepare(sql);
      const bound = toSqlParams(params);

      if (method === 'run') {
        stmt.run(...bound);
        return { rows: [] };
      }

      if (method === 'get') {
        const row = stmt.get(...bound);
        return { rows: row ? rowToTuple(row) : (undefined as unknown as unknown[]) };
      }

      const rows = stmt.all(...bound);
      return { rows: rows.map(rowToTuple) };
    },
    { schema },
  );

  return {
    db,
    raw,
    close: () => {
      try {
        raw.close();
      } catch {
        // ignore double-close
      }
    },
  };
}
