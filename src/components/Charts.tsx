import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Activity, DateRange, Entry } from '../lib/types';
import {
  buildSeries,
  dayTotalMap,
  summarizeActivity,
  type DistributionItem,
  type Granularity,
  type MetricGroup,
} from '../lib/analytics';
import { eachDay, formatDateShort } from '../lib/dates';
import { formatMinutes, formatNumber, formatValue, pct } from '../lib/format';

const MAX_SERIES = 8;
const OTHER_ID = '__other';
const OTHER_COLOR = '#9b9a93';
const AXIS = { fill: 'var(--text-3)', fontSize: 12 };

function fmtTick(group: MetricGroup, v: number): string {
  if (group.kind === 'time') return v >= 60 ? `${+(v / 60).toFixed(1)}h` : `${v}m`;
  return formatNumber(v, 1);
}

interface TipPayload {
  dataKey: string;
  value?: number;
}

export function TrendChart({
  group,
  entries,
  range,
  granularity,
  weekStartsOn,
}: {
  group: MetricGroup;
  entries: Entry[];
  range: DateRange;
  granularity: Granularity;
  weekStartsOn: 0 | 1;
}) {
  const { acts, points } = useMemo(() => {
    const all = group.activities;
    const raw = buildSeries(all, entries, range, granularity, weekStartsOn);
    if (all.length <= MAX_SERIES) return { acts: all, points: raw };
    const ranked = [...all]
      .map((a) => ({ a, t: summarizeActivity(a, entries, range).total }))
      .sort((x, y) => y.t - x.t);
    const keep = ranked.slice(0, MAX_SERIES - 1).map((r) => r.a);
    const rest = ranked.slice(MAX_SERIES - 1).map((r) => r.a);
    const other: Activity = { ...all[0], id: OTHER_ID, name: `Other (${rest.length} activities)`, color: OTHER_COLOR, icon: null };
    const folded = raw.map((p) => {
      const values: Record<string, number> = {};
      let sum: number | undefined;
      for (const [id, v] of Object.entries(p.values)) {
        if (rest.some((r) => r.id === id)) sum = (sum ?? 0) + v;
        else values[id] = v;
      }
      if (sum !== undefined) values[OTHER_ID] = sum;
      return { ...p, values };
    });
    return { acts: [...keep, other], points: folded };
  }, [group.activities, entries, range, granularity, weekStartsOn]);
  const data = useMemo(
    () =>
      points.map((p) => ({
        key: p.key,
        label:
          granularity === 'day' ? formatDateShort(p.start) : `${formatDateShort(p.start)} - ${formatDateShort(p.end)}`,
        tick: formatDateShort(p.start),
        ...p.values,
      })),
    [points, granularity],
  );
  const anyData = points.some((p) => Object.keys(p.values).length > 0);
  const byId = new Map(acts.map((a) => [a.id, a]));
  const yLabel = group.kind === 'time' ? 'Time' : group.kind === 'count' ? group.unit : 'Habits done';

  if (!anyData) {
    return (
      <p className="muted" style={{ padding: '30px 0', textAlign: 'center' }}>
        No {group.kind === 'time' ? 'time' : group.kind === 'count' ? group.unit : 'check-ins'} logged in this period.
      </p>
    );
  }

  return (
    <div>
      <div className="legend" aria-label="Legend" style={{ marginBottom: 8 }}>
        {acts.map((a) => (
          <span key={a.id}>
            <i className="dot" style={{ background: a.color }} />
            {a.name}
          </span>
        ))}
      </div>
      <div className="chart-box" role="img" aria-label={`${yLabel} per ${granularity}, stacked by activity`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="tick" tick={AXIS} tickLine={false} axisLine={{ stroke: 'var(--border-strong)' }} minTickGap={22} />
            <YAxis
              tick={AXIS}
              tickLine={false}
              axisLine={false}
              width={44}
              allowDecimals={group.kind === 'count'}
              tickFormatter={(v: number) => fmtTick(group, v)}
            />
            <Tooltip
              cursor={{ fill: 'var(--surface-2)', opacity: 0.6 }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0].payload as { label: string } & Record<string, number | undefined>;
                const rows = (payload as unknown as TipPayload[]).filter((p) => p.value !== undefined);
                const total = rows.reduce((s, p) => s + (p.value ?? 0), 0);
                return (
                  <div className="chart-tip">
                    <div className="t">{row.label ?? String(label)}</div>
                    {rows.length === 0 && <div className="faint">No data logged</div>}
                    {rows.map((p) => {
                      const a = byId.get(p.dataKey);
                      if (!a) return null;
                      return (
                        <div className="r" key={p.dataKey}>
                          <span>
                            <i className="dot" style={{ background: a.color, marginRight: 6 }} />
                            {a.name}
                          </span>
                          <strong className="tabular">
                            {group.kind === 'checkbox' ? `${p.value} done` : formatValue(a, p.value ?? 0)}
                          </strong>
                        </div>
                      );
                    })}
                    {rows.length > 1 && group.kind !== 'checkbox' && (
                      <div className="r" style={{ borderTop: '1px solid var(--border)', marginTop: 4, paddingTop: 4 }}>
                        <span>Total</span>
                        <strong className="tabular">
                          {group.kind === 'time' ? formatMinutes(total) : `${formatNumber(total)} ${group.unit}`}
                        </strong>
                      </div>
                    )}
                  </div>
                );
              }}
            />
            {acts.map((a, i) => (
              <Bar
                key={a.id}
                dataKey={a.id}
                stackId="s"
                fill={a.color}
                stroke="var(--surface)"
                strokeWidth={2}
                radius={i === acts.length - 1 ? [4, 4, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function Distribution({ items: all }: { items: DistributionItem[] }) {
  if (all.length === 0) {
    return <p className="muted">No time logged in this period.</p>;
  }
  const total = all.reduce((s, i) => s + i.minutes, 0);
  let items = all;
  if (all.length > MAX_SERIES) {
    const rest = all.slice(MAX_SERIES - 1);
    const minutes = rest.reduce((s, i) => s + i.minutes, 0);
    items = [
      ...all.slice(0, MAX_SERIES - 1),
      {
        activity: { ...all[0].activity, id: OTHER_ID, name: `Other (${rest.length} activities)`, color: OTHER_COLOR },
        minutes,
        share: minutes / total,
      },
    ];
  }
  return (
    <div className="stack">
      <div
        role="img"
        aria-label={`Share of ${formatMinutes(total)} across ${items.length} activities`}
        style={{ display: 'flex', gap: 2, height: 16 }}
      >
        {items.map((i) => (
          <span
            key={i.activity.id}
            title={`${i.activity.name}: ${pct(i.share)}`}
            style={{
              flex: i.minutes,
              background: i.activity.color,
              borderRadius: 3,
              minWidth: 3,
            }}
          />
        ))}
      </div>
      <table className="data">
        <thead>
          <tr>
            <th>Activity</th>
            <th className="num">Time</th>
            <th className="num">Share</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.activity.id}>
              <td>
                <span className="name-cell">
                  <i className="dot" style={{ background: i.activity.color }} />
                  {i.activity.name}
                </span>
              </td>
              <td className="num tabular">{formatMinutes(i.minutes)}</td>
              <td className="num tabular">{pct(i.share)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Tiny bar sparkline: days without entries draw nothing; a logged zero draws a faint tick. */
export function Sparkline({
  activity,
  entries,
  range,
  days = 21,
}: {
  activity: Activity;
  entries: Entry[];
  range: DateRange;
  days?: number;
}) {
  const totals = useMemo(() => dayTotalMap(entries, activity.id), [entries, activity.id]);
  const all = eachDay(range.from, range.to);
  const slice = all.slice(-days);
  const max = Math.max(1, ...slice.map((d) => totals.get(d) ?? 0));
  const w = 4;
  const gap = 1;
  const h = 24;
  return (
    <svg
      width={slice.length * (w + gap)}
      height={h}
      role="img"
      aria-label={`${activity.name}: last ${slice.length} days`}
      style={{ display: 'block' }}
    >
      {slice.map((d, i) => {
        const t = totals.get(d);
        if (t === undefined) return null;
        const bh = t <= 0 ? 1.5 : Math.max(2, (t / max) * h);
        return (
          <rect
            key={d}
            x={i * (w + gap)}
            y={h - bh}
            width={w}
            height={bh}
            rx={1}
            fill={t <= 0 ? 'var(--text-3)' : activity.color}
          />
        );
      })}
    </svg>
  );
}
