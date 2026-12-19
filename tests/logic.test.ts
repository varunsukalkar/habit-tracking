import { describe, it, expect } from 'vitest';
import type { Activity, Entry, StreakRule } from '../src/lib/types';
import {
  addDays,
  addMonths,
  diffDays,
  eachDay,
  endOfMonth,
  isValidDateStr,
  startOfMonth,
  startOfWeek,
  toDateStr,
  weekdayIndex,
} from '../src/lib/dates';
import {
  activityToFormValues,
  canChangeTrackingType,
  validateActivityForm,
  validateEntryValue,
  type ActivityFormValues,
} from '../src/lib/validation';
import {
  buildSeries,
  dayTotalMap,
  goalMet,
  intensityLevel,
  metricGroups,
  periodChange,
  summarizeActivity,
  timeDistribution,
} from '../src/lib/analytics';
import { activityDaySuccess, computeStreaks, isRuleUsable, successDays } from '../src/lib/streaks';
import { formatMinutes, formatValue } from '../src/lib/format';

let seq = 0;
function act(p: Partial<Activity>): Activity {
  seq++;
  return {
    id: `a${seq}`,
    user_id: 'u1',
    name: `Activity ${seq}`,
    category: null,
    tracking_type: 'duration',
    unit: 'minutes',
    daily_target: null,
    direction: 'positive',
    color: '#2a78d6',
    icon: null,
    notes_enabled: false,
    is_active: true,
    sort_order: seq,
    created_at: '',
    updated_at: '',
    ...p,
  };
}
function ent(activity: Activity, date: string, value: number): Entry {
  seq++;
  return {
    id: `e${seq}`,
    user_id: 'u1',
    activity_id: activity.id,
    tracking_type: activity.tracking_type,
    entry_date: date,
    value,
    notes: null,
    created_at: '',
    updated_at: '',
  };
}
function rule(p: Partial<StreakRule>): StreakRule {
  return { id: 'r1', user_id: 'u1', name: 'r', rule_type: 'any_log', activity_ids: [], created_at: '', updated_at: '', ...p };
}

describe('date helpers', () => {
  it('validates real calendar dates only', () => {
    expect(isValidDateStr('2024-02-29')).toBe(true);
    expect(isValidDateStr('2023-02-29')).toBe(false);
    expect(isValidDateStr('2024-13-01')).toBe(false);
    expect(isValidDateStr('2024-1-1')).toBe(false);
  });

  it('adds days across month, year and leap boundaries', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2024-12-31', 1)).toBe('2025-01-01');
    expect(addDays('2025-01-01', -1)).toBe('2024-12-31');
    expect(diffDays('2024-03-01', '2024-03-31')).toBe(30);
  });

  it('is stable across DST changes', () => {
    expect(eachDay('2024-03-09', '2024-03-12')).toEqual(['2024-03-09', '2024-03-10', '2024-03-11', '2024-03-12']);
    expect(eachDay('2024-11-02', '2024-11-05')).toHaveLength(4);
  });

  it('computes week and month boundaries', () => {
    expect(weekdayIndex('2024-05-15')).toBe(3); // Wednesday
    expect(startOfWeek('2024-05-15', 1)).toBe('2024-05-13');
    expect(startOfWeek('2024-05-15', 0)).toBe('2024-05-12');
    expect(startOfWeek('2024-05-12', 1)).toBe('2024-05-06');
    expect(startOfMonth('2024-05-15')).toBe('2024-05-01');
    expect(endOfMonth('2024-02-10')).toBe('2024-02-29');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-01');
    expect(addMonths('2024-01-15', -1)).toBe('2023-12-01');
  });

  it('formats local dates without timezone drift', () => {
    expect(toDateStr(new Date(2024, 4, 5, 23, 59))).toBe('2024-05-05');
    expect(toDateStr(new Date(2024, 4, 5, 0, 1))).toBe('2024-05-05');
  });
});

describe('activity validation', () => {
  const base: ActivityFormValues = {
    name: 'DSA practice',
    category: 'Work & learning',
    trackingType: 'count',
    unit: 'problems',
    target: '3',
    direction: 'positive',
    color: '#2A78D6',
    icon: null,
    notesEnabled: true,
  };

  it('accepts a valid count activity and normalizes it', () => {
    const r = validateActivityForm({ ...base, name: '  DSA   practice ' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toMatchObject({ name: 'DSA practice', unit: 'problems', daily_target: 3, color: '#2a78d6' });
    }
  });

  it('requires a name and, for counts, a unit', () => {
    const r = validateActivityForm({ ...base, name: '  ', unit: '' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['name', 'unit']);
  });

  it('stores duration targets in minutes whatever unit was typed', () => {
    const hours = validateActivityForm({ ...base, trackingType: 'duration', unit: 'hours', target: '1.5' });
    const mins = validateActivityForm({ ...base, trackingType: 'duration', unit: 'minutes', target: '90' });
    expect(hours.ok && hours.value.daily_target).toBe(90);
    expect(mins.ok && mins.value.daily_target).toBe(90);
  });

  it('rejects non-positive, non-numeric and over-24h targets', () => {
    for (const target of ['0', '-5', 'abc']) {
      expect(validateActivityForm({ ...base, target }).ok).toBe(false);
    }
    expect(validateActivityForm({ ...base, trackingType: 'duration', unit: 'hours', target: '25' }).ok).toBe(false);
  });

  it('treats an empty target as "no target" and ignores targets/units for checkboxes', () => {
    const none = validateActivityForm({ ...base, target: '' });
    expect(none.ok && none.value.daily_target).toBeNull();
    const box = validateActivityForm({ ...base, trackingType: 'checkbox', unit: 'x', target: '5' });
    expect(box.ok && box.value).toMatchObject({ unit: null, daily_target: null });
  });

  it('round-trips an activity through the form representation', () => {
    const a = act({ tracking_type: 'duration', unit: 'hours', daily_target: 90 });
    const form = activityToFormValues(a);
    expect(form.target).toBe('1.5');
    const back = validateActivityForm(form);
    expect(back.ok && back.value.daily_target).toBe(90);
  });

  it('locks the tracking type once entries exist', () => {
    expect(canChangeTrackingType(0)).toBe(true);
    expect(canChangeTrackingType(1)).toBe(false);
  });
});

describe('entry value validation', () => {
  const dur = act({ tracking_type: 'duration', unit: 'minutes' });
  const durH = act({ tracking_type: 'duration', unit: 'hours' });
  const cnt = act({ tracking_type: 'count', unit: 'pages' });
  const box = act({ tracking_type: 'checkbox', unit: null });

  it('rejects negative, empty and non-numeric values', () => {
    for (const a of [dur, cnt]) {
      expect(validateEntryValue(a, '-1').ok).toBe(false);
      expect(validateEntryValue(a, '').ok).toBe(false);
      expect(validateEntryValue(a, 'abc').ok).toBe(false);
    }
  });

  it('allows an explicit zero', () => {
    expect(validateEntryValue(cnt, '0')).toEqual({ ok: true, value: 0 });
  });

  it('converts hours to minutes and caps a single entry at 24h', () => {
    expect(validateEntryValue(durH, '1.5')).toEqual({ ok: true, value: 90 });
    expect(validateEntryValue(durH, '24').ok).toBe(true);
    expect(validateEntryValue(durH, '24.5').ok).toBe(false);
    expect(validateEntryValue(dur, '1441').ok).toBe(false);
  });

  it('accepts a decimal comma', () => {
    expect(validateEntryValue(cnt, '2,5')).toEqual({ ok: true, value: 2.5 });
  });

  it('allows only 0 or 1 for checkboxes', () => {
    expect(validateEntryValue(box, 1).ok).toBe(true);
    expect(validateEntryValue(box, 0).ok).toBe(true);
    expect(validateEntryValue(box, 2).ok).toBe(false);
  });
});

describe('analytics', () => {
  const study = act({ name: 'Study', tracking_type: 'duration', daily_target: 180 });
  const social = act({ name: 'Social', tracking_type: 'duration', daily_target: 45, direction: 'negative' });
  const pages = act({ name: 'Pages', tracking_type: 'count', unit: 'pages' });
  const problems = act({ name: 'Problems', tracking_type: 'count', unit: 'Problems', daily_target: 3 });
  const med = act({ name: 'Meditation', tracking_type: 'checkbox', unit: null });
  const range = { from: '2024-05-01', to: '2024-05-07' };

  it('sums multiple sessions per day and leaves unlogged days absent', () => {
    const entries = [ent(study, '2024-05-01', 60), ent(study, '2024-05-01', 90), ent(study, '2024-05-03', 200)];
    const m = dayTotalMap(entries, study.id);
    expect(m.get('2024-05-01')).toBe(150);
    expect(m.has('2024-05-02')).toBe(false);
  });

  it('computes averages over logged days only, never over the whole range', () => {
    const entries = [ent(study, '2024-05-01', 100), ent(study, '2024-05-03', 200)];
    const s = summarizeActivity(study, entries, range);
    expect(s.loggedDays).toBe(2);
    expect(s.total).toBe(300);
    expect(s.avgPerLoggedDay).toBe(150);
    expect(s.goalDays).toBe(2);
    expect(s.goalMetDays).toBe(1);
    expect(s.goalRate).toBe(0.5);
  });

  it('reports no data (null) instead of zero when nothing was logged', () => {
    const s = summarizeActivity(study, [], range);
    expect(s.hasData).toBe(false);
    expect(s.avgPerLoggedDay).toBeNull();
    expect(s.goalRate).toBeNull();
    expect(s.lastLogged).toBeNull();
  });

  it('keeps an explicit zero as data', () => {
    const s = summarizeActivity(social, [ent(social, '2024-05-02', 0)], range);
    expect(s.hasData).toBe(true);
    expect(s.avgPerLoggedDay).toBe(0);
    expect(s.goalRate).toBe(1); // 0 minutes is within a 45 minute limit
  });

  it('treats negative-direction targets as limits', () => {
    expect(goalMet(social, 30)).toBe(true);
    expect(goalMet(social, 90)).toBe(false);
    expect(goalMet(social, undefined)).toBeNull();
    expect(goalMet(study, 200)).toBe(true);
  });

  it('returns no goal judgement for activities without a target', () => {
    expect(goalMet(pages, 20)).toBeNull();
    expect(summarizeActivity(pages, [ent(pages, '2024-05-01', 20)], range).goalRate).toBeNull();
  });

  it('computes checkbox completion over logged days only', () => {
    const entries = [ent(med, '2024-05-01', 1), ent(med, '2024-05-02', 1), ent(med, '2024-05-03', 0)];
    const s = summarizeActivity(med, entries, range);
    expect(s.loggedDays).toBe(3);
    expect(s.total).toBe(2);
    expect(s.goalRate).toBeCloseTo(2 / 3);
  });

  it('ignores entries outside the range and other activities', () => {
    const entries = [ent(study, '2024-04-30', 999), ent(pages, '2024-05-02', 5)];
    expect(summarizeActivity(study, entries, range).hasData).toBe(false);
  });

  it('never mixes incompatible units in one group', () => {
    const groups = metricGroups([study, social, pages, problems, med]);
    const keys = groups.map((g) => g.key);
    expect(keys).toEqual(['time', 'count:pages', 'count:problems', 'checkbox']);
    expect(groups[0].activities.map((a) => a.name)).toEqual(['Study', 'Social']);
    const pagesAndMore = metricGroups([pages, act({ tracking_type: 'count', unit: ' PAGES ' })]);
    expect(pagesAndMore).toHaveLength(1);
  });

  it('buckets weekly totals by the chosen week start and omits unlogged buckets', () => {
    const r = { from: '2024-05-06', to: '2024-05-26' }; // Mon..Sun x3
    const entries = [ent(study, '2024-05-07', 60), ent(study, '2024-05-08', 30), ent(study, '2024-05-21', 45)];
    const weeks = buildSeries([study], entries, r, 'week', 1);
    expect(weeks.map((w) => w.key)).toEqual(['2024-05-06', '2024-05-13', '2024-05-20']);
    expect(weeks[0].values[study.id]).toBe(90);
    expect(weeks[1].values[study.id]).toBeUndefined();
    expect(weeks[2].values[study.id]).toBe(45);
  });

  it('builds daily series with one point per day', () => {
    const pts = buildSeries([study], [ent(study, '2024-05-02', 10)], range, 'day', 1);
    expect(pts).toHaveLength(7);
    expect(pts[1].values[study.id]).toBe(10);
    expect(pts[0].values[study.id]).toBeUndefined();
  });

  it('computes time distribution for duration activities only', () => {
    const entries = [ent(study, '2024-05-01', 150), ent(social, '2024-05-01', 50), ent(pages, '2024-05-01', 500)];
    const d = timeDistribution([study, social, pages], entries, range);
    expect(d.map((i) => i.activity.name)).toEqual(['Study', 'Social']);
    expect(d[0].share).toBeCloseTo(0.75);
  });

  it('compares with the previous period only when there is data to compare', () => {
    const r = { from: '2024-05-08', to: '2024-05-14' };
    const entries = [ent(study, '2024-05-02', 100), ent(study, '2024-05-09', 150)];
    expect(periodChange(study, entries, r)?.change).toBeCloseTo(0.5);
    expect(periodChange(study, [ent(study, '2024-05-09', 150)], r)?.change).toBeNull();
    expect(periodChange(study, [], r)).toBeNull();
  });

  it('maps heatmap intensity relative to target or the busiest day', () => {
    expect(intensityLevel(study, undefined, 100)).toBeNull();
    expect(intensityLevel(study, 0, 100)).toBe(0);
    expect(intensityLevel(study, 180, 400)).toBe(4);
    expect(intensityLevel(study, 45, 400)).toBe(1);
    expect(intensityLevel(pages, 50, 100)).toBe(2);
    expect(intensityLevel(med, 1, 1)).toBe(4);
    expect(intensityLevel(med, 0, 1)).toBe(0);
  });

  it('formats values by tracking type', () => {
    expect(formatMinutes(95)).toBe('1h 35m');
    expect(formatMinutes(120)).toBe('2h');
    expect(formatValue(pages, 20)).toBe('20 pages');
    expect(formatValue(med, 1)).toBe('Done');
  });
});

describe('streaks', () => {
  const gym = act({ name: 'Gym', tracking_type: 'duration', daily_target: 60 });
  const read = act({ name: 'Read', tracking_type: 'count', unit: 'pages' });
  const med = act({ name: 'Meditate', tracking_type: 'checkbox', unit: null });
  const today = '2024-05-10';

  it('any_log: any entry counts, gaps break the streak', () => {
    const entries = [
      ent(gym, '2024-05-10', 10),
      ent(read, '2024-05-09', 1),
      ent(med, '2024-05-08', 0),
      ent(gym, '2024-05-05', 10),
      ent(gym, '2024-05-04', 10),
    ];
    const s = computeStreaks(successDays(rule({ rule_type: 'any_log' }), [gym, read, med], entries), today);
    expect(s.current).toBe(3);
    expect(s.longest).toBe(3);
    expect(s.todayDone).toBe(true);
  });

  it('does not break the current streak just because today has no entries yet', () => {
    const entries = [ent(gym, '2024-05-09', 10), ent(gym, '2024-05-08', 10)];
    const s = computeStreaks(successDays(rule({}), [gym], entries), today);
    expect(s.current).toBe(2);
    expect(s.todayDone).toBe(false);
  });

  it('resets to zero when yesterday was missed', () => {
    const s = computeStreaks(successDays(rule({}), [gym], [ent(gym, '2024-05-07', 10)]), today);
    expect(s.current).toBe(0);
    expect(s.longest).toBe(1);
  });

  it('activity_goal: only days that reach the target count', () => {
    const entries = [
      ent(gym, '2024-05-10', 30),
      ent(gym, '2024-05-10', 40), // 70 total, session sum meets the 60 minute goal
      ent(gym, '2024-05-09', 59), // below target: not a success
      ent(gym, '2024-05-08', 120),
    ];
    const r = rule({ rule_type: 'activity_goal', activity_ids: [gym.id] });
    const days = successDays(r, [gym], entries);
    expect([...days].sort()).toEqual(['2024-05-08', '2024-05-10']);
    const s = computeStreaks(days, today);
    expect(s.current).toBe(1);
    expect(s.longest).toBe(1);
  });

  it('activity_goal without a target: any positive value counts; zero does not', () => {
    expect(activityDaySuccess(read, 5)).toBe(true);
    expect(activityDaySuccess(read, 0)).toBe(false);
    expect(activityDaySuccess(read, undefined)).toBe(false);
  });

  it('checkbox goals: done counts, skipped does not', () => {
    const entries = [ent(med, '2024-05-10', 1), ent(med, '2024-05-09', 0), ent(med, '2024-05-08', 1)];
    const r = rule({ rule_type: 'activity_goal', activity_ids: [med.id] });
    const s = computeStreaks(successDays(r, [med], entries), today);
    expect(s.current).toBe(1);
  });

  it('all_goals: every chosen activity must succeed on the same day', () => {
    const entries = [
      ent(gym, '2024-05-10', 60),
      ent(med, '2024-05-10', 1),
      ent(gym, '2024-05-09', 60), // meditation missing
      ent(med, '2024-05-08', 1),
      ent(gym, '2024-05-08', 61),
    ];
    const r = rule({ rule_type: 'all_goals', activity_ids: [gym.id, med.id] });
    const days = successDays(r, [gym, med], entries);
    expect([...days].sort()).toEqual(['2024-05-08', '2024-05-10']);
  });

  it('negative habits: staying within the limit is a success', () => {
    const social = act({ tracking_type: 'duration', daily_target: 45, direction: 'negative' });
    expect(activityDaySuccess(social, 30)).toBe(true);
    expect(activityDaySuccess(social, 0)).toBe(true);
    expect(activityDaySuccess(social, 46)).toBe(false);
    expect(activityDaySuccess(social, undefined)).toBe(false);
  });

  it('finds the longest streak anywhere in history', () => {
    const dates = ['2024-04-01', '2024-04-02', '2024-04-03', '2024-04-04', '2024-04-10', '2024-04-11'];
    const s = computeStreaks(new Set(dates), today);
    expect(s.longest).toBe(4);
    expect(s.longestEnd).toBe('2024-04-04');
    expect(s.current).toBe(0);
  });

  it('flags rules that point at deleted activities as unusable and yields no success days', () => {
    const r = rule({ rule_type: 'activity_goal', activity_ids: ['gone'] });
    expect(isRuleUsable(r, [gym])).toBe(false);
    expect(successDays(r, [gym], [ent(gym, today, 100)]).size).toBe(0);
    expect(isRuleUsable(rule({}), [])).toBe(true);
  });
});
