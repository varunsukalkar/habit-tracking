import type { Activity, Entry, StreakRule } from './types';
import { addDays } from './dates';
import { dayTotalMap, goalMet } from './analytics';

/**
 * A streak is a run of consecutive "successful days". What counts as successful is chosen
 * by the user through a StreakRule; nothing is applied implicitly.
 *
 *  any_log       - at least one entry (any activity, including skipped checkboxes) on the day
 *  activity_goal - the chosen activity met its goal that day
 *  all_goals     - every chosen activity met its goal that day
 *
 * "Met its goal":
 *  checkbox            -> marked done
 *  with a daily target -> total >= target (or total <= limit for negative habits)
 *  without a target    -> logged with a value above zero
 * A day without entries is never successful, but it is not recorded as "failed" either:
 * today being empty does not break a streak until the day is over.
 */

export function activityDaySuccess(activity: Activity, total: number | undefined): boolean {
  if (total === undefined) return false;
  const met = goalMet(activity, total);
  if (met !== null) return met;
  return total > 0;
}

export function isRuleUsable(rule: StreakRule, activities: Activity[]): boolean {
  if (rule.rule_type === 'any_log') return true;
  const ids = new Set(activities.map((a) => a.id));
  return rule.activity_ids.length > 0 && rule.activity_ids.every((id) => ids.has(id));
}

export function ruleHasArchivedActivity(rule: StreakRule, activities: Activity[]): boolean {
  const archived = new Set(activities.filter((a) => !a.is_active).map((a) => a.id));
  return rule.activity_ids.some((id) => archived.has(id));
}

/** The set of dates on which the rule's success condition was met. */
export function successDays(rule: StreakRule, activities: Activity[], entries: Entry[]): Set<string> {
  const out = new Set<string>();
  if (rule.rule_type === 'any_log') {
    for (const e of entries) out.add(e.entry_date);
    return out;
  }
  const byId = new Map(activities.map((a) => [a.id, a]));
  const chosen = rule.activity_ids.map((id) => byId.get(id));
  if (chosen.length === 0 || chosen.some((a) => !a)) return out;
  const acts = chosen as Activity[];

  const totals = acts.map((a) => dayTotalMap(entries, a.id));
  const candidates = new Set<string>();
  for (const m of totals) for (const d of m.keys()) candidates.add(d);

  for (const d of candidates) {
    if (acts.every((a, i) => activityDaySuccess(a, totals[i].get(d)))) out.add(d);
  }
  return out;
}

export interface StreakResult {
  current: number;
  longest: number;
  /** inclusive end date of the longest streak */
  longestEnd: string | null;
  /** whether today already counts toward the current streak */
  todayDone: boolean;
}

export function computeStreaks(success: Set<string>, today: string): StreakResult {
  const todayDone = success.has(today);
  let cursor = todayDone ? today : addDays(today, -1);
  let current = 0;
  while (success.has(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }

  const sorted = [...success].sort();
  let longest = 0;
  let longestEnd: string | null = null;
  let run = 0;
  let prev: string | null = null;
  for (const d of sorted) {
    run = prev !== null && addDays(prev, 1) === d ? run + 1 : 1;
    if (run > longest) {
      longest = run;
      longestEnd = d;
    }
    prev = d;
  }
  return { current, longest, longestEnd, todayDone };
}

export function describeRule(rule: StreakRule, activities: Activity[]): string {
  const names = rule.activity_ids.map((id) => activities.find((a) => a.id === id)?.name ?? 'a deleted activity');
  switch (rule.rule_type) {
    case 'any_log':
      return 'Any activity logged that day';
    case 'activity_goal':
      return `${names[0]} meets its goal`;
    case 'all_goals':
      return `All of these meet their goals: ${names.join(', ')}`;
  }
}
