import type { Activity, DateRange, Entry } from './types';
import { addDays, diffDays, eachDay, startOfWeek } from './dates';

/**
 * Analytics rules:
 *  - A day with no entries is "not logged". It is never counted as zero or as a failure.
 *  - Averages and rates are computed over LOGGED days only, and report how many days that was.
 *  - Values with different units are never added together; see metricGroups().
 */

export function inRange(date: string, range: DateRange): boolean {
  return date >= range.from && date <= range.to;
}

/** date -> total for one activity (sum of sessions). Dates without entries are absent. */
export function dayTotalMap(entries: Entry[], activityId: string, range?: DateRange): Map<string, number> {
  const map = new Map<string, number>();
  for (const e of entries) {
    if (e.activity_id !== activityId) continue;
    if (range && !inRange(e.entry_date, range)) continue;
    map.set(e.entry_date, (map.get(e.entry_date) ?? 0) + e.value);
  }
  return map;
}

export function groupEntriesByActivity(entries: Entry[]): Map<string, Entry[]> {
  const map = new Map<string, Entry[]>();
  for (const e of entries) {
    const list = map.get(e.activity_id);
    if (list) list.push(e);
    else map.set(e.activity_id, [e]);
  }
  return map;
}

/**
 * Did this day's total satisfy the activity's goal?
 *  true/false - the activity has a goal and the day was logged
 *  null       - not logged, or the activity has no goal to judge against
 * Checkbox: done = met, explicitly skipped = missed. Negative-direction targets are limits.
 */
export function goalMet(activity: Activity, total: number | undefined): boolean | null {
  if (total === undefined) return null;
  if (activity.tracking_type === 'checkbox') return total >= 1;
  if (activity.daily_target == null) return null;
  return activity.direction === 'negative' ? total <= activity.daily_target : total >= activity.daily_target;
}

export interface ActivitySummary {
  activityId: string;
  hasData: boolean;
  loggedDays: number;
  sessions: number;
  /** duration: minutes, count: quantity, checkbox: number of days marked done */
  total: number;
  avgPerLoggedDay: number | null;
  /** logged days that can be judged against a goal */
  goalDays: number;
  goalMetDays: number;
  /** goalMetDays / goalDays, or null when there is nothing to judge */
  goalRate: number | null;
  lastLogged: string | null;
}

export function summarizeActivity(activity: Activity, entries: Entry[], range: DateRange): ActivitySummary {
  const days = dayTotalMap(entries, activity.id, range);
  let sessions = 0;
  for (const e of entries) if (e.activity_id === activity.id && inRange(e.entry_date, range)) sessions++;

  let total = 0;
  let goalDays = 0;
  let goalMetDays = 0;
  let last: string | null = null;
  for (const [date, t] of days) {
    if (activity.tracking_type === 'checkbox') total += t >= 1 ? 1 : 0;
    else total += t;
    const met = goalMet(activity, t);
    if (met !== null) {
      goalDays++;
      if (met) goalMetDays++;
    }
    if (last === null || date > last) last = date;
  }
  const loggedDays = days.size;
  const avg = activity.tracking_type === 'checkbox' || loggedDays === 0 ? null : total / loggedDays;
  return {
    activityId: activity.id,
    hasData: loggedDays > 0,
    loggedDays,
    sessions,
    total,
    avgPerLoggedDay: avg,
    goalDays,
    goalMetDays,
    goalRate: goalDays > 0 ? goalMetDays / goalDays : null,
    lastLogged: last,
  };
}

/** The equally long period immediately before `range`. */
export function previousRange(range: DateRange): DateRange {
  const len = diffDays(range.from, range.to) + 1;
  return { from: addDays(range.from, -len), to: addDays(range.from, -1) };
}

export interface PeriodChange {
  current: number;
  previous: number;
  /** relative change, null when the previous period has no data to compare with */
  change: number | null;
}

export function periodChange(activity: Activity, entries: Entry[], range: DateRange): PeriodChange | null {
  const cur = summarizeActivity(activity, entries, range);
  const prev = summarizeActivity(activity, entries, previousRange(range));
  if (!cur.hasData && !prev.hasData) return null;
  return {
    current: cur.total,
    previous: prev.total,
    change: prev.hasData && prev.total > 0 && cur.hasData ? (cur.total - prev.total) / prev.total : null,
  };
}

export type Granularity = 'day' | 'week';

export interface SeriesPoint {
  key: string;
  start: string;
  end: string;
  /** activityId -> bucket total. Activities not logged in the bucket are ABSENT (not zero). */
  values: Record<string, number>;
}

/** Bucketed totals per activity. Only call with activities that share a unit (see metricGroups). */
export function buildSeries(
  activities: Activity[],
  entries: Entry[],
  range: DateRange,
  granularity: Granularity,
  weekStartsOn: 0 | 1,
): SeriesPoint[] {
  const points = new Map<string, SeriesPoint>();
  const bucketKey = (d: string) => (granularity === 'day' ? d : startOfWeek(d, weekStartsOn));

  for (const d of eachDay(range.from, range.to)) {
    const key = bucketKey(d);
    const p = points.get(key);
    if (p) p.end = d;
    else points.set(key, { key, start: d, end: d, values: {} });
  }

  for (const a of activities) {
    const days = dayTotalMap(entries, a.id, range);
    for (const [date, total] of days) {
      const p = points.get(bucketKey(date));
      if (!p) continue;
      const v = a.tracking_type === 'checkbox' ? (total >= 1 ? 1 : 0) : total;
      p.values[a.id] = (p.values[a.id] ?? 0) + v;
    }
  }
  return [...points.values()];
}

export interface DistributionItem {
  activity: Activity;
  minutes: number;
  share: number;
}

export function timeDistribution(activities: Activity[], entries: Entry[], range: DateRange): DistributionItem[] {
  const items = activities
    .filter((a) => a.tracking_type === 'duration')
    .map((activity) => ({ activity, minutes: summarizeActivity(activity, entries, range).total }))
    .filter((i) => i.minutes > 0);
  const sum = items.reduce((s, i) => s + i.minutes, 0);
  return items.map((i) => ({ ...i, share: sum > 0 ? i.minutes / sum : 0 })).sort((a, b) => b.minutes - a.minutes);
}

export interface MetricGroup {
  key: string;
  label: string;
  kind: 'time' | 'count' | 'checkbox';
  /** shown on axes; for time the chart formats minutes itself */
  unit: string;
  activities: Activity[];
}

/** Activities that can legitimately be charted/summed together: all durations, counts per identical unit, checkboxes. */
export function metricGroups(activities: Activity[]): MetricGroup[] {
  const groups = new Map<string, MetricGroup>();
  for (const a of activities) {
    let key: string;
    let make: () => MetricGroup;
    if (a.tracking_type === 'duration') {
      key = 'time';
      make = () => ({ key, label: 'Time spent', kind: 'time', unit: 'minutes', activities: [] });
    } else if (a.tracking_type === 'count') {
      const unit = (a.unit ?? '').trim();
      key = `count:${unit.toLowerCase()}`;
      make = () => ({ key, label: `Count: ${unit}`, kind: 'count', unit, activities: [] });
    } else {
      key = 'checkbox';
      make = () => ({ key, label: 'Habit check-ins', kind: 'checkbox', unit: 'done', activities: [] });
    }
    let g = groups.get(key);
    if (!g) {
      g = make();
      groups.set(key, g);
    }
    g.activities.push(a);
  }
  const order = (g: MetricGroup) => (g.kind === 'time' ? 0 : g.kind === 'count' ? 1 : 2);
  return [...groups.values()].sort((a, b) => order(a) - order(b) || a.label.localeCompare(b.label));
}

/** date -> number of distinct activities logged that day */
export function loggedActivityCounts(entries: Entry[]): Map<string, number> {
  const perDay = new Map<string, Set<string>>();
  for (const e of entries) {
    let s = perDay.get(e.entry_date);
    if (!s) perDay.set(e.entry_date, (s = new Set()));
    s.add(e.activity_id);
  }
  const out = new Map<string, number>();
  for (const [d, s] of perDay) out.set(d, s.size);
  return out;
}

/**
 * Heatmap level for one activity on one day.
 *  null  - not logged
 *  0     - logged, but the value is zero
 *  1..4  - intensity relative to the target (or to the largest day when there is no target)
 * Checkbox: done = 4, explicitly skipped = 0.
 */
export function intensityLevel(activity: Activity, total: number | undefined, maxTotal: number): number | null {
  if (total === undefined) return null;
  if (activity.tracking_type === 'checkbox') return total >= 1 ? 4 : 0;
  if (total <= 0) return 0;
  const ref = activity.daily_target ?? maxTotal;
  if (ref <= 0) return 1;
  return Math.min(4, Math.max(1, Math.ceil((total / ref) * 4)));
}

/** Daily progress toward a goal in [0, 1+]; null when no target applies. For limits, usage / limit. */
export function targetProgress(activity: Activity, total: number | undefined): number | null {
  if (activity.tracking_type === 'checkbox' || activity.daily_target == null) return null;
  return (total ?? 0) / activity.daily_target;
}
