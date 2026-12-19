import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useAppData } from '../data/AppData';
import { useEntries } from '../data/useEntries';
import { addDays, addMonths, formatMonthYear, startOfMonth, endOfMonth, todayStr } from '../lib/dates';
import { Heatmap, HeatLegend, MonthCalendar } from '../components/CalendarViews';
import { activityCells, overallCells } from '../components/cellInfo';
import DayPanel from '../components/DayPanel';
import { EmptyState, ErrorBanner, PageHead, Spinner } from '../components/ui';
import { Badge } from '../components/icons';

export default function CalendarPage() {
  const { activities, settings } = useAppData();
  const today = todayStr();
  const heatFrom = addDays(today, -364);
  const [activityId, setActivityId] = useState<string>('all');
  const [month, setMonth] = useState(startOfMonth(today));
  const [selected, setSelected] = useState<string | null>(today);

  const heat = useEntries(heatFrom, today);
  const monthEntries = useEntries(startOfMonth(month), endOfMonth(month));

  const activity = activities.find((a) => a.id === activityId) ?? null;
  const entriesForDay = (d: string) => (d >= heatFrom && d <= today ? heat.entries : monthEntries.entries);

  const merged = useMemo(() => [...new Map([...heat.entries, ...monthEntries.entries].map((e) => [e.id, e])).values()], [heat.entries, monthEntries.entries]);
  const info = useMemo(
    () => (activity ? activityCells(activity, merged) : overallCells(activities, merged)),
    [activity, activities, merged],
  );
  const heatInfo = useMemo(
    () => (activity ? activityCells(activity, heat.entries) : overallCells(activities, heat.entries)),
    [activity, activities, heat.entries],
  );

  if (activities.length === 0) {
    return (
      <div className="stack-lg">
        <PageHead title="Calendar" />
        <EmptyState
          icon={<CalendarDays size={22} />}
          title="Your calendar fills in as you log"
          action={
            <Link className="btn primary" to="/activities">
              <Plus size={16} aria-hidden /> Create an activity
            </Link>
          }
        >
          Once you track something, every day you log shows up here. Days you do not log stay blank, never red.
        </EmptyState>
      </div>
    );
  }

  const color = activity?.color ?? 'var(--accent)';
  const hasAnyEntry = heat.entries.length > 0;

  return (
    <div className="stack-lg">
      <PageHead
        title="Calendar"
        subtitle="Click any day to see what you logged. Blank days are simply not logged."
        actions={
          <div className="row">
            {activity && <Badge color={activity.color} icon={activity.icon} name={activity.name} size="sm" />}
            <label className="sr-only" htmlFor="cal-activity">
              Calendar view
            </label>
            <select
              id="cal-activity"
              className="select"
              style={{ minWidth: 200 }}
              value={activityId}
              onChange={(e) => setActivityId(e.target.value)}
            >
              <option value="all">All activities</option>
              {activities.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.is_active ? '' : ' (archived)'}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {(heat.error || monthEntries.error) && (
        <ErrorBanner
          message={heat.error ?? monthEntries.error ?? ''}
          onRetry={() => {
            void heat.reload();
            void monthEntries.reload();
          }}
        />
      )}

      <section className="card stack" aria-label="Year heatmap">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2>Last 12 months</h2>
          {heat.loading && <Spinner />}
        </div>
        {!heat.loading && !hasAnyEntry && (
          <div className="banner info">
            No entries in the last 12 months yet. <Link to="/log">Log your first day</Link> to start the heatmap.
          </div>
        )}
        <Heatmap
          from={heatFrom}
          to={today}
          today={today}
          weekStartsOn={settings.week_starts_on}
          info={heatInfo}
          selected={selected}
          onSelect={(d) => {
            setSelected(d);
            setMonth(startOfMonth(d));
          }}
        />
        <HeatLegend color={color} />
      </section>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="card stack" aria-label="Month view">
          <div className="card-head" style={{ marginBottom: 0 }}>
            <h2>{formatMonthYear(month)}</h2>
            <div className="row">
              <button className="btn icon sm" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
                <ChevronLeft size={16} aria-hidden />
              </button>
              <button className="btn sm" onClick={() => { setMonth(startOfMonth(today)); setSelected(today); }}>
                This month
              </button>
              <button className="btn icon sm" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>
                <ChevronRight size={16} aria-hidden />
              </button>
            </div>
          </div>
          <MonthCalendar
            month={month}
            today={today}
            weekStartsOn={settings.week_starts_on}
            info={info}
            selected={selected}
            onSelect={setSelected}
          />
        </section>

        {selected ? (
          <DayPanel
            date={selected}
            entries={entriesForDay(selected)}
            activities={activities}
            onlyActivityId={activity?.id}
          />
        ) : (
          <div className="card muted">Select a day to see its entries.</div>
        )}
      </div>
    </div>
  );
}
