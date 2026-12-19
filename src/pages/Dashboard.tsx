import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Flame, LayoutDashboard, PenLine, Plus, SlidersHorizontal } from 'lucide-react';
import { useAppData } from '../data/AppData';
import { useEntries } from '../data/useEntries';
import type { Activity, DateRange } from '../lib/types';
import { addDays, diffDays, formatDateShort, isValidDateStr, todayStr } from '../lib/dates';
import {
  dayTotalMap,
  metricGroups,
  periodChange,
  previousRange,
  summarizeActivity,
  timeDistribution,
  type Granularity,
} from '../lib/analytics';
import { computeStreaks, describeRule, isRuleUsable, ruleHasArchivedActivity, successDays } from '../lib/streaks';
import { formatNumber, formatValue, pct } from '../lib/format';
import { Distribution, Sparkline, TrendChart } from '../components/Charts';
import { Heatmap, HeatLegend } from '../components/CalendarViews';
import { overallCells } from '../components/cellInfo';
import ActivityChecklist from '../components/ActivityChecklist';
import { Badge } from '../components/icons';
import { ActivityFormModal } from '../components/ActivityForm';
import { EmptyState, ErrorBanner, Modal, PageHead, Spinner, useToast } from '../components/ui';

type Preset = '7' | '30' | '90' | '365' | 'custom';
const MAX_RANGE_DAYS = 366;
const TABLE_PAGE = 15;

export default function Dashboard() {
  const { activities, activeActivities, archivedActivities, settings, rules, saveSettings } = useAppData();
  const navigate = useNavigate();
  const toast = useToast();
  const today = todayStr();

  const [preset, setPreset] = useState<Preset>('30');
  const [customFrom, setCustomFrom] = useState(addDays(today, -29));
  const [customTo, setCustomTo] = useState(today);
  const [category, setCategory] = useState('all');
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [query, setQuery] = useState('');
  const [grouped, setGrouped] = useState(false);
  const [limit, setLimit] = useState(TABLE_PAGE);
  const [highlightsOpen, setHighlightsOpen] = useState(false);
  const [draftHighlights, setDraftHighlights] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const [granularity, setGranularity] = useState<Granularity | null>(null);
  const [ruleId, setRuleId] = useState<string | null>(null);

  const rangeError =
    preset === 'custom'
      ? !isValidDateStr(customFrom) || !isValidDateStr(customTo)
        ? 'Enter valid dates.'
        : customFrom > customTo
          ? 'The start date must be on or before the end date.'
          : customTo > today
            ? 'The end date cannot be in the future.'
            : diffDays(customFrom, customTo) + 1 > MAX_RANGE_DAYS
              ? 'Choose a range of at most one year.'
              : null
      : null;

  const range: DateRange = useMemo(() => {
    if (preset === 'custom') {
      return rangeError ? { from: addDays(today, -29), to: today } : { from: customFrom, to: customTo };
    }
    return { from: addDays(today, -(Number(preset) - 1)), to: today };
  }, [preset, customFrom, customTo, rangeError, today]);

  const length = diffDays(range.from, range.to) + 1;
  const prevRange = previousRange(range);
  const fetchFrom = [addDays(today, -364), range.from, length <= 120 ? prevRange.from : range.from].sort()[0];
  const { entries, loading, error, reload } = useEntries(fetchFrom, today);

  /* ---- which activities are in scope ---- */
  const highlightIds = settings.dashboard_activity_ids;
  const customised = highlightIds.length > 0;
  const base = useMemo(() => {
    const pool = includeArchived ? activities : activeActivities;
    return customised ? pool.filter((a) => highlightIds.includes(a.id)) : pool;
  }, [activities, activeActivities, includeArchived, customised, highlightIds]);

  const categories = useMemo(
    () => [...new Set(base.map((a) => a.category).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b)),
    [base],
  );
  const hasUncategorized = base.some((a) => !a.category);

  const scoped = useMemo(
    () =>
      base.filter((a) => {
        if (pickedIds.length > 0 && !pickedIds.includes(a.id)) return false;
        if (category === 'all') return true;
        if (category === '__none') return !a.category;
        return a.category === category;
      }),
    [base, pickedIds, category],
  );

  const q = query.trim().toLowerCase();
  const tableRows = useMemo(
    () => scoped.filter((a) => !q || a.name.toLowerCase().includes(q) || (a.category ?? '').toLowerCase().includes(q)),
    [scoped, q],
  );

  /* ---- analytics ---- */
  const inWindow = useMemo(() => entries.filter((e) => e.entry_date >= range.from && e.entry_date <= range.to), [entries, range]);
  const summaries = useMemo(() => new Map(scoped.map((a) => [a.id, summarizeActivity(a, entries, range)])), [scoped, entries, range]);
  const compareCovered = fetchFrom <= prevRange.from;
  const groups = useMemo(() => metricGroups(scoped), [scoped]);
  const activeGroup = groups.find((g) => g.key === groupKey) ?? groups.find((g) => g.activities.some((a) => summaries.get(a.id)?.hasData)) ?? groups[0];
  const autoGranularity: Granularity = length > 60 ? 'week' : 'day';
  const gran = granularity ?? autoGranularity;
  const distribution = useMemo(() => timeDistribution(scoped, entries, range), [scoped, entries, range]);

  const loggedToday = useMemo(() => new Set(entries.filter((e) => e.entry_date === today).map((e) => e.activity_id)), [entries, today]);
  const todayLoggedCount = activeActivities.filter((a) => loggedToday.has(a.id)).length;
  const loggedDaysInRange = new Set(inWindow.map((e) => e.entry_date)).size;

  /* ---- streak ---- */
  const usableRules = rules.filter((r) => isRuleUsable(r, activities));
  const rule = rules.find((r) => r.id === (ruleId ?? settings.default_streak_rule_id)) ?? usableRules[0] ?? null;
  const streak = useMemo(() => {
    if (!rule || !isRuleUsable(rule, activities)) return null;
    return computeStreaks(successDays(rule, activities, entries), today);
  }, [rule, activities, entries, today]);

  const heatInfo = useMemo(() => overallCells(activities, entries), [activities, entries]);

  /* ---- empty: nothing created at all ---- */
  if (activities.length === 0) {
    return (
      <div className="stack-lg">
        <PageHead title="Dashboard" />
        <EmptyState
          icon={<LayoutDashboard size={22} />}
          title="Your dashboard is waiting for your first activity"
          action={
            <button className="btn primary" onClick={() => setCreating(true)}>
              <Plus size={16} aria-hidden /> Create an activity
            </button>
          }
        >
          Create whatever you want to measure, then log a day. Charts, targets and streaks are built only from what you
          track and record.
        </EmptyState>
        <ActivityFormModal open={creating} onClose={() => setCreating(false)} />
      </div>
    );
  }

  const noEntriesAtAll = !loading && !error && entries.length === 0;

  async function saveHighlights(ids: string[]) {
    try {
      await saveSettings({ dashboard_activity_ids: ids });
      setHighlightsOpen(false);
      toast.success(ids.length === 0 ? 'Showing all active activities' : 'Dashboard highlights saved');
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const visibleRows = tableRows.slice(0, limit);
  const rowGroups: Array<[string, Activity[]]> = grouped
    ? [...visibleRows.reduce((m, a) => m.set(a.category ?? 'No category', [...(m.get(a.category ?? 'No category') ?? []), a]), new Map<string, Activity[]>())].sort(
        ([a], [b]) => (a === 'No category' ? 1 : b === 'No category' ? -1 : a.localeCompare(b)),
      )
    : [['', visibleRows]];

  function renderRow(a: Activity) {
    const s = summaries.get(a.id)!;
    const todayTotal = dayTotalMap(entries, a.id, { from: today, to: today }).get(today);
    const change = compareCovered && a.tracking_type !== 'checkbox' ? periodChange(a, entries, range) : null;
    const isBox = a.tracking_type === 'checkbox';
    const dash = <span className="faint">-</span>;
    return (
      <tr key={a.id}>
        <td>
          <span className="name-cell">
            <Badge color={a.color} icon={a.icon} name={a.name} size="sm" />
            <Link to={`/activities/${a.id}`}>{a.name}</Link>
            {!a.is_active && <span className="tag warn">Archived</span>}
          </span>
        </td>
        <td className="num tabular">
          {todayTotal === undefined ? <span className="faint">Not logged</span> : formatValue(a, todayTotal)}
        </td>
        <td className="num tabular">
          {s.hasData ? (
            isBox ? (
              `${s.total} of ${s.loggedDays} days done`
            ) : (
              formatValue(a, s.total)
            )
          ) : (
            <span className="faint">No data</span>
          )}
        </td>
        <td className="num tabular">
          {s.avgPerLoggedDay !== null ? formatValue(a, s.avgPerLoggedDay) : dash}
          {s.hasData && !isBox && <div className="small faint">{s.loggedDays} logged day{s.loggedDays === 1 ? '' : 's'}</div>}
        </td>
        <td className="num tabular">
          {s.goalRate !== null ? (
            <>
              <span className="mini-bar" style={{ ['--bar-color' as string]: a.color }} aria-hidden>
                <span style={{ width: `${Math.round(s.goalRate * 100)}%` }} />
              </span>{' '}
              {pct(s.goalRate)}
              <div className="small faint">
                {s.goalMetDays}/{s.goalDays} {isBox ? 'done' : a.direction === 'negative' ? 'within limit' : 'met'}
              </div>
            </>
          ) : (
            dash
          )}
        </td>
        <td className="num tabular">
          {change?.change != null ? (
            <span className={change.change >= 0 ? '' : 'muted'}>
              {change.change >= 0 ? '+' : ''}
              {Math.round(change.change * 100)}%
            </span>
          ) : (
            dash
          )}
        </td>
        <td>
          <Sparkline activity={a} entries={entries} range={{ from: range.from, to: range.to }} />
        </td>
      </tr>
    );
  }

  return (
    <div className="stack-lg">
      <PageHead
        title="Dashboard"
        subtitle={`${formatDateShort(range.from)} - ${formatDateShort(range.to)} · ${scoped.length} of ${activities.length} activit${activities.length === 1 ? 'y' : 'ies'} shown`}
        actions={
          <>
            <button
              className="btn"
              onClick={() => {
                setDraftHighlights(highlightIds);
                setHighlightsOpen(true);
              }}
            >
              <SlidersHorizontal size={16} aria-hidden /> Customize highlights
            </button>
            <Link className="btn primary" to="/log">
              <PenLine size={16} aria-hidden /> Log today
            </Link>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => void reload()} />}
      {noEntriesAtAll && (
        <div className="banner info" role="status">
          <div className="grow">
            You have activities but have not logged anything yet. Charts and streaks appear after your first entry.
          </div>
          <Link className="btn sm" to="/log">
            Log a day
          </Link>
        </div>
      )}

      {/* ---------- filters ---------- */}
      <section className="card stack" aria-label="Filters" style={{ gap: 10 }}>
        <div className="filters">
          <div className="field" style={{ minWidth: 150 }}>
            <label className="label small" htmlFor="f-range">
              Date range
            </label>
            <select id="f-range" className="select sm" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="365">Last 12 months</option>
              <option value="custom">Custom range...</option>
            </select>
          </div>
          {preset === 'custom' && (
            <>
              <div className="field">
                <label className="label small" htmlFor="f-from">
                  From
                </label>
                <input id="f-from" className="input sm" type="date" max={today} value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              </div>
              <div className="field">
                <label className="label small" htmlFor="f-to">
                  To
                </label>
                <input id="f-to" className="input sm" type="date" max={today} value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
              </div>
            </>
          )}
          <div className="field" style={{ minWidth: 150 }}>
            <label className="label small" htmlFor="f-cat">
              Category
            </label>
            <select id="f-cat" className="select sm" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              {hasUncategorized && categories.length > 0 && <option value="__none">No category</option>}
            </select>
          </div>
          <details style={{ position: 'relative' }}>
            <summary className="btn sm" style={{ listStyle: 'none', marginTop: 20 }}>
              Activities: {pickedIds.length === 0 ? 'all' : pickedIds.length}
            </summary>
            <div className="card stack" style={{ position: 'absolute', zIndex: 20, width: 300, marginTop: 6, left: 0 }}>
              <ActivityChecklist activities={base} selected={pickedIds} onChange={setPickedIds} label="Filter charts by activity" />
              <button className="btn sm" disabled={pickedIds.length === 0} onClick={() => setPickedIds([])}>
                Show all
              </button>
            </div>
          </details>
          {archivedActivities.length > 0 && (
            <label className="row small" style={{ marginTop: 20 }}>
              <input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} />
              Include archived
            </label>
          )}
        </div>
        {rangeError && <div className="error-text" role="alert">{rangeError} Showing the last 30 days instead.</div>}
        {!customised && activeActivities.length > 6 && (
          <p className="small muted">
            Showing all active activities. Use "Customize highlights" to focus on the ones that matter most.
          </p>
        )}
      </section>

      {loading && <Spinner label="Loading your data" />}

      {loading ? null : scoped.length === 0 ? (
        <EmptyState icon={<LayoutDashboard size={22} />} title="No activities match these filters">
          Clear the category or activity filter, or include archived activities.
        </EmptyState>
      ) : (
        <>
          {/* ---------- headline numbers ---------- */}
          <section className="kpis" aria-label="Summary">
            <div className="kpi">
              <div className="v">
                {todayLoggedCount}
                <span className="faint" style={{ fontSize: '1rem' }}> / {activeActivities.length}</span>
              </div>
              <div className="l">{todayLoggedCount === 0 ? 'Nothing logged today yet' : 'activities logged today'}</div>
            </div>
            <div className="kpi">
              <div className="v">{loggedDaysInRange}</div>
              <div className="l">
                of {length} days with any entry{length > 0 ? ` (${pct(loggedDaysInRange / length)})` : ''}
              </div>
            </div>
            <div className="kpi">
              {streak ? (
                <>
                  <div className="v row" style={{ gap: 6 }}>
                    <Flame size={20} aria-hidden /> {streak.current}
                    <span className="faint" style={{ fontSize: '1rem' }}>
                      day{streak.current === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="l">
                    current streak · longest {streak.longest}
                    {streak.longest > 0 && ' (past 12 months)'}
                  </div>
                </>
              ) : (
                <>
                  <div className="v faint">No streak</div>
                  <div className="l">
                    <Link to="/settings">Define what counts as a successful day</Link>
                  </div>
                </>
              )}
            </div>
          </section>

          {rules.length > 0 && rule && (
            <div className="row wrap small muted">
              <label htmlFor="rule-select">Streak rule:</label>
              <select
                id="rule-select"
                className="select sm"
                style={{ width: 'auto', maxWidth: 280 }}
                value={rule.id}
                onChange={(e) => {
                  setRuleId(e.target.value);
                }}
              >
                {rules.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <span>{describeRule(rule, activities)}</span>
              {ruleHasArchivedActivity(rule, activities) && <span className="tag warn">includes an archived activity</span>}
              {!isRuleUsable(rule, activities) && <span className="tag warn">needs attention in Settings</span>}
            </div>
          )}

          {/* ---------- highlights table ---------- */}
          <section className="card" aria-label="Activity highlights">
            <div className="card-head">
              <h2>Highlights</h2>
              <div className="row wrap">
                {tableRows.length > 6 && (
                  <input
                    className="input sm"
                    style={{ width: 180 }}
                    type="search"
                    aria-label="Search highlights"
                    placeholder="Search activities"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                )}
                {categories.length > 0 && (
                  <label className="row small">
                    <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
                    Group by category
                  </label>
                )}
              </div>
            </div>
            <p className="small muted" style={{ marginBottom: 8 }}>
              Averages and rates use only the days you logged. Days without an entry are not counted as zero.
            </p>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Activity</th>
                    <th className="num">Today</th>
                    <th className="num">Period total</th>
                    <th className="num">Avg / logged day</th>
                    <th className="num">Goal rate</th>
                    <th className="num" title="Compared with the previous period of the same length">
                      vs previous
                    </th>
                    <th>Last {Math.min(21, length)} days</th>
                  </tr>
                </thead>
                <tbody>
                  {rowGroups.map(([cat, list]) => (
                    <FragmentRows key={cat || 'all'} title={grouped ? cat : ''} list={list} render={renderRow} />
                  ))}
                  {visibleRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="muted">
                        No activities match your search.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {tableRows.length > limit && (
              <div style={{ marginTop: 10 }}>
                <button className="btn sm" onClick={() => setLimit((l) => l + TABLE_PAGE)}>
                  Show more ({tableRows.length - limit} remaining)
                </button>
              </div>
            )}
          </section>

          {/* ---------- charts ---------- */}
          <div className="grid-2" style={{ alignItems: 'start' }}>
            <section className="card" aria-label="Trend">
              <div className="card-head">
                <h2>Trend</h2>
                <div className="row wrap">
                  <div className="segmented" role="group" aria-label="Granularity">
                    <button aria-pressed={gran === 'day'} onClick={() => setGranularity('day')}>
                      Daily
                    </button>
                    <button aria-pressed={gran === 'week'} onClick={() => setGranularity('week')}>
                      Weekly
                    </button>
                  </div>
                </div>
              </div>
              {groups.length > 1 && (
                <div className="row wrap" style={{ marginBottom: 10 }} role="group" aria-label="Measure">
                  {groups.map((g) => (
                    <button key={g.key} className="chip" aria-pressed={activeGroup?.key === g.key} onClick={() => setGroupKey(g.key)}>
                      {g.label}
                    </button>
                  ))}
                </div>
              )}
              {groups.length > 1 && (
                <p className="small muted" style={{ marginBottom: 6 }}>
                  Different units are never added together, so each measure has its own chart.
                </p>
              )}
              {activeGroup && (
                <TrendChart group={activeGroup} entries={inWindow} range={range} granularity={gran} weekStartsOn={settings.week_starts_on} />
              )}
            </section>

            <section className="card" aria-label="Time distribution">
              <div className="card-head">
                <h2>Where your time went</h2>
              </div>
              {scoped.some((a) => a.tracking_type === 'duration') ? (
                <Distribution items={distribution} />
              ) : (
                <p className="muted">Time distribution appears when you track a duration activity.</p>
              )}
            </section>
          </div>

          {/* ---------- consistency ---------- */}
          <section className="card stack" aria-label="Consistency">
            <div className="card-head" style={{ marginBottom: 0 }}>
              <h2>Consistency</h2>
              <Link className="small" to="/calendar">
                Open calendar
              </Link>
            </div>
            <Heatmap
              from={addDays(today, -364)}
              to={today}
              today={today}
              weekStartsOn={settings.week_starts_on}
              info={heatInfo}
              onSelect={(d) => navigate(`/log?date=${d}`)}
            />
            <HeatLegend color="var(--accent)" />
            <p className="small muted">
              Darker means more of your activities were logged that day. Blank days are not logged: they are not failures.
              Total entries loaded: {formatNumber(entries.length)}.
            </p>
          </section>
        </>
      )}

      <Modal open={highlightsOpen} onClose={() => setHighlightsOpen(false)} title="Dashboard highlights">
        <p className="muted small">
          Choose the activities that appear in Highlights and the charts. Leave everything unchecked to show all active
          activities.
        </p>
        <ActivityChecklist
          activities={activeActivities}
          selected={draftHighlights}
          onChange={setDraftHighlights}
          label="Highlighted activities"
        />
        <div className="modal-foot">
          <button className="btn" onClick={() => void saveHighlights([])}>
            Show all active
          </button>
          <button className="btn primary" onClick={() => void saveHighlights(draftHighlights)}>
            Save highlights
          </button>
        </div>
      </Modal>
    </div>
  );
}

function FragmentRows({
  title,
  list,
  render,
}: {
  title: string;
  list: Activity[];
  render: (a: Activity) => React.ReactNode;
}) {
  return (
    <>
      {title && (
        <tr className="group-row">
          <td colSpan={7}>{title}</td>
        </tr>
      )}
      {list.map(render)}
    </>
  );
}
