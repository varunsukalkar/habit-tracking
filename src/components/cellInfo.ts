import type { Activity, Entry } from '../lib/types';
import type { CellInfo } from './CalendarViews';
import { dayTotalMap, goalMet, intensityLevel, targetProgress } from '../lib/analytics';
import { formatNumber, formatTarget, formatValue, pct } from '../lib/format';

/** Overall calendar: intensity is the share of the user's active activities logged that day. */
export function overallCells(activities: Activity[], entries: Entry[]): (date: string) => CellInfo {
  const byId = new Map(activities.map((a) => [a.id, a]));
  const perDay = new Map<string, Map<string, number>>();
  for (const e of entries) {
    let m = perDay.get(e.entry_date);
    if (!m) perDay.set(e.entry_date, (m = new Map()));
    m.set(e.activity_id, (m.get(e.activity_id) ?? 0) + e.value);
  }
  const activeCount = activities.filter((a) => a.is_active).length;
  let maxLogged = 0;
  for (const m of perDay.values()) maxLogged = Math.max(maxLogged, m.size);
  const denom = Math.max(activeCount, maxLogged, 1);

  return (date) => {
    const m = perDay.get(date);
    if (!m) return { level: null, color: 'var(--accent)', label: 'Nothing logged' };
    const ids = [...m.keys()];
    const lines: string[] = [];
    for (const id of ids.slice(0, 6)) {
      const a = byId.get(id);
      if (a) lines.push(`${a.name}: ${formatValue(a, m.get(id)!)}`);
    }
    if (ids.length > 6) lines.push(`+${ids.length - 6} more`);
    return {
      level: Math.min(4, Math.max(1, Math.ceil((ids.length / denom) * 4))),
      color: 'var(--accent)',
      label: `${ids.length} of ${activeCount > 0 ? activeCount : ids.length} activities logged`,
      lines,
      badge: String(ids.length),
      dots: ids.map((id) => byId.get(id)?.color ?? '#64748b'),
    };
  };
}

/** Activity calendar: colour is the activity's own, intensity is relative to its target (or busiest day). */
export function activityCells(activity: Activity, entries: Entry[]): (date: string) => CellInfo {
  const totals = dayTotalMap(entries, activity.id);
  const sessions = new Map<string, number>();
  for (const e of entries) if (e.activity_id === activity.id) sessions.set(e.entry_date, (sessions.get(e.entry_date) ?? 0) + 1);
  let max = 0;
  for (const t of totals.values()) max = Math.max(max, t);
  const target = formatTarget(activity);

  return (date) => {
    const total = totals.get(date);
    if (total === undefined) return { level: null, color: activity.color, label: 'Not logged' };
    const level = intensityLevel(activity, total, max);
    const lines: string[] = [];
    let label: string;
    if (activity.tracking_type === 'checkbox') {
      label = total >= 1 ? 'Done' : 'Marked not done';
    } else {
      label = formatValue(activity, total);
      const n = sessions.get(date) ?? 0;
      if (n > 1) lines.push(`${n} sessions`);
      const p = targetProgress(activity, total);
      if (p !== null && target) {
        const met = goalMet(activity, total);
        lines.push(
          activity.direction === 'negative'
            ? `${pct(p)} of the ${target.replace('max ', '')} limit (${met ? 'within' : 'over'})`
            : `${pct(p)} of the ${target} target`,
        );
      }
    }
    return {
      level,
      color: activity.color,
      label,
      lines,
      badge:
        activity.tracking_type === 'checkbox'
          ? total >= 1
            ? 'Done'
            : 'No'
          : activity.tracking_type === 'duration'
            ? formatValue(activity, total)
            : formatNumber(total),
    };
  };
}
