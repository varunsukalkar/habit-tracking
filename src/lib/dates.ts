/** All dates are plain `YYYY-MM-DD` strings in the user's local calendar; math runs in UTC to dodge DST. */
const RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

function parse(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fmt(d: Date): string {
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isValidDateStr(s: string): boolean {
  if (!RE.test(s)) return false;
  return fmt(parse(s)) === s;
}

export function toDateStr(d: Date): string {
  const y = String(d.getFullYear()).padStart(4, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayStr(now: Date = new Date()): string {
  return toDateStr(now);
}

export function addDays(s: string, n: number): string {
  return fmt(new Date(parse(s).getTime() + n * DAY_MS));
}

/** Days from a to b (b - a). */
export function diffDays(a: string, b: string): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / DAY_MS);
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** 0 = Sunday ... 6 = Saturday */
export function weekdayIndex(s: string): number {
  return parse(s).getUTCDay();
}

export function startOfWeek(s: string, weekStartsOn: 0 | 1): string {
  const diff = (weekdayIndex(s) - weekStartsOn + 7) % 7;
  return addDays(s, -diff);
}

export function startOfMonth(s: string): string {
  return `${s.slice(0, 7)}-01`;
}

export function endOfMonth(s: string): string {
  const d = parse(startOfMonth(s));
  return fmt(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
}

export function addMonths(s: string, n: number): string {
  const d = parse(startOfMonth(s));
  return fmt(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
}

export function isFuture(s: string, today: string = todayStr()): boolean {
  return s > today;
}

export function formatDateLong(s: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(parse(s));
}

export function formatDateShort(s: string): string {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(parse(s));
}

export function formatMonthYear(s: string): string {
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(parse(s));
}

export function formatWeekdayShort(index: number): string {
  // 2023-01-01 was a Sunday
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2023, 0, 1 + index)),
  );
}
