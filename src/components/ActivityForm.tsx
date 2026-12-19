import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Activity, Direction, TrackingType } from '../lib/types';
import {
  activityToFormValues,
  validateActivityForm,
  type ActivityFormValues,
  type FormErrors,
} from '../lib/validation';
import { ACTIVITY_COLORS, DIRECTION_INFO, TRACKING_TYPE_INFO } from '../lib/constants';
import { useAppData } from '../data/AppData';
import { countActivityEntries } from '../data/api';
import { Modal, Spinner, useToast } from './ui';
import { ICONS } from './icons';

const BLANK: ActivityFormValues = {
  name: '',
  category: '',
  trackingType: 'duration',
  unit: 'minutes',
  target: '',
  direction: 'positive',
  color: ACTIVITY_COLORS[0],
  icon: null,
  notesEnabled: false,
};

interface Props {
  open: boolean;
  onClose: () => void;
  /** edit this activity; omit to create */
  activity?: Activity;
  /** starting values when creating (e.g. from a suggestion) */
  initial?: Partial<ActivityFormValues>;
  onSaved?: (a: Activity) => void;
}

export function ActivityFormModal({ open, onClose, activity, initial, onSaved }: Props) {
  return (
    <Modal open={open} onClose={onClose} title={activity ? 'Edit activity' : 'Create activity'} wide>
      <ActivityFormBody activity={activity} initial={initial} onClose={onClose} onSaved={onSaved} />
    </Modal>
  );
}

function ActivityFormBody({ activity, initial, onClose, onSaved }: Omit<Props, 'open'>) {
  const { createActivity, editActivity, categories, activities } = useAppData();
  const toast = useToast();
  const uid = useId();
  const [v, setV] = useState<ActivityFormValues>(() =>
    activity ? activityToFormValues(activity) : { ...BLANK, ...initial },
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [entryCount, setEntryCount] = useState<number | null>(activity ? null : 0);
  const [ackRelabel, setAckRelabel] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!activity) return;
    let alive = true;
    countActivityEntries(activity.id)
      .then((n) => alive && setEntryCount(n))
      .catch((e) => alive && (setEntryCount(0), setServerError((e as Error).message)));
    return () => {
      alive = false;
    };
  }, [activity]);

  const set = <K extends keyof ActivityFormValues>(k: K, val: ActivityFormValues[K]) =>
    setV((p) => ({ ...p, [k]: val }));

  const locked = !!activity && (entryCount === null || entryCount > 0);
  const hasEntries = (entryCount ?? 0) > 0;
  const isCount = v.trackingType === 'count';
  const isDuration = v.trackingType === 'duration';
  const countUnitChanged = !!activity && hasEntries && isCount && activity.unit !== v.unit.trim();
  const advancedOpenByDefault = !!activity;

  function changeType(t: TrackingType) {
    setV((p) => ({
      ...p,
      trackingType: t,
      unit: t === 'duration' ? 'minutes' : t === 'count' ? (p.trackingType === 'count' ? p.unit : '') : '',
      target: t === 'checkbox' ? '' : p.target,
    }));
  }

  function changeDurationUnit(unit: 'minutes' | 'hours') {
    setV((p) => {
      const n = Number(p.target.replace(',', '.'));
      let target = p.target;
      if (p.target.trim() !== '' && Number.isFinite(n) && p.unit !== unit) {
        const converted = unit === 'hours' ? n / 60 : n * 60;
        target = String(Math.round(converted * 1000) / 1000);
      }
      return { ...p, unit, target };
    });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setServerError(null);
    const result = validateActivityForm(v);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    if (countUnitChanged && !ackRelabel) {
      setServerError('Please confirm that past entries will be relabelled with the new unit.');
      return;
    }
    setSaving(true);
    try {
      let saved: Activity;
      if (activity) {
        const patch = { ...result.value };
        if (locked) delete (patch as Partial<typeof patch>).tracking_type;
        saved = await editActivity(activity.id, patch);
        toast.success('Activity updated');
      } else {
        saved = await createActivity(result.value);
        toast.success(`"${saved.name}" created`);
      }
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setServerError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const targetLabel = v.direction === 'negative' ? 'Daily limit (maximum)' : 'Daily target';
  const targetUnit = isDuration ? v.unit : v.unit.trim();
  const dupName =
    !errors.name &&
    v.name.trim() !== '' &&
    activities.some((a) => a.id !== activity?.id && a.name.trim().toLowerCase() === v.name.trim().toLowerCase());

  return (
    <form onSubmit={submit} className="stack" noValidate>
      {serverError && (
        <div className="banner error" role="alert">
          {serverError}
        </div>
      )}

      <div className="field">
        <label className="label" htmlFor={`${uid}-name`}>
          Activity name
        </label>
        <input
          id={`${uid}-name`}
          ref={nameRef}
          className="input"
          value={v.name}
          maxLength={80}
          placeholder='e.g. "DSA practice"'
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? `${uid}-name-err` : undefined}
          onChange={(e) => set('name', e.target.value)}
        />
        {errors.name && (
          <span id={`${uid}-name-err`} className="error-text">
            {errors.name}
          </span>
        )}
        {dupName && <span className="error-text">You already track an activity with this name.</span>}
      </div>

      <fieldset style={{ border: 0, padding: 0, margin: 0 }} className="field">
        <legend className="label" style={{ padding: 0, marginBottom: 5 }}>
          What do you want to record?
        </legend>
        <div className="type-grid">
          {(Object.keys(TRACKING_TYPE_INFO) as TrackingType[]).map((t) => (
            <label key={t} className="type-card">
              <input
                type="radio"
                name={`${uid}-type`}
                value={t}
                checked={v.trackingType === t}
                disabled={locked && v.trackingType !== t}
                onChange={() => changeType(t)}
              />
              <strong>{TRACKING_TYPE_INFO[t].label}</strong>
              <span className="small muted">{TRACKING_TYPE_INFO[t].blurb}</span>
            </label>
          ))}
        </div>
        {activity && entryCount === null && <Spinner label="Checking existing entries" />}
        {locked && entryCount !== null && (
          <span className="hint">
            The tracking type is locked because this activity already has {entryCount} entr
            {entryCount === 1 ? 'y' : 'ies'}. To measure it differently, create a new activity and archive this one.
            Your history stays intact.
          </span>
        )}
      </fieldset>

      {isDuration && (
        <div className="field">
          <span className="label" id={`${uid}-unit-l`}>
            Time unit
          </span>
          <div className="segmented" role="group" aria-labelledby={`${uid}-unit-l`} style={{ width: 'fit-content' }}>
            {(['minutes', 'hours'] as const).map((u) => (
              <button
                key={u}
                type="button"
                aria-pressed={v.unit === u}
                onClick={() => changeDurationUnit(u)}
              >
                {u === 'minutes' ? 'Minutes' : 'Hours'}
              </button>
            ))}
          </div>
          <span className="hint">
            {activity && hasEntries
              ? 'Durations are stored in minutes, so switching this only changes how values are entered and shown. Past entries keep their exact length.'
              : 'You will enter times in this unit.'}
          </span>
        </div>
      )}

      {isCount && (
        <div className="field">
          <label className="label" htmlFor={`${uid}-unit`}>
            Unit
          </label>
          <input
            id={`${uid}-unit`}
            className="input"
            value={v.unit}
            maxLength={30}
            placeholder="e.g. pages, problems, glasses"
            aria-invalid={!!errors.unit}
            onChange={(e) => set('unit', e.target.value)}
          />
          {errors.unit && <span className="error-text">{errors.unit}</span>}
          {countUnitChanged && (
            <label className="row small" style={{ alignItems: 'flex-start' }}>
              <input type="checkbox" checked={ackRelabel} onChange={(e) => setAckRelabel(e.target.checked)} />
              <span>
                This activity has {entryCount} past entr{entryCount === 1 ? 'y' : 'ies'}. Their numbers will not change,
                but they will be shown as "{v.unit.trim() || '...'}" instead of "{activity?.unit}". Only continue if
                it is the same quantity under a new label.
              </span>
            </label>
          )}
        </div>
      )}

      <div className="field">
        <label className="label" htmlFor={`${uid}-cat`}>
          Category <span className="faint">(optional)</span>
        </label>
        <input
          id={`${uid}-cat`}
          className="input"
          list={`${uid}-cats`}
          value={v.category}
          maxLength={40}
          placeholder="e.g. Health & fitness"
          onChange={(e) => set('category', e.target.value)}
        />
        <datalist id={`${uid}-cats`}>
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {errors.category && <span className="error-text">{errors.category}</span>}
      </div>

      <details className="advanced" open={advancedOpenByDefault}>
        <summary>Targets, appearance and notes</summary>
        <div className="stack">
          {v.trackingType !== 'checkbox' && (
            <div className="field">
              <label className="label" htmlFor={`${uid}-target`}>
                {targetLabel} <span className="faint">(optional{targetUnit ? `, in ${targetUnit}` : ''})</span>
              </label>
              <input
                id={`${uid}-target`}
                className="input"
                inputMode="decimal"
                style={{ maxWidth: 180 }}
                value={v.target}
                placeholder={isDuration ? (v.unit === 'hours' ? 'e.g. 3' : 'e.g. 180') : 'e.g. 3'}
                aria-invalid={!!errors.target}
                onChange={(e) => set('target', e.target.value)}
              />
              {errors.target ? (
                <span className="error-text">{errors.target}</span>
              ) : (
                <span className="hint">Leave empty if you do not want a target. Progress is only shown when one exists.</span>
              )}
            </div>
          )}

          {v.trackingType !== 'checkbox' && (
            <div className="field">
              <label className="label" htmlFor={`${uid}-dir`}>
                Direction
              </label>
              <select
                id={`${uid}-dir`}
                className="select"
                value={v.direction}
                onChange={(e) => set('direction', e.target.value as Direction)}
              >
                {(Object.keys(DIRECTION_INFO) as Direction[]).map((d) => (
                  <option key={d} value={d}>
                    {DIRECTION_INFO[d].label} - {DIRECTION_INFO[d].blurb}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <span className="label" id={`${uid}-color-l`}>
              Color
            </span>
            <div className="swatches" role="radiogroup" aria-labelledby={`${uid}-color-l`}>
              {ACTIVITY_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={v.color.toLowerCase() === c}
                  aria-label={`Color ${c}`}
                  className="swatch"
                  style={{ background: c }}
                  onClick={() => set('color', c)}
                />
              ))}
              <input
                type="color"
                aria-label="Custom color"
                value={v.color}
                onChange={(e) => set('color', e.target.value)}
                style={{ width: 30, height: 30, padding: 0, border: 0, background: 'none' }}
              />
            </div>
            {errors.color && <span className="error-text">{errors.color}</span>}
          </div>

          <div className="field">
            <span className="label" id={`${uid}-icon-l`}>
              Icon <span className="faint">(optional)</span>
            </span>
            <div className="icon-grid" role="radiogroup" aria-labelledby={`${uid}-icon-l`}>
              <button
                type="button"
                role="radio"
                aria-checked={v.icon === null}
                aria-label="No icon"
                className="icon-btn"
                onClick={() => set('icon', null)}
              >
                <span className="small">None</span>
              </button>
              {Object.entries(ICONS).map(([key, { label, Icon }]) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={v.icon === key}
                  aria-label={label}
                  title={label}
                  className="icon-btn"
                  onClick={() => set('icon', key)}
                >
                  <Icon size={18} aria-hidden />
                </button>
              ))}
            </div>
          </div>

          <label className="row">
            <input type="checkbox" checked={v.notesEnabled} onChange={(e) => set('notesEnabled', e.target.checked)} />
            <span>Allow notes on entries</span>
          </label>
        </div>
      </details>

      <div className="modal-foot">
        <button type="button" className="btn" onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="btn primary" disabled={saving || (!!activity && entryCount === null)}>
          {saving ? 'Saving...' : activity ? 'Save changes' : 'Create activity'}
        </button>
      </div>
    </form>
  );
}
