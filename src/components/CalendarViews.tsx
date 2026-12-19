import { useState, type CSSProperties, type ReactNode } from 'react';
import {
  addDays,
  eachDay,
  endOfMonth,
  formatDateLong,
  formatWeekdayShort,
  startOfMonth,
  startOfWeek,
} from '../lib/dates';

export interface CellInfo {
  /** null = not logged, 0 = logged with zero / not done, 1-4 = intensity */
  level: number | null;
  color: string;
  /** short plain-text description, also used as the accessible name */
  label: string;
  /** extra tooltip lines */
  lines?: string[];
  /** compact text for month cells */
  badge?: string;
  dots?: string[];
}

interface Tip {
  x: number;
  y: number;
  title: string;
  lines: string[];
}

function useTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const show = (el: HTMLElement, title: string, lines: string[]) => {
    const r = el.getBoundingClientRect();
    setTip({ x: Math.min(window.innerWidth - 270, Math.max(8, r.left + r.width / 2 - 100)), y: r.top - 8, title, lines });
  };
  const node = tip ? (
    <div className="tooltip" role="tooltip" style={{ left: tip.x, top: tip.y, transform: 'translateY(-100%)' }}>
      <b>{tip.title}</b>
      {tip.lines.map((l, i) => (
        <span key={i}>{l}</span>
      ))}
    </div>
  ) : null;
  return { show, hide: () => setTip(null), node };
}

const SHORT_MONTH = (d: string) =>
  new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));

export function Heatmap({
  from,
  to,
  today,
  weekStartsOn,
  info,
  selected,
  onSelect,
}: {
  from: string;
  to: string;
  today: string;
  weekStartsOn: 0 | 1;
  info: (date: string) => CellInfo;
  selected?: string | null;
  onSelect: (date: string) => void;
}) {
  const { show, hide, node } = useTip();
  const gridStart = startOfWeek(from, weekStartsOn);
  const days = eachDay(gridStart, to);
  const weeks = Math.ceil(days.length / 7);

  const monthLabels: Array<{ col: number; text: string }> = [];
  let lastMonth = '';
  for (let w = 0; w < weeks; w++) {
    const d = days[w * 7];
    const m = d.slice(0, 7);
    if (m !== lastMonth && d >= from) {
      monthLabels.push({ col: w, text: SHORT_MONTH(d) });
      lastMonth = m;
    }
  }

  const labels = monthLabels.filter((m, i) => i === monthLabels.length - 1 || monthLabels[i + 1].col - m.col >= 3);

  return (
    <div>
      <div className="heat-scroll">
        <div style={{ position: 'relative', height: 16, width: weeks * 16 }} aria-hidden>
          {labels.map((m) => (
            <span key={m.col} style={{ position: 'absolute', left: m.col * 16, fontSize: '0.7rem' }} className="faint">
              {m.text}
            </span>
          ))}
        </div>
        <div className="heat" role="grid" aria-label="Activity heatmap">
          {days.map((d) => {
            if (d < from) return <span key={d} className="cell pad" />;
            const future = d > today;
            const c = info(d);
            const cls = ['cell'];
            if (future) cls.push('future');
            else if (c.level === 0) cls.push('zero');
            if (d === today) cls.push('today');
            if (d === selected) cls.push('selected');
            const style = { ['--cell-color' as string]: c.color } as CSSProperties;
            return (
              <button
                key={d}
                type="button"
                className={cls.join(' ')}
                data-level={!future && c.level ? c.level : undefined}
                style={style}
                disabled={future}
                aria-label={`${formatDateLong(d)}: ${c.label}`}
                onClick={() => onSelect(d)}
                onMouseEnter={(e) => show(e.currentTarget, formatDateLong(d), [c.label, ...(c.lines ?? [])])}
                onFocus={(e) => show(e.currentTarget, formatDateLong(d), [c.label, ...(c.lines ?? [])])}
                onMouseLeave={hide}
                onBlur={hide}
              />
            );
          })}
        </div>
      </div>
      {node}
    </div>
  );
}

export function HeatLegend({ color }: { color: string }) {
  const style = { ['--cell-color' as string]: color } as CSSProperties;
  return (
    <div className="heat-legend" style={style} aria-label="Legend">
      <span className="cell" aria-hidden /> Not logged
      <span className="cell zero" aria-hidden /> Logged zero / not done
      <span style={{ marginLeft: 6 }}>Less</span>
      {[1, 2, 3, 4].map((l) => (
        <span key={l} className="cell" data-level={l} aria-hidden />
      ))}
      <span>More</span>
    </div>
  );
}

export function MonthCalendar({
  month,
  today,
  weekStartsOn,
  info,
  selected,
  onSelect,
}: {
  month: string;
  today: string;
  weekStartsOn: 0 | 1;
  info: (date: string) => CellInfo;
  selected?: string | null;
  onSelect: (date: string) => void;
}) {
  const { show, hide, node } = useTip();
  const first = startOfMonth(month);
  const last = endOfMonth(month);
  const gridStart = startOfWeek(first, weekStartsOn);
  const gridEnd = addDays(startOfWeek(last, weekStartsOn), 6);
  const days = eachDay(gridStart, gridEnd);

  const dow: ReactNode[] = [];
  for (let i = 0; i < 7; i++) {
    dow.push(
      <div key={i} className="dow" aria-hidden>
        {formatWeekdayShort((weekStartsOn + i) % 7)}
      </div>,
    );
  }

  return (
    <div>
      <div className="month" role="grid" aria-label="Month calendar">
        {dow}
        {days.map((d) => {
          const outside = d < first || d > last;
          if (outside) return <div key={d} className="day outside" aria-hidden />;
          const c = info(d);
          const future = d > today;
          const cls = ['day'];
          if (d === today) cls.push('today');
          if (d === selected) cls.push('selected');
          if (future) cls.push('is-future');
          const style = { ['--cell-color' as string]: c.color } as CSSProperties;
          return (
            <button
              key={d}
              type="button"
              className={cls.join(' ')}
              style={style}
              aria-label={`${formatDateLong(d)}: ${c.label}`}
              onClick={() => onSelect(d)}
              onMouseEnter={(e) => show(e.currentTarget, formatDateLong(d), [c.label, ...(c.lines ?? [])])}
              onFocus={(e) => show(e.currentTarget, formatDateLong(d), [c.label, ...(c.lines ?? [])])}
              onMouseLeave={hide}
              onBlur={hide}
            >
              <span className="n">{Number(d.slice(8))}</span>
              {c.badge && <span className="val">{c.badge}</span>}
              {c.dots && c.dots.length > 0 && (
                <span className="dots">
                  {c.dots.slice(0, 8).map((col, i) => (
                    <span key={i} className="dot" style={{ background: col, width: 8, height: 8 }} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {node}
    </div>
  );
}

