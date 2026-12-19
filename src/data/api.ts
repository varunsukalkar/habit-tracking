import type { Activity, ActivityInput, Entry, StreakRule, StreakRuleType, UserSettings } from '../lib/types';
import { addDays } from '../lib/dates';
import { client } from './supabase';

interface DbError {
  message: string;
  code?: string;
  details?: string;
}

/** Turn database errors into messages a person can act on. */
export function friendlyError(err: unknown): string {
  const e = err as Partial<DbError> | undefined;
  if (!e) return 'Something went wrong.';
  if (e.code === '23505') {
    if (e.message?.includes('activities_user_name_key')) return 'You already have an activity with that name.';
    if (e.message?.includes('checkbox_once')) return 'This habit already has an entry for that day. Edit it instead.';
    return 'That already exists.';
  }
  if (e.code === '23514' && e.message) {
    const m = e.message.match(/^(.*?)(?: DETAIL|$)/);
    // trigger-raised messages are written for people; constraint names are not
    if (m && !e.message.includes('violates check constraint')) return m[1];
    return 'Some of the values are not allowed. Please check them and try again.';
  }
  if (e.code === '42501') return 'You do not have permission to do that.';
  if (e.message && /Failed to fetch|NetworkError|Load failed/i.test(e.message)) {
    return 'Cannot reach the server. Check your connection and try again.';
  }
  return e.message || 'Something went wrong.';
}

function fail(error: unknown): never {
  throw new Error(friendlyError(error));
}

// ---------------------------------------------------------------- activities

export async function fetchActivities(): Promise<Activity[]> {
  const { data, error } = await client()
    .from('activities')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) fail(error);
  return (data ?? []) as Activity[];
}

export async function insertActivity(input: ActivityInput, sortOrder: number): Promise<Activity> {
  const { data, error } = await client()
    .from('activities')
    .insert({ ...input, sort_order: sortOrder })
    .select()
    .single();
  if (error) fail(error);
  return data as Activity;
}

export async function insertActivities(inputs: ActivityInput[], firstSortOrder: number): Promise<Activity[]> {
  const rows = inputs.map((i, idx) => ({ ...i, sort_order: firstSortOrder + idx }));
  const { data, error } = await client().from('activities').insert(rows).select();
  if (error) fail(error);
  return (data ?? []) as Activity[];
}

export async function updateActivity(
  id: string,
  patch: Partial<ActivityInput> & { is_active?: boolean; sort_order?: number },
): Promise<Activity> {
  const { data, error } = await client().from('activities').update(patch).eq('id', id).select().single();
  if (error) fail(error);
  return data as Activity;
}

export async function deleteActivity(id: string): Promise<void> {
  const { error } = await client().from('activities').delete().eq('id', id);
  if (error) fail(error);
}

export async function countActivityEntries(activityId: string): Promise<number> {
  const { count, error } = await client()
    .from('activity_entries')
    .select('id', { count: 'exact', head: true })
    .eq('activity_id', activityId);
  if (error) fail(error);
  return count ?? 0;
}

// ------------------------------------------------------------------- entries

const PAGE = 1000;

export async function fetchEntries(from: string, to: string, activityId?: string): Promise<Entry[]> {
  const out: Entry[] = [];
  for (let offset = 0; ; offset += PAGE) {
    let q = client()
      .from('activity_entries')
      .select('*')
      .gte('entry_date', from)
      .lte('entry_date', to)
      .order('entry_date', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE - 1);
    if (activityId) q = q.eq('activity_id', activityId);
    const { data, error } = await q;
    if (error) fail(error);
    const rows = (data ?? []) as Entry[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export async function insertEntry(input: {
  activity_id: string;
  entry_date: string;
  value: number;
  notes: string | null;
}): Promise<Entry> {
  const { data, error } = await client().from('activity_entries').insert(input).select().single();
  if (error) fail(error);
  return data as Entry;
}

export async function updateEntry(id: string, patch: { value?: number; notes?: string | null }): Promise<Entry> {
  const { data, error } = await client().from('activity_entries').update(patch).eq('id', id).select().single();
  if (error) fail(error);
  return data as Entry;
}

export async function deleteEntry(id: string): Promise<void> {
  const { error } = await client().from('activity_entries').delete().eq('id', id);
  if (error) fail(error);
}

/** Dates (within the last few days before `date`) are fetched to find "yesterday's" activity list. */
export async function fetchActivityIdsLoggedOn(date: string): Promise<string[]> {
  const entries = await fetchEntries(addDays(date, -1), addDays(date, -1));
  return [...new Set(entries.map((e) => e.activity_id))];
}

// ------------------------------------------------------------------ settings

const SETTINGS_COLUMNS = 'user_id, onboarding_completed, dashboard_activity_ids, default_streak_rule_id, week_starts_on';

let settingsInFlight: Promise<UserSettings> | null = null;

/** Concurrent callers share one request so the first-run insert cannot race itself. */
export function fetchOrCreateSettings(): Promise<UserSettings> {
  settingsInFlight ??= loadSettings().finally(() => {
    settingsInFlight = null;
  });
  return settingsInFlight;
}

async function loadSettings(): Promise<UserSettings> {
  const c = client();
  const found = await c.from('user_settings').select(SETTINGS_COLUMNS).maybeSingle();
  if (found.error) fail(found.error);
  if (found.data) return found.data as UserSettings;
  // user_id defaults to auth.uid() in the database; the client never supplies an owner.
  const created = await c.from('user_settings').insert({}).select(SETTINGS_COLUMNS).single();
  if (!created.error) return created.data as UserSettings;
  if (created.error.code !== '23505') fail(created.error);
  const again = await c.from('user_settings').select(SETTINGS_COLUMNS).single();
  if (again.error) fail(again.error);
  return again.data as UserSettings;
}

export async function updateSettings(
  patch: Partial<Omit<UserSettings, 'user_id'>>,
  userId: string,
): Promise<UserSettings> {
  const { data, error } = await client()
    .from('user_settings')
    .update(patch)
    .eq('user_id', userId)
    .select(SETTINGS_COLUMNS)
    .single();
  if (error) fail(error);
  return data as UserSettings;
}

// --------------------------------------------------------------- streak rules

export async function fetchRules(): Promise<StreakRule[]> {
  const { data, error } = await client().from('streak_rules').select('*').order('created_at', { ascending: true });
  if (error) fail(error);
  return (data ?? []) as StreakRule[];
}

export interface RuleInput {
  name: string;
  rule_type: StreakRuleType;
  activity_ids: string[];
}

export async function insertRule(input: RuleInput): Promise<StreakRule> {
  const { data, error } = await client().from('streak_rules').insert(input).select().single();
  if (error) fail(error);
  return data as StreakRule;
}

export async function updateRule(id: string, input: RuleInput): Promise<StreakRule> {
  const { data, error } = await client().from('streak_rules').update(input).eq('id', id).select().single();
  if (error) fail(error);
  return data as StreakRule;
}

export async function deleteRule(id: string): Promise<void> {
  const { error } = await client().from('streak_rules').delete().eq('id', id);
  if (error) fail(error);
}
