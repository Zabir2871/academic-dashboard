// One small wrapper over two databases with the same SQL:
//  - DATABASE_URL set  -> real Postgres (Neon on Vercel, or any other)
//  - not set           -> PGlite, a Postgres that lives in a folder on your computer
import { DDL, SCHEMA_VERSION, seed, upgrade } from './schema.js';

const g = globalThis;

export class NoDatabase extends Error {}

async function open() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  let db;
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: url, max: 4, idleTimeoutMillis: 5000, connectionTimeoutMillis: 15000 });
    pool.on('error', () => {});
    db = {
      kind: 'postgres',
      q: async (t, p) => (await pool.query(t, p)).rows,
      raw: (t) => pool.query(t),
      async tx(fn) {
        const c = await pool.connect();
        const q = async (t, p) => (await c.query(t, p)).rows;
        q.raw = (t) => c.query(t);
        try {
          await c.query('BEGIN');
          const r = await fn(q);
          await c.query('COMMIT');
          return r;
        } catch (e) {
          await c.query('ROLLBACK').catch(() => {});
          throw e;
        } finally {
          c.release();
        }
      },
    };
  } else {
    if (process.env.VERCEL) throw new NoDatabase();
    const { PGlite } = await import('@electric-sql/pglite');
    const { mkdirSync } = await import('node:fs');
    const dir = process.env.LOCAL_DB || '.data/khata';
    if (!dir.startsWith('memory')) mkdirSync(dir, { recursive: true });
    const lite = await PGlite.create(dir);
    db = {
      kind: 'local',
      q: async (t, p) => (await lite.query(t, p)).rows,
      raw: async (t) => (await lite.exec(t)).at(-1),
      tx: (fn) => lite.transaction((x) => {
        const q = async (t, p) => (await x.query(t, p)).rows;
        q.raw = async (t) => (await x.exec(t)).at(-1);
        return fn(q);
      }),
    };
  }
  await migrate(db);
  return db;
}

async function migrate(db) {
  const [{ t }] = await db.q("SELECT to_regclass('app_settings')::text AS t");
  if (t) {
    const [row] = await db.q("SELECT value FROM app_settings WHERE key='schema_version'");
    if (row && row.value >= SCHEMA_VERSION) return;
  }
  await db.tx(async (q) => {
    await q('SELECT pg_advisory_xact_lock(724533)');
    await q.raw(DDL);
    const [row] = await q("SELECT value FROM app_settings WHERE key='schema_version'");
    if (!row) await seed(q);
    await upgrade(q, row?.value || 0);
    await q("INSERT INTO app_settings (key,value) VALUES ('schema_version',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [JSON.stringify(SCHEMA_VERSION)]);
  });
}

export function getDb() {
  if (!g.__khataDb) g.__khataDb = open().catch((e) => { g.__khataDb = null; throw e; });
  return g.__khataDb;
}

// Column names below always come from our own code, never from a request.
const val = (v) => (v !== null && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v);
export async function insert(q, table, row) {
  const k = Object.keys(row);
  return (await q(`INSERT INTO ${table} (${k.join(',')}) VALUES (${k.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`, k.map((x) => val(row[x]))))[0];
}
export async function update(q, table, id, row) {
  const k = Object.keys(row);
  return (await q(`UPDATE ${table} SET ${k.map((x, i) => `${x}=$${i + 1}`).join(',')} WHERE id=$${k.length + 1} RETURNING *`, [...k.map((x) => val(row[x])), id]))[0];
}
export async function getSettings(q) {
  const { DEFAULT_SETTINGS } = await import('./schema.js');
  const rows = await q('SELECT key,value FROM app_settings');
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}
export const setSetting = (q, key, value) => q('INSERT INTO app_settings (key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [key, JSON.stringify(value)]);
