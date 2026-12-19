import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, ArrowDown, ArrowUp, ArchiveRestore, ListChecks, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useAppData } from '../data/AppData';
import { countActivityEntries } from '../data/api';
import type { Activity } from '../lib/types';
import { formatTarget } from '../lib/format';
import { TRACKING_TYPE_INFO } from '../lib/constants';
import { ActivityFormModal } from '../components/ActivityForm';
import { Badge } from '../components/icons';
import { ConfirmDialog, EmptyState, PageHead, Spinner, useToast } from '../components/ui';

function groupByCategory(list: Activity[]): Array<[string, Activity[]]> {
  const map = new Map<string, Activity[]>();
  for (const a of list) {
    const k = a.category ?? '';
    map.set(k, [...(map.get(k) ?? []), a]);
  }
  return [...map.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
}

function describe(a: Activity): string {
  const parts: string[] = [TRACKING_TYPE_INFO[a.tracking_type].label];
  if (a.tracking_type === 'count' && a.unit) parts.push(a.unit);
  const t = formatTarget(a);
  if (t) parts.push(a.direction === 'negative' ? `limit ${t.replace('max ', '')}` : `target ${t}`);
  return parts.join(' · ');
}

export default function ActivitiesPage() {
  const { activeActivities, archivedActivities, setArchived, removeActivity, moveActivity } = useAppData();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [formFor, setFormFor] = useState<Activity | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Activity | null>(null);
  const [deleteCount, setDeleteCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  useEffect(() => {
    setDeleteCount(null);
    if (!deleting) return;
    let alive = true;
    countActivityEntries(deleting.id)
      .then((n) => alive && setDeleteCount(n))
      .catch(() => alive && setDeleteCount(-1));
    return () => {
      alive = false;
    };
  }, [deleting]);

  const q = query.trim().toLowerCase();
  const matches = (a: Activity) => !q || a.name.toLowerCase().includes(q) || (a.category ?? '').toLowerCase().includes(q);
  const active = useMemo(() => activeActivities.filter(matches), [activeActivities, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const archived = useMemo(() => archivedActivities.filter(matches), [archivedActivities, q]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(fn: () => Promise<void>, ok?: string) {
    try {
      await fn();
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    await run(() => removeActivity(deleting.id), `"${deleting.name}" deleted`);
    setBusy(false);
    setDeleting(null);
  }

  const total = activeActivities.length + archivedActivities.length;

  function Row({ a, scope, canMove }: { a: Activity; scope: Activity[]; canMove: boolean }) {
    const idx = scope.findIndex((x) => x.id === a.id);
    return (
      <li className="list-row">
        <Badge color={a.color} icon={a.icon} name={a.name} />
        <div className="grow">
          <div className="row wrap" style={{ gap: 8 }}>
            <Link to={`/activities/${a.id}`} style={{ fontWeight: 600, color: 'inherit' }}>
              {a.name}
            </Link>
            {!a.is_active && <span className="tag warn">Archived</span>}
          </div>
          <div className="small muted">{describe(a)}</div>
        </div>
        <div className="actions">
          {canMove && (
            <>
              <button
                className="btn icon sm ghost"
                aria-label={`Move ${a.name} up`}
                disabled={idx <= 0}
                onClick={() => void run(() => moveActivity(a.id, -1, scope))}
              >
                <ArrowUp size={16} aria-hidden />
              </button>
              <button
                className="btn icon sm ghost"
                aria-label={`Move ${a.name} down`}
                disabled={idx >= scope.length - 1}
                onClick={() => void run(() => moveActivity(a.id, 1, scope))}
              >
                <ArrowDown size={16} aria-hidden />
              </button>
            </>
          )}
          <button className="btn icon sm ghost" aria-label={`Edit ${a.name}`} onClick={() => setFormFor(a)}>
            <Pencil size={16} aria-hidden />
          </button>
          {a.is_active ? (
            <button
              className="btn icon sm ghost"
              aria-label={`Archive ${a.name}`}
              title="Archive: hide from daily logging but keep all history"
              onClick={() => void run(() => setArchived(a.id, true), `"${a.name}" archived. History is kept.`)}
            >
              <Archive size={16} aria-hidden />
            </button>
          ) : (
            <button
              className="btn icon sm ghost"
              aria-label={`Restore ${a.name}`}
              title="Restore to daily logging"
              onClick={() => void run(() => setArchived(a.id, false), `"${a.name}" restored`)}
            >
              <ArchiveRestore size={16} aria-hidden />
            </button>
          )}
          <button className="btn icon sm ghost" aria-label={`Delete ${a.name}`} onClick={() => setDeleting(a)}>
            <Trash2 size={16} aria-hidden />
          </button>
        </div>
      </li>
    );
  }

  return (
    <div className="stack-lg">
      <PageHead
        title="Activities"
        subtitle="Everything you track. Rename, recolor, reorder or archive freely: your history stays intact."
        actions={
          <button className="btn primary" onClick={() => setFormFor('new')}>
            <Plus size={16} aria-hidden /> New activity
          </button>
        }
      />

      {total === 0 ? (
        <EmptyState
          icon={<ListChecks size={22} />}
          title="You are not tracking anything yet"
          action={
            <button className="btn primary" onClick={() => setFormFor('new')}>
              <Plus size={16} aria-hidden /> Create your first activity
            </button>
          }
        >
          Create anything you want to measure: time on a skill, a count like pages or glasses of water, or a simple
          yes/no habit.
        </EmptyState>
      ) : (
        <>
          {total > 6 && (
            <div className="row" style={{ maxWidth: 360 }}>
              <Search size={16} aria-hidden />
              <input
                className="input sm"
                type="search"
                aria-label="Search activities"
                placeholder="Search by name or category"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}

          <section className="card" aria-label="Active activities">
            <div className="card-head">
              <h2>Active ({activeActivities.length})</h2>
              <span className="small muted">These appear in daily logging.</span>
            </div>
            {active.length === 0 ? (
              <p className="muted">{activeActivities.length === 0 ? 'No active activities.' : 'No matches.'}</p>
            ) : (
              groupByCategory(active).map(([cat, list]) => (
                <div key={cat || '_none'}>
                  <div className="group-title">{cat || 'No category'}</div>
                  <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                    {list.map((a) => (
                      <Row key={a.id} a={a} scope={list} canMove />
                    ))}
                  </ul>
                </div>
              ))
            )}
          </section>

          {archivedActivities.length > 0 && (
            <section className="card" aria-label="Archived activities">
              <div className="card-head">
                <h2>Archived ({archivedActivities.length})</h2>
                <button className="btn sm" aria-expanded={showArchived} onClick={() => setShowArchived((s) => !s)}>
                  {showArchived ? 'Hide' : 'Show'}
                </button>
              </div>
              <p className="small muted">
                Hidden from daily logging. Their history still counts in charts and calendars, and you can restore them
                any time.
              </p>
              {showArchived && (
                <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
                  {archived.map((a) => (
                    <Row key={a.id} a={a} scope={archived} canMove={false} />
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}

      <ActivityFormModal
        open={formFor !== null}
        activity={formFor && formFor !== 'new' ? formFor : undefined}
        onClose={() => setFormFor(null)}
      />

      <ConfirmDialog
        open={!!deleting}
        title={`Delete "${deleting?.name ?? ''}"?`}
        confirmLabel="Delete permanently"
        danger
        busy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      >
        {deleteCount === null ? (
          <Spinner label="Counting entries" />
        ) : (
          <>
            <p>
              {deleteCount > 0
                ? `This permanently deletes the activity and its ${deleteCount} recorded entr${deleteCount === 1 ? 'y' : 'ies'}. This cannot be undone, and the data disappears from charts, calendars and streaks.`
                : 'This activity has no recorded entries, so no history will be lost.'}
            </p>
            <p className="muted small">
              It will also be removed from your dashboard highlights and streak rules.
            </p>
            {deleteCount > 0 && deleting?.is_active && (
              <div className="banner info">
                <div className="grow">
                  Want to stop tracking it but keep the history? Archive it instead.
                </div>
                <button
                  className="btn sm"
                  onClick={() => {
                    const a = deleting;
                    setDeleting(null);
                    void run(() => setArchived(a.id, true), `"${a.name}" archived. History is kept.`);
                  }}
                >
                  Archive instead
                </button>
              </div>
            )}
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
