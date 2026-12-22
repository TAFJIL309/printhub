import { AsyncLocalStorage } from 'node:async_hooks';
import pg, { type Pool, type PoolClient } from 'pg';

// Parse PostgreSQL BIGINT (OID 20) and NUMERIC (OID 1700) into JS numbers
// Paise values fit safely in IEEE-754 integer range up to ₹90 trillion.
pg.types.setTypeParser(20, (val: string) => (val === null ? null : Number(val)));
pg.types.setTypeParser(1700, (val: string) => (val === null ? null : Number(val)));

const txStorage = new AsyncLocalStorage<PoolClient>();
const globalForPg = globalThis as typeof globalThis & { __phPgPool?: Pool };

export function getDatabaseUrl(): string {
  return (
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    ''
  );
}

export function isPostgresConfigured(): boolean {
  return getDatabaseUrl().length > 0;
}

export function isPostgresMode(): boolean {
  if (!isPostgresConfigured()) return false;
  return process.env.DATABASE_BACKEND === 'supabase' || Boolean(process.env.VERCEL);
}

export function getPgPool(): Pool {
  if (globalForPg.__phPgPool) return globalForPg.__phPgPool;
  const rawUrl = getDatabaseUrl();
  if (!rawUrl) {
    throw new Error(
      'DATABASE_URL / POSTGRES_URL is missing. Configure your PostgreSQL connection string in environment variables.'
    );
  }
  const isLocal = /localhost|127\.0\.0\.1/.test(rawUrl);
  let connectionString = rawUrl;
  if (!isLocal) {
    try {
      const parsed = new URL(rawUrl);
      parsed.searchParams.delete('sslmode');
      parsed.searchParams.delete('uselibpqcompat');
      connectionString = parsed.toString();
    } catch {
      connectionString = rawUrl;
    }
  }
  const pool = new pg.Pool({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: process.env.VERCEL ? 5 : 15,
    idleTimeoutMillis: 60000,
    connectionTimeoutMillis: 10000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  });
  pool.on('error', () => {
    // Prevent unhandled idle-client disconnect crash; pool reconnects on next query
  });
  globalForPg.__phPgPool = pool;
  return pool;
}

const BOOL_COLS = new Set([
  'is_head_office',
  'is_active',
  'is_central',
  'is_owner',
  'totp_enabled',
  'is_system',
  'is_default',
  'is_walkin',
  'is_primary',
  'is_area_based',
  'is_damaged',
  'is_gst_invoice',
  'tax_inclusive',
  'customer_approved',
  'is_recurring',
  'is_reversal',
  'is_read',
  'gst_enabled',
]);

function toPgBool(v: unknown): unknown {
  if (typeof v === 'boolean') return v;
  if (v === 1 || v === '1' || v === 'true') return true;
  if (v === 0 || v === '0' || v === 'false') return false;
  return v;
}

function splitTopLevelCsv(str: string): string[] {
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  let inSingle = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "'") {
      cur += ch;
      if (inSingle && str[i + 1] === "'") {
        cur += str[++i];
      } else {
        inSingle = !inSingle;
      }
      continue;
    }
    if (!inSingle) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        out.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Translates our portable SQLite dialect queries to strict PostgreSQL SQL:
 * - ? -> $1, $2, ... (respecting single-quoted string literals)
 * - datetime('now') -> now(), date('now') -> CURRENT_DATE
 * - strftime('%Y-%m', col) -> to_char((col)::timestamptz, 'YYYY-MM')
 * - date(expr) -> (expr)::date
 * - INSERT OR IGNORE -> INSERT ... ON CONFLICT DO NOTHING
 * - GROUP_CONCAT(a, b) -> STRING_AGG(a, b)
 * - sale_items.metadata_json -> sale_items.metadata
 * - Boolean 0/1 literal & param coercion on known BOOLEAN columns
 */
export function translateSqliteToPostgres(
  rawSql: string,
  rawParams: unknown[]
): { sql: string; params: unknown[] } {
  const params = [...rawParams];
  let sql = rawSql.trim();

  // Strip trailing semicolon for easier appending
  const hasSemi = sql.endsWith(';');
  if (hasSemi) sql = sql.slice(0, -1).trim();

  // 1. INSERT OR IGNORE -> INSERT ... ON CONFLICT DO NOTHING
  let insertIgnore = false;
  if (/^INSERT\s+OR\s+IGNORE\s+INTO\s+/i.test(sql)) {
    sql = sql.replace(/^INSERT\s+OR\s+IGNORE\s+INTO\s+/i, 'INSERT INTO ');
    insertIgnore = true;
  }

  // 2. Date / string aggregate functions
  sql = sql.replace(/datetime\(\s*'now'\s*\)/gi, 'now()');
  sql = sql.replace(/date\(\s*'now'\s*\)/gi, 'CURRENT_DATE');
  sql = sql.replace(
    /strftime\(\s*'%Y-%m'\s*,\s*([^)]+?)\s*\)/gi,
    "to_char(($1)::timestamptz, 'YYYY-MM')"
  );
  sql = sql.replace(/\bdate\(\s*([^)]+?)\s*\)/gi, '($1)::date');
  sql = sql.replace(/\bGROUP_CONCAT\(/gi, 'STRING_AGG(');
  sql = sql.replace(/\bMAX\(\s*0\s*,/gi, 'GREATEST(0,');
  sql = sql.replace(/\bMIN\(\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)/gi, 'LEAST($1, $2)');

  // 3. sale_items column name alignment (SQLite metadata_json -> Postgres metadata JSONB)
  if (/\bsale_items\b/i.test(sql)) {
    sql = sql.replace(/\bmetadata_json\b/g, 'metadata');
  }

  // 4. Boolean literal normalization inside WHERE/SET clauses (col = 1 / col = 0)
  for (const col of BOOL_COLS) {
    const eq1 = new RegExp(`\\b(${col})\\s*=\\s*1\\b`, 'gi');
    const eq0 = new RegExp(`\\b(${col})\\s*=\\s*0\\b`, 'gi');
    sql = sql.replace(eq1, '$1 = TRUE').replace(eq0, '$1 = FALSE');
  }

  // 5. Inspect INSERT column list to coerce boolean VALUES literals & bound params
  const conflictIdx = sql.search(/\bON\s+CONFLICT\b/i);
  const insPart = conflictIdx >= 0 ? sql.slice(0, conflictIdx).trim() : sql;
  const conflictSuffix = conflictIdx >= 0 ? ` ${sql.slice(conflictIdx)}` : '';
  const insMatch = insPart.match(/^(INSERT\s+INTO\s+[\w."]+\s*\(([\s\S]*?)\)\s*VALUES\s*)\(([\s\S]*)\)$/i);
  const boolParamIndexes = new Set<number>();

  if (insMatch) {
    const header = insMatch[1];
    const cols = splitTopLevelCsv(insMatch[2]).map((c) => c.replace(/"/g, '').toLowerCase());
    const vals = splitTopLevelCsv(insMatch[3]);
    let pCursor = 0;
    const newVals = vals.map((expr, idx) => {
      const col = cols[idx] || '';
      const qCount = (expr.match(/\?/g) || []).length;
      if (BOOL_COLS.has(col)) {
        if (expr === '1') return 'TRUE';
        if (expr === '0') return 'FALSE';
        if (expr === '?') boolParamIndexes.add(pCursor);
      }
      pCursor += qCount;
      return expr;
    });
    sql = `${header}(${newVals.join(', ')})${conflictSuffix}`;
  } else {
    // Also detect `bool_col = ?` inside UPDATE SET or WHERE clauses
    let pCursor = 0;
    const scanRe = /'(?:''|[^'])*'|(\b([a-z_][a-z0-9_]*)\s*=\s*\?)|(\?)/gi;
    let m: RegExpExecArray | null;
    while ((m = scanRe.exec(sql)) !== null) {
      if (m[2] && BOOL_COLS.has(m[2].toLowerCase())) {
        boolParamIndexes.add(pCursor);
        pCursor++;
      } else if (m[3]) {
        pCursor++;
      }
    }
  }

  // 6. Replace ? with $1, $2, ... outside single-quoted string literals
  let out = '';
  let idx = 0;
  let inSingle = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inSingle && sql[i + 1] === "'") {
        out += sql[++i];
      } else {
        inSingle = !inSingle;
      }
      continue;
    }
    if (!inSingle && ch === '?') {
      if (boolParamIndexes.has(idx) && idx < params.length) {
        params[idx] = toPgBool(params[idx]);
      }
      idx++;
      out += `$${idx}`;
      continue;
    }
    out += ch;
  }

  if (insertIgnore && !/\bON\s+CONFLICT\b/i.test(out)) {
    out += ' ON CONFLICT DO NOTHING';
  }

  return { sql: hasSemi ? `${out};` : out, params };
}

export async function pgQuery<T = Record<string, unknown>>(
  rawSql: string,
  params: unknown[] = []
): Promise<{ rows: T[]; rowCount: number }> {
  const { sql, params: bound } = translateSqliteToPostgres(rawSql, params);
  const client = txStorage.getStore();
  if (client) {
    const res = await client.query(sql, bound);
    return { rows: res.rows as T[], rowCount: res.rowCount ?? 0 };
  }
  const pool = getPgPool();
  const res = await pool.query(sql, bound);
  return { rows: res.rows as T[], rowCount: res.rowCount ?? 0 };
}

export async function pgExec(rawSql: string): Promise<void> {
  const client = txStorage.getStore();
  if (client) {
    await client.query(rawSql);
    return;
  }
  await getPgPool().query(rawSql);
}

export async function pgTransaction<T>(fn: () => Promise<T>): Promise<T> {
  // Reuse active outer transaction client if nested
  if (txStorage.getStore()) {
    return fn();
  }
  const pool = getPgPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await txStorage.run(client, fn);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback failure on aborted connection
    }
    throw err;
  } finally {
    client.release();
  }
}

export function parseJsonValue<T = Record<string, unknown>>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'object') return val as T;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}
