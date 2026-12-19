import { Link } from 'react-router-dom';
import type { Activity, Entry } from '../lib/types';
import { formatDateLong, todayStr } from '../lib/dates';
import { formatValue } from '../lib/format';
import { goalMet } from '../lib/analytics';
import { Badge } from './icons';

export default function DayPanel({
  date,
  entries,
  activities,
  onlyActivityId,
}: {
  date: string;
  entries: Entry[];
  activities: Activity[];
  onlyActivityId?: string;
}) {
  const byId = new Map(activities.map((a) => [a.id, a]));
  const day = entries.filter((e) => e.entry_date === date && (!onlyActivityId || e.activity_id === onlyActivityId));
  const groups = new Map<string, Entry[]>();
  for (const e of day) groups.set(e.activity_id, [...(groups.get(e.activity_id) ?? []), e]);
  const future = date > todayStr();

  return (
    <section className="card stack" aria-label={`Entries for ${formatDateLong(date)}`}>
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2>{formatDateLong(date)}</h2>
        {!future && (
          <Link className="btn sm" to={`/log?date=${date}`}>
            Open in daily log
          </Link>
        )}
      </div>
      {future ? (
        <p className="muted">This date is in the future.</p>
      ) : groups.size === 0 ? (
        <p className="muted">Nothing was logged on this day. That is not counted as zero or as a miss.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {[...groups.entries()].map(([id, list]) => {
            const a = byId.get(id);
            if (!a) return null;
            const total = list.reduce((s, e) => s + e.value, 0);
            const met = goalMet(a, total);
            return (
              <li key={id} className="list-row" style={{ alignItems: 'flex-start' }}>
                <Badge color={a.color} icon={a.icon} name={a.name} size="sm" />
                <div className="grow">
                  <div style={{ fontWeight: 600 }}>
                    {a.name} {!a.is_active && <span className="tag warn">Archived</span>}
                  </div>
                  {a.tracking_type !== 'checkbox' && list.length > 1 && (
                    <div className="small muted">
                      {list.length} sessions: {list.map((e) => formatValue(a, e.value)).join(' + ')}
                    </div>
                  )}
                  {list.filter((e) => e.notes).map((e) => (
                    <div key={e.id} className="small muted">
                      “{e.notes}”
                    </div>
                  ))}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="tabular" style={{ fontWeight: 600 }}>
                    {formatValue(a, total)}
                  </div>
                  {met !== null && a.tracking_type !== 'checkbox' && (
                    <span className={`tag ${met ? 'ok' : 'warn'}`}>
                      {a.direction === 'negative' ? (met ? 'Within limit' : 'Over limit') : met ? 'Target reached' : 'Below target'}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
