import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarClock, ChevronLeft, ChevronRight, ListChecks, Plus, Search } from 'lucide-react';
import { useAppData } from '../data/AppData';
import { useEntries } from '../data/useEntries';
import { addDays, formatDateLong, isValidDateStr, todayStr } from '../lib/dates';
import { formatValue } from '../lib/format';
import { ActivityFormModal } from '../components/ActivityForm';
import LogItem from '../components/LogItem';
import { Badge } from '../components/icons';
import { EmptyState, ErrorBanner, PageHead, Spinner } from '../components/ui';

type Filter = 'all' | 'yesterday' | 'logged' | 'unlogged';

export default function LogPage() {
  const { activeActivities, archivedActivities } = useAppData();
  const [params, setParams] = useSearchParams();
  const today = todayStr();
  const requested = params.get('date');
  const date = requested && isValidDateStr(requested) ? requested : today;
  const isFuture = date > today;
  const yesterday = addDays(date, -1);

  const day = useEntries(date, date);
  const prev = useEntries(yesterday, yesterday);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  function go(d: string) {
    setParams(d === today ? {} : { date: d }, { replace: true });
  }

  const loggedIds = useMemo(() => new Set(day.entries.map((e) => e.activity_id)), [day.entries]);
  const yesterdayIds = useMemo(() => new Set(prev.entries.map((e) => e.activity_id)), [prev.entries]);
  const yesterdayCount = activeActivities.filter((a) => yesterdayIds.has(a.id)).length;
  const loggedCount = activeActivities.filter((a) => loggedIds.has(a.id)).length;

  const q = query.trim().toLowerCase();
  const visible = activeActivities.filter((a) => {
    if (q && !a.name.toLowerCase().includes(q) && !(a.category ?? '').toLowerCase().includes(q)) return false;
    if (filter === 'yesterday') return yesterdayIds.has(a.id);
    if (filter === 'logged') return loggedIds.has(a.id);
    if (filter === 'unlogged') return !loggedIds.has(a.id);
    return true;
  });

  const archivedToday = archivedActivities.filter((a) => loggedIds.has(a.id));
  const many = activeActivities.length > 8;

  return (
    <div className="stack-lg">
      <PageHead
        title="Log activities"
        subtitle={formatDateLong(date)}
        actions={
          <div className="date-bar">
            <button className="btn icon" aria-label="Previous day" onClick={() => go(addDays(date, -1))}>
              <ChevronLeft size={18} aria-hidden />
            </button>
            <label className="sr-only" htmlFor="log-date">
              Date
            </label>
            <input
              id="log-date"
              className="input"
              type="date"
              value={date}
              onChange={(e) => e.target.value && isValidDateStr(e.target.value) && go(e.target.value)}
            />
            <button className="btn icon" aria-label="Next day" onClick={() => go(addDays(date, 1))}>
              <ChevronRight size={18} aria-hidden />
            </button>
            <button className="btn" disabled={date === today} onClick={() => go(today)}>
              Today
            </button>
          </div>
        }
      />

      {activeActivities.length === 0 ? (
        <EmptyState
          icon={<ListChecks size={22} />}
          title={archivedActivities.length > 0 ? 'All your activities are archived' : 'No activities to log yet'}
          action={
            <div className="row wrap">
              <button className="btn primary" onClick={() => setCreating(true)}>
                <Plus size={16} aria-hidden /> Create an activity
              </button>
              {archivedActivities.length > 0 && (
                <Link className="btn" to="/activities">
                  Restore an archived one
                </Link>
              )}
            </div>
          }
        >
          Activities you create show up here, with the right input for each: time, a count, or a simple done / not done.
        </EmptyState>
      ) : (
        <>
          {isFuture && (
            <div className="banner warn" role="status">
              <CalendarClock size={18} aria-hidden />
              <div className="grow">
                This date is in the future, so it cannot be logged yet.{' '}
                <button className="btn sm" onClick={() => go(today)}>
                  Back to today
                </button>
              </div>
            </div>
          )}
          {date < today && !isFuture && (
            <div className="banner info" role="status">
              You are editing a past day. Changes here update your history, charts and streaks.
            </div>
          )}

          <div className="card stack" style={{ gap: 10 }}>
            <div className="row spread wrap">
              <div className="small muted" aria-live="polite">
                {day.loading ? (
                  'Loading entries...'
                ) : (
                  <>
                    <strong>
                      {loggedCount} of {activeActivities.length}
                    </strong>{' '}
                    activities logged. You do not need to log everything: anything left out is simply "not logged", never
                    counted as zero.
                  </>
                )}
              </div>
            </div>
            <div className="row wrap">
              <div className="row" role="group" aria-label="Filter activities" style={{ flexWrap: 'wrap' }}>
                <button className="chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
                  All ({activeActivities.length})
                </button>
                <button
                  className="chip"
                  aria-pressed={filter === 'yesterday'}
                  disabled={yesterdayCount === 0}
                  title={
                    yesterdayCount === 0
                      ? 'Nothing was logged the day before'
                      : 'Show only the activities you logged the day before. Values are not copied.'
                  }
                  onClick={() => setFilter('yesterday')}
                >
                  Same as {date === today ? 'yesterday' : 'previous day'} ({yesterdayCount})
                </button>
                <button className="chip" aria-pressed={filter === 'unlogged'} onClick={() => setFilter('unlogged')}>
                  Not logged yet ({activeActivities.length - loggedCount})
                </button>
                <button className="chip" aria-pressed={filter === 'logged'} onClick={() => setFilter('logged')}>
                  Logged ({loggedCount})
                </button>
              </div>
              {many && (
                <div className="row" style={{ marginLeft: 'auto', minWidth: 200 }}>
                  <Search size={16} aria-hidden />
                  <input
                    className="input sm"
                    type="search"
                    aria-label="Search activities"
                    placeholder="Search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
              )}
            </div>
            {filter === 'yesterday' && (
              <div className="small muted">
                Showing the activities you logged on {formatDateLong(yesterday)}. Only the list is reused: you enter
                today's values yourself.
              </div>
            )}
          </div>

          {day.error && <ErrorBanner message={day.error} onRetry={() => void day.reload()} />}
          {day.loading && day.entries.length === 0 && !day.error && <Spinner label="Loading this day" />}

          {visible.length === 0 ? (
            <p className="muted">No activities match this filter.</p>
          ) : (
            <ul className="log-list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {visible.map((a) => (
                <LogItem
                  key={`${a.id}-${date}`}
                  activity={a}
                  entries={day.entries}
                  date={date}
                  disabled={isFuture || (day.loading && day.entries.length === 0)}
                  onChanged={() => {
                    void day.reload();
                    void prev.reload();
                  }}
                />
              ))}
            </ul>
          )}

          {archivedToday.length > 0 && (
            <section className="card" aria-label="Archived activities with entries this day">
              <h2 className="small" style={{ marginBottom: 8 }}>
                Archived activities with entries on this day
              </h2>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {archivedToday.map((a) => {
                  const total = day.entries.filter((e) => e.activity_id === a.id).reduce((s, e) => s + e.value, 0);
                  return (
                    <li key={a.id} className="list-row">
                      <Badge color={a.color} icon={a.icon} name={a.name} size="sm" />
                      <span className="grow">{a.name}</span>
                      <span className="tabular">{formatValue(a, total)}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="hint">Restore an activity from the Activities page to edit its entries.</p>
            </section>
          )}
        </>
      )}
      <ActivityFormModal open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
