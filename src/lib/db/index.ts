import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SQLITE_SCHEMA } from './schema';
import { seedDemoDatabase, seedEmptyProductionDatabase } from './seed';

export type WorkspaceMode = 'demo' | 'production';

const dbCache: Partial<Record<WorkspaceMode, DatabaseSync>> = {};

export function getDbDir(): string {
  const dir = process.env.LOCAL_DB_DIR
    ? path.resolve(process.env.LOCAL_DB_DIR)
    : process.env.VERCEL
    ? path.join('/tmp', 'printhub-data')
    : path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getDbFilePath(mode: WorkspaceMode): string {
  return path.join(getDbDir(), mode === 'demo' ? 'print_hub_demo.db' : 'print_hub_prod.db');
}

export function getDb(mode: WorkspaceMode = 'demo'): DatabaseSync {
  if (dbCache[mode]) return dbCache[mode]!;

  const dbPath = getDbFilePath(mode);
  const db = new DatabaseSync(dbPath);
  db.exec(SQLITE_SCHEMA);
  const poCols = db.prepare('PRAGMA table_info(print_orders)').all() as Array<{ name: string }>;
  if (!poCols.some((c) => c.name === 'items_json')) {
    db.exec('ALTER TABLE print_orders ADD COLUMN items_json TEXT');
  }
  db.exec(`
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA cache_size = -16000;
    PRAGMA temp_store = MEMORY;
  `);

  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM businesses').get() as { cnt: number };
  if (countRow.cnt === 0) {
    if (mode === 'demo') {
      seedDemoDatabase(db);
    } else {
      seedEmptyProductionDatabase(db);
    }
  }

  dbCache[mode] = db;
  return db;
}

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure when transaction already aborted
    }
    throw err;
  }
}

export function uid(): string {
  return crypto.randomUUID();
}
