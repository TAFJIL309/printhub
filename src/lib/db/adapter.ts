import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { getDb, type WorkspaceMode } from './index';
import { isPostgresMode, parseJsonValue, pgExec, pgQuery, pgTransaction } from './postgres';

export interface AsyncStatement {
  get: <T = Record<string, unknown>>(...params: unknown[]) => Promise<T | undefined>;
  all: <T = Record<string, unknown>>(...params: unknown[]) => Promise<T[]>;
  run: (...params: unknown[]) => Promise<{ changes: number }>;
}

export interface AsyncDb {
  dialect: 'postgres' | 'sqlite';
  mode: WorkspaceMode;
  prepare: (sql: string) => AsyncStatement;
  exec: (sql: string) => Promise<void>;
  transaction: <T>(fn: () => Promise<T>) => Promise<T>;
  rawSqlite?: DatabaseSync;
}

export function wrapSqliteAsAsync(sqliteDb: DatabaseSync, mode: WorkspaceMode): AsyncDb {
  return {
    dialect: 'sqlite',
    mode,
    rawSqlite: sqliteDb,
    prepare(sql: string) {
      const stmt = sqliteDb.prepare(sql);
      return {
        async get<T = Record<string, unknown>>(...params: unknown[]) {
          return stmt.get(...(params as SQLInputValue[])) as T | undefined;
        },
        async all<T = Record<string, unknown>>(...params: unknown[]) {
          return stmt.all(...(params as SQLInputValue[])) as T[];
        },
        async run(...params: unknown[]) {
          const res = stmt.run(...(params as SQLInputValue[]));
          return { changes: Number(res.changes ?? 0) };
        },
      };
    },
    async exec(sql: string) {
      sqliteDb.exec(sql);
    },
    async transaction<T>(fn: () => Promise<T>): Promise<T> {
      sqliteDb.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn();
        sqliteDb.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          sqliteDb.exec('ROLLBACK');
        } catch {
          // Ignore rollback error if aborted
        }
        throw err;
      }
    },
  };
}

export function getAsyncDb(mode: WorkspaceMode = 'demo'): AsyncDb {
  if (isPostgresMode()) {
    return {
      dialect: 'postgres',
      mode: 'production',
      prepare(sql: string) {
        return {
          async get<T = Record<string, unknown>>(...params: unknown[]) {
            const res = await pgQuery<T>(sql, params);
            return res.rows[0];
          },
          async all<T = Record<string, unknown>>(...params: unknown[]) {
            const res = await pgQuery<T>(sql, params);
            return res.rows;
          },
          async run(...params: unknown[]) {
            const res = await pgQuery(sql, params);
            return { changes: res.rowCount };
          },
        };
      },
      async exec(sql: string) {
        await pgExec(sql);
      },
      async transaction<T>(fn: () => Promise<T>): Promise<T> {
        return pgTransaction(fn);
      },
    };
  }
  return wrapSqliteAsAsync(getDb(mode), mode);
}

export { isPostgresMode, parseJsonValue };
