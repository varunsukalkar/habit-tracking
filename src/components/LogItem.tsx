import { useState, type FormEvent } from 'react';
import { Check, Minus, Pencil, Trash2 } from 'lucide-react';
import type { Activity, Entry } from '../lib/types';
import { durationUnit, formatNumber, formatTarget, formatValue, minutesToUnit, unitLabel } from '../lib/format';
import { goalMet, targetProgress } from '../lib/analytics';
import { validateEntryValue, validateNotes, MAX_NOTES } from '../lib/validation';
import { deleteEntry, insertEntry, updateEntry } from '../data/api';
import { Badge } from './icons';
import { useToast } from './ui';

interface Props {
  activity: Activity;
  entries: Entry[];
  date: string;
  /** future dates cannot be logged */
  disabled: boolean;
  onChanged: () => void;
}

const QUICK_MINUTES = [15, 30, 45, 60, 90];
const QUICK_HOURS = [0.5, 1, 2, 4, 8];

function toInputValue(activity: Activity, canonical: number): string {
  const v = activity.tracking_type === 'duration' ? minutesToUnit(canonical, durationUnit(activity)) : canonical;
  return String(Math.round(v * 1000) / 1000);
}

export default function LogItem({ activity, entries, date, disabled, onChanged }: Props) {
  const toast = useToast();
  const [value, setValue] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const mine = entries.filter((e) => e.activity_id === activity.id);
  const logged = mine.length > 0;
  const total = logged ? mine.reduce((s, e) => s + e.value, 0) : undefined;
  const isCheckbox = activity.tracking_type === 'checkbox';
  const progress = targetProgress(activity, total);
  const met = goalMet(activity, total);
  const target = formatTarget(activity);
  const unit = unitLabel(activity);
  const limit = activity.direction === 'negative';

  async function guarded(fn: () => Promise<void>, failMsg?: string) {
    setBusy(true);
    try {
      await fn();
      onChanged();
    } catch (e) {
      toast.error(failMsg ? `${failMsg} ${(e as Error).message}` : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = validateEntryValue(activity, value);
    if (!parsed.ok) return setError(parsed.error);
    const noteErr = validateNotes(notes);
    if (noteErr) return setError(noteErr);
    await guarded(async () => {
      await insertEntry({
        activity_id: activity.id,
        entry_date: date,
        value: parsed.value,
        notes: notes.trim() || null,
      });
      setValue('');
      setNotes('');
    });
  }

  async function setCheckbox(next: 0 | 1 | null) {
    const existing = mine[0];
    await guarded(async () => {
      if (next === null) {
        if (existing) await deleteEntry(existing.id);
      } else if (existing) {
        if (existing.value !== next) await updateEntry(existing.id, { value: next });
      } else {
        await insertEntry({ activity_id: activity.id, entry_date: date, value: next, notes: null });
      }
    });
  }

  async function saveEdit(entry: Entry) {
    setError(null);
    const parsed = validateEntryValue(activity, editValue);
    if (!parsed.ok) return setError(parsed.error);
    const noteErr = validateNotes(editNotes);
    if (noteErr) return setError(noteErr);
    await guarded(async () => {
      await updateEntry(entry.id, { value: parsed.value, notes: editNotes.trim() || null });
      setEditingId(null);
    });
  }

  const quick = activity.tracking_type === 'duration' ? (unit === 'hours' ? QUICK_HOURS : QUICK_MINUTES) : [];
  const inputId = `val-${activity.id}`;
  const itemStyle = { ['--item-color' as string]: activity.color, ['--bar-color' as string]: activity.color };
  const status = !logged
    ? 'Not logged'
    : isCheckbox
      ? total === 1
        ? 'Done'
        : 'Marked not done'
      : `${formatValue(activity, total!)}${mine.length > 1 ? ` · ${mine.length} sessions` : ''}`;

  return (
    <li className={`log-item ${logged ? 'logged' : ''}`} style={itemStyle}>
      <div className="log-head">
        <Badge color={activity.color} icon={activity.icon} name={activity.name} />
        <div className="grow">
          <div style={{ fontWeight: 600 }}>{activity.name}</div>
          <div className="small muted">
            {activity.category ? `${activity.category} · ` : ''}
            {target ? (limit ? `Limit ${target.replace('max ', '')}` : `Target ${target}`) : 'No target'}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className={`tabular ${logged ? '' : 'faint'}`} style={{ fontWeight: 600 }}>
            {status}
          </div>
          {met !== null && !isCheckbox && (
            <span className={`tag ${met ? 'ok' : 'warn'}`}>
              {limit ? (met ? 'Within limit' : 'Over limit') : met ? 'Target reached' : 'Below target'}
            </span>
          )}
        </div>
      </div>

      {progress !== null && logged && (
        <div
          className={`progress ${limit && progress > 1 ? 'over' : ''}`}
          role="progressbar"
          aria-label={`${activity.name} progress`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(100, Math.round(progress * 100))}
        >
          <span style={{ width: `${Math.min(100, progress * 100)}%` }} />
        </div>
      )}

      {isCheckbox ? (
        <div className="tri" role="group" aria-label={`${activity.name} status`}>
          <button
            className="btn"
            aria-pressed={total === 1}
            disabled={disabled || busy}
            onClick={() => void setCheckbox(1)}
          >
            <Check size={16} aria-hidden /> Done
          </button>
          <button
            className="btn skip"
            aria-pressed={logged && total === 0}
            disabled={disabled || busy}
            onClick={() => void setCheckbox(0)}
          >
            <Minus size={16} aria-hidden /> Not done
          </button>
          {logged && (
            <button className="btn ghost" disabled={disabled || busy} onClick={() => void setCheckbox(null)}>
              Clear
            </button>
          )}
        </div>
      ) : (
        <>
          {mine.length > 0 && (
            <div className="stack" style={{ gap: 6 }}>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }} className="sessions">
                {mine.map((e, i) =>
                  editingId === e.id ? (
                    <li key={e.id} className="session" style={{ flexWrap: 'wrap' }}>
                      <input
                        className="input sm num"
                        style={{ width: 100 }}
                        inputMode="decimal"
                        aria-label={`Edit session ${i + 1} value in ${unit}`}
                        value={editValue}
                        onChange={(ev) => setEditValue(ev.target.value)}
                        autoFocus
                      />
                      <span className="small muted">{unit}</span>
                      {activity.notes_enabled && (
                        <input
                          className="input sm grow"
                          aria-label="Edit notes"
                          maxLength={MAX_NOTES}
                          value={editNotes}
                          onChange={(ev) => setEditNotes(ev.target.value)}
                          placeholder="Notes"
                        />
                      )}
                      <button className="btn sm primary" disabled={busy} onClick={() => void saveEdit(e)}>
                        Save
                      </button>
                      <button className="btn sm" onClick={() => setEditingId(null)}>
                        Cancel
                      </button>
                    </li>
                  ) : (
                    <li key={e.id} className="session">
                      <span className="small faint">#{i + 1}</span>
                      <strong className="tabular">{formatValue(activity, e.value)}</strong>
                      {e.notes && <span className="small muted grow">{e.notes}</span>}
                      {!e.notes && <span className="grow" />}
                      {confirmId === e.id ? (
                        <>
                          <span className="small">Delete this entry?</span>
                          <button
                            className="btn sm danger"
                            disabled={busy || disabled}
                            onClick={() => void guarded(async () => (await deleteEntry(e.id), setConfirmId(null)))}
                          >
                            Delete
                          </button>
                          <button className="btn sm" onClick={() => setConfirmId(null)}>
                            Keep
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            className="btn icon sm ghost"
                            aria-label={`Edit session ${i + 1}`}
                            disabled={disabled}
                            onClick={() => {
                              setEditingId(e.id);
                              setEditValue(toInputValue(activity, e.value));
                              setEditNotes(e.notes ?? '');
                              setError(null);
                            }}
                          >
                            <Pencil size={14} aria-hidden />
                          </button>
                          <button
                            className="btn icon sm ghost"
                            aria-label={`Delete session ${i + 1}`}
                            disabled={disabled}
                            onClick={() => setConfirmId(e.id)}
                          >
                            <Trash2 size={14} aria-hidden />
                          </button>
                        </>
                      )}
                    </li>
                  ),
                )}
              </ul>
              {mine.length > 1 && (
                <div className="small muted">
                  Each entry is a separate session. Day total: <strong>{formatValue(activity, total!)}</strong>
                </div>
              )}
            </div>
          )}

          <form className="add-form" onSubmit={(e) => void add(e)} noValidate>
            <div className="field">
              <label className="label small" htmlFor={inputId}>
                {logged ? 'Add another session' : `Add ${activity.tracking_type === 'duration' ? 'time' : 'amount'}`}
              </label>
              <div className="row" style={{ gap: 6 }}>
                <input
                  id={inputId}
                  className="input num"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder={activity.tracking_type === 'duration' ? (unit === 'hours' ? '1.5' : '45') : '10'}
                  value={value}
                  disabled={disabled || busy}
                  aria-invalid={!!error}
                  onChange={(e) => setValue(e.target.value)}
                />
                <span className="small muted">{unit}</span>
              </div>
            </div>
            {activity.notes_enabled && (
              <div className="field grow" style={{ minWidth: 140 }}>
                <label className="label small" htmlFor={`${inputId}-n`}>
                  Notes
                </label>
                <input
                  id={`${inputId}-n`}
                  className="input"
                  maxLength={MAX_NOTES}
                  placeholder="Optional"
                  value={notes}
                  disabled={disabled || busy}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            )}
            <button className="btn primary" type="submit" disabled={disabled || busy || value.trim() === ''}>
              {logged ? 'Add session' : 'Save'}
            </button>
          </form>
          <div className="quick" aria-label="Quick values">
            {quick.map((q) => (
              <button
                key={q}
                type="button"
                className="chip"
                disabled={disabled || busy}
                onClick={() => setValue(String(q))}
              >
                {formatNumber(q)} {unit === 'hours' ? 'h' : 'min'}
              </button>
            ))}
            <button
              type="button"
              className="chip"
              disabled={disabled || busy}
              title="Record that you did none of this today (different from not logging it)"
              onClick={() => setValue('0')}
            >
              None today (0)
            </button>
          </div>
        </>
      )}
      {error && (
        <div className="error-text" role="alert">
          {error}
        </div>
      )}
    </li>
  );
}
