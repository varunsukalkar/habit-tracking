import { describe, it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ALICE = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';

let db: PGlite;

async function asUser(uid: string | null) {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
}

async function expectFail(sql: string, params: unknown[] = [], match?: RegExp) {
  let err: Error | null = null;
  try {
    await db.query(sql, params);
  } catch (e) {
    err = e as Error;
  }
  expect(err, `expected failure for: ${sql}`).not.toBeNull();
  if (match) expect(err!.message).toMatch(match);
}

async function addActivity(uid: string, name: string, type = 'duration', extra: Record<string, unknown> = {}) {
  await asUser(uid);
  const unit = type === 'duration' ? 'minutes' : type === 'count' ? 'pages' : null;
  const res = await db.query<{ id: string }>(
    `insert into activities (name, tracking_type, unit, daily_target) values ($1,$2,$3,$4) returning id`,
    [name, type, unit, extra.target ?? null],
  );
  return res.rows[0].id;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    grant usage on schema public to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    insert into auth.users values ('${ALICE}'), ('${BOB}');
  `);
  const sql = readFileSync(
    resolve(__dirname, '../supabase/migrations/20260101000000_flexible_activities.sql'),
    'utf8',
  );
  await db.exec(sql);
});

describe('row level security', () => {
  it('lets two users own completely different activity lists', async () => {
    await addActivity(ALICE, 'Focused study');
    await addActivity(BOB, 'Client work', 'duration');
    await addActivity(BOB, 'Pages read', 'count');
    await asUser(ALICE);
    expect((await db.query('select name from activities')).rows).toEqual([{ name: 'Focused study' }]);
    await asUser(BOB);
    expect((await db.query('select name from activities order by name')).rows).toHaveLength(2);
  });

  it('allows the same activity name for different users but not the same user', async () => {
    await addActivity(ALICE, 'Gym');
    await addActivity(BOB, 'Gym');
    await asUser(ALICE);
    await expectFail(`insert into activities (name, tracking_type, unit) values ('  gym ', 'duration', 'minutes')`);
  });

  it("hides, blocks updates to, and blocks deletes of another user's activity", async () => {
    const aliceGym = await addActivity(ALICE, 'Alice Only');
    await asUser(BOB);
    expect((await db.query('select * from activities where id = $1', [aliceGym])).rows).toHaveLength(0);
    const upd = await db.query('update activities set name = $2 where id = $1', [aliceGym, 'hacked']);
    expect(upd.affectedRows).toBe(0);
    const del = await db.query('delete from activities where id = $1', [aliceGym]);
    expect(del.affectedRows).toBe(0);
    await asUser(ALICE);
    expect((await db.query('select name from activities where id = $1', [aliceGym])).rows[0]).toEqual({
      name: 'Alice Only',
    });
  });

  it('rejects inserting an activity for a different owner', async () => {
    await asUser(ALICE);
    await expectFail(
      `insert into activities (user_id, name, tracking_type, unit) values ($1, 'Spoof', 'duration', 'minutes')`,
      [BOB],
      /row-level security/,
    );
  });

  it('rejects reassigning an activity to another owner', async () => {
    const id = await addActivity(ALICE, 'Reassign me');
    await asUser(ALICE);
    await expectFail(`update activities set user_id = $2 where id = $1`, [id, BOB], /row-level security|owner/);
  });

  it('keeps entries private and rejects entries pointing at another user\'s activity', async () => {
    const aliceAct = await addActivity(ALICE, 'Entry owner test');
    await asUser(ALICE);
    await db.query(`insert into activity_entries (activity_id, entry_date, value) values ($1, current_date, 30)`, [aliceAct]);

    await asUser(BOB);
    expect((await db.query('select * from activity_entries')).rows).toHaveLength(0);
    // Bob trying to log against Alice's activity (his own user_id by default)
    await expectFail(
      `insert into activity_entries (activity_id, entry_date, value) values ($1, current_date, 10)`,
      [aliceAct],
      /foreign key|not found/i,
    );
    // Bob spoofing Alice as the owner
    await expectFail(
      `insert into activity_entries (user_id, activity_id, entry_date, value) values ($1, $2, current_date, 10)`,
      [ALICE, aliceAct],
      /row-level security|not found/,
    );
    const upd = await db.query(`update activity_entries set value = 999 where activity_id = $1`, [aliceAct]);
    expect(upd.affectedRows).toBe(0);
    const del = await db.query(`delete from activity_entries where activity_id = $1`, [aliceAct]);
    expect(del.affectedRows).toBe(0);
  });

  it('gives the anonymous role no access at all', async () => {
    await asUser(null);
    await expectFail('select * from activities', [], /permission denied/);
    await expectFail('select * from activity_entries', [], /permission denied/);
  });

  it('isolates streak rules and settings', async () => {
    await asUser(ALICE);
    await db.query(`insert into streak_rules (name, rule_type) values ('Any log', 'any_log')`);
    await db.query(`insert into user_settings (onboarding_completed) values (true)`);
    await asUser(BOB);
    expect((await db.query('select * from streak_rules')).rows).toHaveLength(0);
    expect((await db.query('select * from user_settings')).rows).toHaveLength(0);
    await expectFail(`insert into user_settings (user_id) values ($1)`, [ALICE], /row-level security/);
  });
});

describe('entry validation by tracking type', () => {
  it('rejects negative values and out-of-range durations', async () => {
    const id = await addActivity(ALICE, 'Duration validation');
    await asUser(ALICE);
    await expectFail(`insert into activity_entries (activity_id, entry_date, value) values ($1, current_date, -5)`, [id]);
    await expectFail(`insert into activity_entries (activity_id, entry_date, value) values ($1, current_date, 1441)`, [id], /1440/);
    await db.query(`insert into activity_entries (activity_id, entry_date, value) values ($1, current_date, 0)`, [id]);
  });

  it('stores multiple sessions per day for duration and count activities', async () => {
    const id = await addActivity(ALICE, 'Sessions', 'duration');
    await asUser(ALICE);
    await db.query(`insert into activity_entries (activity_id, entry_date, value) values ($1, current_date, 30), ($1, current_date, 45)`, [id]);
    const r = await db.query<{ total: string; n: string }>(
      `select sum(value) as total, count(*) as n from activity_entries where activity_id = $1`,
      [id],
    );
    expect(Number(r.rows[0].total)).toBe(75);
    expect(Number(r.rows[0].n)).toBe(2);
  });

  it('allows one checkbox entry per day holding only 0 or 1', async () => {
    const id = await addActivity(ALICE, 'Meditation', 'checkbox');
    await asUser(ALICE);
    await db.query(`insert into activity_entries (activity_id, entry_date, value) values ($1, current_date, 1)`, [id]);
    await expectFail(`insert into activity_entries (activity_id, entry_date, value) values ($1, current_date, 1)`, [id], /duplicate|unique/i);
    await expectFail(`insert into activity_entries (activity_id, entry_date, value) values ($1, current_date - 1, 2)`, [id], /0 \(not done\)/);
  });

  it('ignores a client-supplied tracking_type', async () => {
    const id = await addActivity(ALICE, 'Spoof type', 'count');
    await asUser(ALICE);
    const r = await db.query<{ tracking_type: string }>(
      `insert into activity_entries (activity_id, tracking_type, entry_date, value) values ($1, 'checkbox', current_date, 7) returning tracking_type`,
      [id],
    );
    expect(r.rows[0].tracking_type).toBe('count');
  });

  it('blocks future dates and entries on archived activities', async () => {
    const id = await addActivity(ALICE, 'Future test');
    await asUser(ALICE);
    await expectFail(`insert into activity_entries (activity_id, entry_date, value) values ($1, current_date + 5, 10)`, [id], /future/);
    await db.query(`update activities set is_active = false where id = $1`, [id]);
    await expectFail(`insert into activity_entries (activity_id, entry_date, value) values ($1, current_date, 10)`, [id], /archived/);
  });
});

describe('activity configuration rules', () => {
  it('enforces unit and target rules per tracking type', async () => {
    await asUser(ALICE);
    await expectFail(`insert into activities (name, tracking_type, unit) values ('bad1', 'duration', 'pages')`);
    await expectFail(`insert into activities (name, tracking_type) values ('bad2', 'count')`);
    await expectFail(`insert into activities (name, tracking_type, daily_target) values ('bad3', 'checkbox', 3)`);
    await expectFail(`insert into activities (name, tracking_type, unit, daily_target) values ('bad4', 'duration', 'minutes', -1)`);
    await expectFail(`insert into activities (name, tracking_type, unit, color) values ('bad5', 'duration', 'minutes', 'red')`);
  });

  it('prevents changing the tracking type once entries exist, but allows it before', async () => {
    const empty = await addActivity(ALICE, 'Switchable', 'duration');
    await asUser(ALICE);
    await db.query(`update activities set tracking_type = 'count', unit = 'reps' where id = $1`, [empty]);

    const used = await addActivity(ALICE, 'Locked type', 'duration');
    await asUser(ALICE);
    await db.query(`insert into activity_entries (activity_id, entry_date, value) values ($1, current_date, 20)`, [used]);
    await expectFail(
      `update activities set tracking_type = 'count', unit = 'reps' where id = $1`,
      [used],
      /Tracking type cannot be changed/,
    );
    // minutes -> hours is a display change only and stays allowed
    await db.query(`update activities set unit = 'hours' where id = $1`, [used]);
    const e = await db.query<{ value: string }>(`select value from activity_entries where activity_id = $1`, [used]);
    expect(Number(e.rows[0].value)).toBe(20);
  });
});

describe('deleting and archiving', () => {
  it('archiving keeps entries; deleting removes them and cleans references', async () => {
    const id = await addActivity(ALICE, 'Cleanup target', 'duration');
    const other = await addActivity(ALICE, 'Cleanup other', 'duration');
    await asUser(ALICE);
    await db.query(`insert into activity_entries (activity_id, entry_date, value) values ($1, current_date, 20)`, [id]);
    const rule = await db.query<{ id: string }>(
      `insert into streak_rules (name, rule_type, activity_ids) values ('Both', 'all_goals', $1) returning id`,
      [[id, other]],
    );
    const single = await db.query<{ id: string }>(
      `insert into streak_rules (name, rule_type, activity_ids) values ('Just one', 'activity_goal', $1) returning id`,
      [[id]],
    );
    await db.query(
      `update user_settings set dashboard_activity_ids = $1, default_streak_rule_id = $2`,
      [[id, other], single.rows[0].id],
    );

    await db.query(`update activities set is_active = false where id = $1`, [id]);
    expect((await db.query('select * from activity_entries where activity_id = $1', [id])).rows).toHaveLength(1);

    await db.query(`delete from activities where id = $1`, [id]);
    expect((await db.query('select * from activity_entries where activity_id = $1', [id])).rows).toHaveLength(0);
    const rules = await db.query<{ id: string; activity_ids: string[] }>('select id, activity_ids from streak_rules');
    expect(rules.rows.find((r) => r.id === single.rows[0].id)).toBeUndefined();
    expect(rules.rows.find((r) => r.id === rule.rows[0].id)!.activity_ids).toEqual([other]);
    const s = await db.query<{ dashboard_activity_ids: string[]; default_streak_rule_id: string | null }>(
      'select dashboard_activity_ids, default_streak_rule_id from user_settings',
    );
    expect(s.rows[0].dashboard_activity_ids).toEqual([other]);
    expect(s.rows[0].default_streak_rule_id).toBeNull();
  });
});
