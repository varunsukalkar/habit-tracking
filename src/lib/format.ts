import type { Activity, DurationUnit } from './types';

export function formatNumber(n: number, maxDecimals = 2): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: maxDecimals }).format(n);
}

export function minutesToUnit(minutes: number, unit: DurationUnit): number {
  return unit === 'hours' ? minutes / 60 : minutes;
}

export function unitToMinutes(value: number, unit: DurationUnit): number {
  return unit === 'hours' ? value * 60 : value;
}

export function durationUnit(a: Pick<Activity, 'unit'>): DurationUnit {
  return a.unit === 'hours' ? 'hours' : 'minutes';
}

/** 95 -> "1h 35m", 45 -> "45m", 120 -> "2h" */
export function formatMinutes(total: number): string {
  const rounded = Math.round(total);
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatValue(a: Pick<Activity, 'tracking_type' | 'unit'>, value: number): string {
  switch (a.tracking_type) {
    case 'duration':
      return formatMinutes(value);
    case 'count':
      return `${formatNumber(value)} ${a.unit ?? ''}`.trim();
    case 'checkbox':
      return value === 1 ? 'Done' : 'Not done';
  }
}

export function unitLabel(a: Pick<Activity, 'tracking_type' | 'unit'>): string {
  if (a.tracking_type === 'duration') return a.unit === 'hours' ? 'hours' : 'minutes';
  if (a.tracking_type === 'count') return a.unit ?? '';
  return '';
}

export function formatTarget(
  a: Pick<Activity, 'tracking_type' | 'unit' | 'daily_target' | 'direction'>,
): string | null {
  if (a.daily_target == null || a.tracking_type === 'checkbox') return null;
  const base = formatValue(a, a.daily_target);
  return a.direction === 'negative' ? `max ${base}/day` : `${base}/day`;
}

export function pct(n: number, digits = 0): string {
  return `${(n * 100).toFixed(digits)}%`;
}
