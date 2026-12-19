import type { Activity, ActivityInput, Direction, TrackingType } from './types';
import { minutesToUnit, unitToMinutes, durationUnit } from './format';

export const MAX_ACTIVITIES = 100;
export const MAX_DURATION_MINUTES = 1440;
export const MAX_COUNT = 1_000_000;
export const MAX_NOTES = 500;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Raw values as typed into the activity form (target is in the form's selected unit). */
export interface ActivityFormValues {
  name: string;
  category: string;
  trackingType: TrackingType;
  /** 'minutes' | 'hours' for duration, free text for count */
  unit: string;
  target: string;
  direction: Direction;
  color: string;
  icon: string | null;
  notesEnabled: boolean;
}

export type FormErrors = Partial<Record<'name' | 'category' | 'unit' | 'target' | 'color', string>>;

export type ActivityValidation = { ok: true; value: ActivityInput } | { ok: false; errors: FormErrors };

function parseNumber(raw: string): number {
  const t = raw.trim().replace(',', '.');
  if (t === '') return NaN;
  return Number(t);
}

export function validateActivityForm(f: ActivityFormValues): ActivityValidation {
  const errors: FormErrors = {};
  const name = f.name.trim().replace(/\s+/g, ' ');
  if (!name) errors.name = 'Give the activity a name, e.g. "DSA practice".';
  else if (name.length > 80) errors.name = 'Keep the name under 80 characters.';

  const category = f.category.trim();
  if (category.length > 40) errors.category = 'Keep the category under 40 characters.';

  if (!COLOR_RE.test(f.color)) errors.color = 'Pick a valid color.';

  let unit: string | null = null;
  let target: number | null = null;
  const targetRaw = f.target.trim();

  if (f.trackingType === 'duration') {
    unit = f.unit === 'hours' ? 'hours' : 'minutes';
    if (targetRaw !== '') {
      const n = parseNumber(targetRaw);
      if (!Number.isFinite(n) || n <= 0) errors.target = 'Enter a number greater than zero, or leave it empty.';
      else {
        const minutes = unitToMinutes(n, unit as 'minutes' | 'hours');
        if (minutes > MAX_DURATION_MINUTES) errors.target = 'A daily target cannot exceed 24 hours.';
        else target = Math.round(minutes * 1000) / 1000;
      }
    }
  } else if (f.trackingType === 'count') {
    unit = f.unit.trim().replace(/\s+/g, ' ');
    if (!unit) errors.unit = 'Say what you are counting, e.g. pages, problems or glasses.';
    else if (unit.length > 30) errors.unit = 'Keep the unit under 30 characters.';
    if (targetRaw !== '') {
      const n = parseNumber(targetRaw);
      if (!Number.isFinite(n) || n <= 0) errors.target = 'Enter a number greater than zero, or leave it empty.';
      else if (n > MAX_COUNT) errors.target = 'That target is too large.';
      else target = n;
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      category: category || null,
      tracking_type: f.trackingType,
      unit,
      daily_target: f.trackingType === 'checkbox' ? null : target,
      direction: f.direction,
      color: f.color.toLowerCase(),
      icon: f.icon,
      notes_enabled: f.notesEnabled,
    },
  };
}

export function activityToFormValues(a: Activity): ActivityFormValues {
  let target = '';
  if (a.daily_target != null) {
    if (a.tracking_type === 'duration') {
      const v = minutesToUnit(a.daily_target, durationUnit(a));
      target = String(Math.round(v * 1000) / 1000);
    } else target = String(a.daily_target);
  }
  return {
    name: a.name,
    category: a.category ?? '',
    trackingType: a.tracking_type,
    unit: a.tracking_type === 'duration' ? durationUnit(a) : (a.unit ?? ''),
    target,
    direction: a.direction,
    color: a.color,
    icon: a.icon,
    notesEnabled: a.notes_enabled,
  };
}

export type EntryValidation = { ok: true; value: number } | { ok: false; error: string };

/**
 * Converts a typed value (in the activity's display unit) into the canonical stored value.
 * Zero is allowed: it is a real "I did none" reading, unlike a missing entry.
 */
export function validateEntryValue(
  activity: Pick<Activity, 'tracking_type' | 'unit'>,
  raw: string | number,
): EntryValidation {
  if (activity.tracking_type === 'checkbox') {
    const n = typeof raw === 'number' ? raw : Number(raw);
    return n === 0 || n === 1
      ? { ok: true, value: n }
      : { ok: false, error: 'Checkbox entries are either done or not done.' };
  }
  const n = typeof raw === 'number' ? raw : parseNumber(raw);
  if (!Number.isFinite(n)) return { ok: false, error: 'Enter a number.' };
  if (n < 0) return { ok: false, error: 'Values cannot be negative.' };

  if (activity.tracking_type === 'duration') {
    const minutes = Math.round(unitToMinutes(n, durationUnit(activity)) * 1000) / 1000;
    if (minutes > MAX_DURATION_MINUTES) return { ok: false, error: 'A single entry cannot be longer than 24 hours.' };
    return { ok: true, value: minutes };
  }
  if (n > MAX_COUNT) return { ok: false, error: 'That number is too large.' };
  return { ok: true, value: n };
}

export function validateNotes(notes: string): string | null {
  return notes.length > MAX_NOTES ? `Notes can be at most ${MAX_NOTES} characters.` : null;
}

/** Tracking type is locked once entries exist (also enforced by a DB trigger). */
export function canChangeTrackingType(entryCount: number): boolean {
  return entryCount === 0;
}
