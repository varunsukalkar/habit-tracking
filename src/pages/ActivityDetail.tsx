import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAppData } from '../data/AppData';
import { useEntries } from '../data/useEntries';
import { addDays, diffDays, formatDateLong, todayStr } from '../lib/dates';
import { dayTotalMap, metricGroups, summarizeActivity, type Granularity } from '../lib/analytics';
import { computeStreaks, successDays } from '../lib/streaks';
import { formatTarget, formatValue, pct } from '../lib/format';
import { Heatmap, HeatLegend } from '../components/CalendarViews';
import { activityCells } from '../components/cellInfo';
import { TrendChart } from '../components/Charts';
import DayPanel from '../components/DayPanel';
import { Badge } from '../components/icons';
import { EmptyState, ErrorBanner, PageHead, Spinner, useToast } from '../components/ui';

export default function ActivityDetail() {
  const { id } = useParams();
  const { activities, settings, setArchived } = useAppData();
  const toast = useToast();
  const activity = activities.find((a) => a.id === id);
  const today = todayStr();
  const from = addDays(today, -364);
  const [selected, setSelected] = useState<string | null>(null);
  const [gran, setGran] = useState<Granularity>('week');

  const { entries, loading, error, reload } = useEntries(from, today, activity?.id);
  const info = useMemo(() => (activity ? activityCells(activity, entries) : () => ({ level: null, color: '#999', label: '' })), [activity, entries]);

  if (!activity) {
    return (
      <EmptyState icon={<ArrowLeft size={22} />} title="Activity not found" action={<Link className="btn" to="/activities">Back to activities</Link>}>
        It may have been deleted, or it belongs to a different account.
      </EmptyState>
    );
  }

  const range = { from, to: today };
  const s = summarizeActivity(activity, entries, range);
  const s30 = summarizeActivity(activity, entries, { from: addDays(today, -29), to: today });
  const goalRule = { id: 'tmp', user_id: '', name: '', rule_type: 'activity_goal' as const, activity_ids: [activity.id], created_at: '', updated_at: '' };
  const streak = computeStreaks(successDays(goalRule, [activity], entries), today);
  const group = metricGroups([activity])[0];
  const target = formatTarget(activity);
  const days = [...dayTotalMap(entries, activity.id).entries()].sort(([a], [b]) => b.localeCompare(a));
  const isBox = activity.tracking_type === 'checkbox';

  async function toggleArchive() {
    try {
      await setArchived(activity!.id, activity!.is_active);
      toast.success(activity!.is_active ? 'Archived. History is kept.' : 'Restored');
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="stack-lg">
      <Link to="/activities" className="small row" style={{ width: 'fit-content' }}>
        <ArrowLeft size={14} aria-hidden /> All activities
      </Link>
      <PageHead
        title={activity.name}
        subtitle={
          <span className="row wrap" style={{ gap: 8 }}>
            <Badge color={activity.color} icon={activity.icon} name={activity.name} size="sm" />
            {activity.category ?? 'No category'} · {activity.tracking_type}
            {activity.tracking_type === 'count' && activity.unit ? ` (${activity.unit})` : ''} · {target ? target : 'no target'}
            {!activity.is_active && <span className="tag warn">Archived</span>}
          </span>
        }
        actions={
          <>
            <button className="btn" onClick={() => void toggleArchive()}>
              {activity.is_active ? 'Archive' : 'Restore'}
            </button>
            {activity.is_active && (
              <Link className="btn primary" to="/log">
                Log
              </Link>
            )}
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => void reload()} />}
      {loading && <Spinner label="Loading history" />}

      {loading ? null : !error && entries.length === 0 ? (
        <EmptyState icon={<ArrowLeft size={22} />} title="No history yet">
          Nothing has been logged for {activity.name} in the last 12 months. It will appear here as soon as you log it.
        </EmptyState>
      ) : (
        <>
          <section className="kpis" aria-label="Summary for the last 12 months">
            <div className="kpi">
              <div className="v">{s.loggedDays}</div>
              <div className="l">days logged (12 months)</div>
            </div>
            <div className="kpi">
              <div className="v">{isBox ? `${s.total}` : s.hasData ? formatValue(activity, s.total) : '-'}</div>
              <div className="l">{isBox ? 'days marked done' : 'total (12 months)'}</div>
            </div>
            {!isBox && (
              <div className="kpi">
                <div className="v">{s30.avgPerLoggedDay !== null ? formatValue(activity, s30.avgPerLoggedDay) : '-'}</div>
                <div className="l">average per logged day (30 days)</div>
              </div>
            )}
            <div className="kpi">
              <div className="v">{s.goalRate !== null ? pct(s.goalRate) : '-'}</div>
              <div className="l">
                {s.goalRate !== null
                  ? `${s.goalMetDays} of ${s.goalDays} logged days ${isBox ? 'done' : activity.direction === 'negative' ? 'within limit' : 'met target'}`
                  : 'no target to measure against'}
              </div>
            </div>
            <div className="kpi">
              <div className="v">
                {streak.current} <span className="faint" style={{ fontSize: '1rem' }}>/ best {streak.longest}</span>
              </div>
              <div className="l">
                day streak ({isBox ? 'marked done' : target ? 'goal met' : 'logged'})
              </div>
            </div>
          </section>

          <section className="card stack" aria-label="History calendar">
            <h2>History</h2>
            <Heatmap from={from} to={today} today={today} weekStartsOn={settings.week_starts_on} info={info} selected={selected} onSelect={setSelected} />
            <HeatLegend color={activity.color} />
          </section>

          {selected && <DayPanel date={selected} entries={entries} activities={activities} onlyActivityId={activity.id} />}

          <section className="card" aria-label="Trend">
            <div className="card-head">
              <h2>Trend</h2>
              <div className="segmented" role="group" aria-label="Granularity">
                <button aria-pressed={gran === 'day'} onClick={() => setGran('day')}>Daily</button>
                <button aria-pressed={gran === 'week'} onClick={() => setGran('week')}>Weekly</button>
              </div>
            </div>
            <TrendChart
              group={group}
              entries={entries}
              range={gran === 'day' ? { from: addDays(today, -89), to: today } : range}
              granularity={gran}
              weekStartsOn={settings.week_starts_on}
            />
          </section>

          <section className="card" aria-label="Recent entries">
            <h2 style={{ marginBottom: 8 }}>Logged days</h2>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {days.slice(0, 30).map(([d, total]) => (
                <li key={d} className="list-row">
                  <span className="grow">{formatDateLong(d)}</span>
                  <span className="tabular" style={{ fontWeight: 600 }}>{formatValue(activity, total)}</span>
                  <Link className="btn sm ghost" to={`/log?date=${d}`}>Open</Link>
                </li>
              ))}
            </ul>
            {days.length > 30 && <p className="small muted">Showing the 30 most recent of {days.length} logged days.</p>}
            <p className="small faint" style={{ marginTop: 6 }}>
              Showing the last {diffDays(from, today) + 1} days.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
