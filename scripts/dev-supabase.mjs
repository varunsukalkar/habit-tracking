// Local stand-in for Supabase, for trying the app WITHOUT a Supabase project or Docker.
// It runs the real migration (constraints, triggers, RLS) on PGlite (Postgres in WASM) and
// implements only the small slice of the auth + PostgREST API that LifeMetrics uses.
// Data lives in memory and disappears when the process stops. Not for production.
//
//   node scripts/dev-supabase.mjs            -> http://localhost:54321
//   VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY=local npm run dev
import http from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const PORT = Number(process.env.PORT || 54321);
const here = dirname(fileURLToPath(import.meta.url));
const TABLES = {
  activities: ['id', 'user_id', 'name', 'category', 'tracking_type', 'unit', 'daily_target', 'direction', 'color', 'icon', 'notes_enabled', 'is_active', 'sort_order', 'created_at', 'updated_at'],
  activity_entries: ['id', 'user_id', 'activity_id', 'tracking_type', 'entry_date', 'value', 'notes', 'created_at', 'updated_at'],
  streak_rules: ['id', 'user_id', 'name', 'rule_type', 'activity_ids', 'created_at', 'updated_at'],
  user_settings: ['user_id', 'onboarding_completed', 'dashboard_activity_ids', 'default_streak_rule_id', 'week_starts_on', 'created_at', 'updated_at'],
};
const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
`);
const migDir = resolve(here, '../supabase/migrations');
for (const f of readdirSync(migDir).sort()) await db.exec(readFileSync(resolve(migDir, f), 'utf8'));

let queue = Promise.resolve();
const serial = (fn) => (queue = queue.then(fn, fn));

const users = new Map(); // email -> { id, email, password }
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

function userJson(u) {
  const now = new Date().toISOString();
  return { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: now, app_metadata: {}, user_metadata: {}, created_at: now, updated_at: now };
}
function session(u) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, role: 'authenticated', aud: 'authenticated', exp, email: u.email })}.sig`;
  return { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `r-${u.id}`, user: userJson(u) };
}
function uidFromAuth(req) {
  const h = req.headers.authorization || '';
  const t = h.replace(/^Bearer\s+/i, '').split('.');
  if (t.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(t[1], 'base64url').toString()).sub || null;
  } catch {
    return null;
  }
}

function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,HEAD,OPTIONS');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range');
}
function send(res, status, body, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...extra });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const s = Buffer.concat(chunks).toString();
  return s ? JSON.parse(s) : undefined;
}

const q = (id) => `"${id}"`;
function projection(table, select) {
  if (!select || select === '*') return '*';
  return select.split(',').map((c) => c.trim()).filter(Boolean).map((c) => {
    if (!TABLES[table].includes(c)) throw httpError(400, 'PGRST204', `Unknown column ${c}`);
    return q(c);
  }).join(', ');
}
function httpError(status, code, message) {
  return Object.assign(new Error(message), { status, pgcode: code });
}
function whereClause(table, params, values) {
  const parts = [];
  for (const [key, val] of params) {
    if (RESERVED.has(key)) continue;
    if (!TABLES[table].includes(key)) throw httpError(400, 'PGRST204', `Unknown column ${key}`);
    const m = /^(eq|gte|lte|gt|lt|neq)\.(.*)$/.exec(val);
    if (!m) throw httpError(400, 'PGRST100', `Unsupported filter ${key}=${val}`);
    const op = { eq: '=', gte: '>=', lte: '<=', gt: '>', lt: '<', neq: '<>' }[m[1]];
    values.push(m[2]);
    parts.push(`${q(key)} ${op} $${values.length}`);
  }
  return parts.length ? ` where ${parts.join(' and ')}` : '';
}
function orderClause(table, order) {
  if (!order) return '';
  const cols = order.split(',').map((o) => {
    const [c, dir = 'asc'] = o.split('.');
    if (!TABLES[table].includes(c)) throw httpError(400, 'PGRST204', `Unknown column ${c}`);
    return `${q(c)} ${dir === 'desc' ? 'desc' : 'asc'}`;
  });
  return ` order by ${cols.join(', ')}`;
}

async function rest(req, res, url) {
  const table = url.pathname.replace('/rest/v1/', '');
  if (!TABLES[table]) return send(res, 404, { code: 'PGRST205', message: `Unknown table ${table}` });
  const uid = uidFromAuth(req);
  const role = uid ? 'authenticated' : 'anon';
  const accept = req.headers.accept || '';
  const prefer = req.headers.prefer || '';
  const wantObject = accept.includes('vnd.pgrst.object');
  const params = [...url.searchParams.entries()];
  const body = ['POST', 'PATCH'].includes(req.method) ? await readBody(req) : undefined;
  const values = [];
  const sel = projection(table, url.searchParams.get('select'));
  let sql;
  let count = null;

  if (req.method === 'GET' || req.method === 'HEAD') {
    const where = whereClause(table, params, values);
    let inner = `select ${sel} from ${q(table)}${where}${orderClause(table, url.searchParams.get('order'))}`;
    if (url.searchParams.get('limit')) inner += ` limit ${Number(url.searchParams.get('limit'))}`;
    if (url.searchParams.get('offset')) inner += ` offset ${Number(url.searchParams.get('offset'))}`;
    sql = `select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) as j from (${inner}) r`;
    if (prefer.includes('count=exact')) count = { sql: `select count(*)::int as n from ${q(table)}${where}`, values: [...values] };
  } else if (req.method === 'POST') {
    const rows = Array.isArray(body) ? body : [body ?? {}];
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    for (const k of keys) if (!TABLES[table].includes(k)) throw httpError(400, 'PGRST204', `Unknown column ${k}`);
    if (keys.length) values.push(JSON.stringify(rows));
    const cols = keys.map(q).join(', ');
    const ins = `insert into ${q(table)} (${cols}) select ${cols} from json_populate_recordset(null::${q(table)}, $1::json) returning *`;
    sql = keys.length
      ? `with w as (${ins}) select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) as j from (select ${sel} from w) r`
      : `with w as (insert into ${q(table)} default values returning *) select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) as j from (select ${sel} from w) r`;
  } else if (req.method === 'PATCH') {
    const keys = Object.keys(body || {});
    for (const k of keys) if (!TABLES[table].includes(k)) throw httpError(400, 'PGRST204', `Unknown column ${k}`);
    values.push(JSON.stringify(body));
    const sets = keys.map((k) => `${q(k)} = (json_populate_record(null::${q(table)}, $1::json)).${q(k)}`).join(', ');
    const where = whereClause(table, params, values);
    sql = `with w as (update ${q(table)} set ${sets}${where} returning *) select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) as j from (select ${sel} from w) r`;
  } else if (req.method === 'DELETE') {
    const where = whereClause(table, params, values);
    sql = `with w as (delete from ${q(table)}${where} returning *) select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) as j from (select ${sel} from w) r`;
  } else {
    return send(res, 405, { message: 'Method not allowed' });
  }

  const result = await serial(async () => {
    await db.exec('begin');
    try {
      await db.exec(`set local role ${role}`);
      await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
      const r = await db.query(sql, values);
      let n = null;
      if (count) n = (await db.query(count.sql, count.values)).rows[0].n;
      await db.exec('commit');
      return { rows: r.rows[0].j, n };
    } catch (e) {
      await db.exec('rollback');
      throw e;
    }
  });

  const rows = result.rows;
  const range = result.n !== null ? { 'Content-Range': `${rows.length ? `0-${rows.length - 1}` : '*'}/${result.n}` } : {};
  if (wantObject) {
    if (rows.length !== 1) {
      return send(res, 406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows`, hint: null });
    }
    return send(res, req.method === 'POST' ? 201 : 200, rows[0], range);
  }
  if (req.method === 'HEAD') {
    res.writeHead(200, range);
    return res.end();
  }
  const wantsBody = req.method === 'GET' || prefer.includes('return=representation');
  if (!wantsBody) {
    res.writeHead(req.method === 'POST' ? 201 : 204, range);
    return res.end();
  }
  return send(res, req.method === 'POST' ? 201 : 200, rows, range);
}

async function auth(req, res, url) {
  const path = url.pathname.replace('/auth/v1', '');
  if (path === '/signup' && req.method === 'POST') {
    const { email, password } = await readBody(req);
    if (users.has(email)) return send(res, 422, { code: 422, error_code: 'user_already_exists', msg: 'User already registered' });
    const u = { id: randomUUID(), email, password };
    users.set(email, u);
    await serial(() => db.query('insert into auth.users (id) values ($1)', [u.id]));
    return send(res, 200, session(u));
  }
  if (path === '/token' && req.method === 'POST') {
    const grant = url.searchParams.get('grant_type');
    const body = await readBody(req);
    if (grant === 'refresh_token') {
      const u = [...users.values()].find((x) => `r-${x.id}` === body.refresh_token);
      return u ? send(res, 200, session(u)) : send(res, 400, { error: 'invalid_grant', error_description: 'Invalid refresh token' });
    }
    const u = users.get(body.email);
    if (!u || u.password !== body.password) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    return send(res, 200, session(u));
  }
  if (path === '/user') {
    const uid = uidFromAuth(req);
    const u = [...users.values()].find((x) => x.id === uid);
    return u ? send(res, 200, userJson(u)) : send(res, 401, { msg: 'invalid JWT' });
  }
  if (path === '/logout') return send(res, 204);
  return send(res, 404, { msg: 'not found' });
}

http
  .createServer(async (req, res) => {
    cors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (url.pathname.startsWith('/auth/v1')) return await auth(req, res, url);
      if (url.pathname.startsWith('/rest/v1/')) return await rest(req, res, url);
      send(res, 404, { message: 'not found' });
    } catch (e) {
      const status = e.status || (e.code === '23505' ? 409 : e.code === '42501' ? 403 : e.code === '23503' ? 409 : 400);
      if (!e.status) console.log(`[db error] ${e.code || ''} ${e.message}`);
      send(res, status, { code: e.pgcode || e.code || 'PGRST000', message: e.message, details: e.detail ?? null, hint: null });
    }
  })
  .listen(PORT, () => console.log(`dev-supabase listening on http://localhost:${PORT}`));
