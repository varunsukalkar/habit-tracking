import { useState, type FormEvent } from 'react';
import { Flame, Pencil, Plus, Trash2 } from 'lucide-react';
import { useAppData } from '../data/AppData';
import { useAuth } from '../data/AuthContext';
import type { StreakRule, StreakRuleType } from '../lib/types';
import { describeRule, isRuleUsable, ruleHasArchivedActivity } from '../lib/streaks';
import ActivityChecklist from '../components/ActivityChecklist';
import { ConfirmDialog, Modal, PageHead, useToast } from '../components/ui';

const RULE_TYPES: Array<{ type: StreakRuleType; label: string; blurb: string }> = [
  { type: 'any_log', label: 'Log anything', blurb: 'A day counts if you recorded at least one entry for any activity.' },
  {
    type: 'activity_goal',
    label: 'Meet one activity\'s goal',
    blurb: 'A day counts when the chosen activity reaches its target (or is marked done, or is logged if it has no target).',
  },
  {
    type: 'all_goals',
    label: 'Complete a set of activities',
    blurb: 'A day counts only when every chosen activity meets its goal that same day.',
  },
];

function RuleForm({ rule, onClose }: { rule?: StreakRule; onClose: () => void }) {
  const { activities, createRule, editRule } = useAppData();
  const toast = useToast();
  const [name, setName] = useState(rule?.name ?? '');
  const [type, setType] = useState<StreakRuleType>(rule?.rule_type ?? 'any_log');
  const [ids, setIds] = useState<string[]>(rule?.activity_ids ?? []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pool = activities.filter((a) => a.is_active || ids.includes(a.id));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setError('Give the rule a name, e.g. "Study every day".');
    if (type === 'activity_goal' && ids.length !== 1) return setError('Choose exactly one activity.');
    if (type === 'all_goals' && ids.length === 0) return setError('Choose at least one activity.');
    const input = { name: n, rule_type: type, activity_ids: type === 'any_log' ? [] : ids };
    setBusy(true);
    try {
      if (rule) await editRule(rule.id, input);
      else await createRule(input);
      toast.success('Streak rule saved');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      {error && (
        <div className="banner error" role="alert">
          {error}
        </div>
      )}
      <div className="field">
        <label className="label" htmlFor="rule-name">
          Rule name
        </label>
        <input id="rule-name" className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Study every day" autoFocus />
      </div>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label" style={{ padding: 0, marginBottom: 6 }}>
          A successful day is one where...
        </legend>
        <div className="stack" style={{ gap: 8 }}>
          {RULE_TYPES.map((r) => (
            <label key={r.type} className="type-card">
              <input
                type="radio"
                name="rule-type"
                checked={type === r.type}
                onChange={() => {
                  setType(r.type);
                  if (r.type === 'activity_goal') setIds((p) => p.slice(0, 1));
                }}
              />
              <strong>{r.label}</strong>
              <span className="small muted">{r.blurb}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {type !== 'any_log' &&
        (pool.length === 0 ? (
          <p className="muted small">Create an activity first.</p>
        ) : (
          <ActivityChecklist
            activities={pool}
            selected={ids}
            onChange={setIds}
            mode={type === 'activity_goal' ? 'single' : 'multi'}
            label={type === 'activity_goal' ? 'Activity' : 'Activities in this set'}
          />
        ))}
      <p className="hint">
        Days with no entries never count as successful, but today stays open until it ends, so an unlogged today does not
        reset a streak.
      </p>
      <div className="modal-foot">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? 'Saving...' : 'Save rule'}
        </button>
      </div>
    </form>
  );
}

export default function SettingsPage() {
  const { user, signOut } = useAuth();
  const { activities, rules, settings, saveSettings, removeRule } = useAppData();
  const toast = useToast();
  const [editing, setEditing] = useState<StreakRule | 'new' | null>(null);
  const [deleting, setDeleting] = useState<StreakRule | null>(null);

  async function update(patch: Parameters<typeof saveSettings>[0], ok: string) {
    try {
      await saveSettings(patch);
      toast.success(ok);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="stack-lg">
      <PageHead title="Settings" subtitle={user?.email} actions={<button className="btn" onClick={() => void signOut()}>Sign out</button>} />

      <section className="card stack" aria-labelledby="streaks">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <div>
            <h2 id="streaks">Streak rules</h2>
            <p className="small muted">You decide what a successful day means. Nothing is assumed.</p>
          </div>
          <button className="btn primary sm" onClick={() => setEditing('new')}>
            <Plus size={14} aria-hidden /> New rule
          </button>
        </div>
        {rules.length === 0 ? (
          <p className="muted">
            No streak rules yet. Add one to see current and longest streaks on your dashboard, for example "Log anything"
            or "Meet my study target".
          </p>
        ) : (
          rules.map((r) => {
            const usable = isRuleUsable(r, activities);
            return (
              <div key={r.id} className="rule-card row wrap">
                <Flame size={18} aria-hidden />
                <div className="grow">
                  <strong>{r.name}</strong>
                  {settings.default_streak_rule_id === r.id && <span className="tag ok" style={{ marginLeft: 8 }}>Dashboard default</span>}
                  <div className="small muted">{describeRule(r, activities)}</div>
                  {!usable && <div className="small error-text">An activity in this rule no longer exists. Edit the rule.</div>}
                  {usable && ruleHasArchivedActivity(r, activities) && (
                    <div className="small" style={{ color: 'var(--warn)' }}>Includes an archived activity, so new days cannot satisfy it.</div>
                  )}
                </div>
                <div className="actions">
                  {settings.default_streak_rule_id !== r.id && (
                    <button className="btn sm" onClick={() => void update({ default_streak_rule_id: r.id }, 'Default streak rule set')}>
                      Use on dashboard
                    </button>
                  )}
                  <button className="btn icon sm ghost" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}>
                    <Pencil size={16} aria-hidden />
                  </button>
                  <button className="btn icon sm ghost" aria-label={`Delete ${r.name}`} onClick={() => setDeleting(r)}>
                    <Trash2 size={16} aria-hidden />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>

      <section className="card stack" aria-labelledby="prefs">
        <h2 id="prefs">Preferences</h2>
        <div className="field" style={{ maxWidth: 240 }}>
          <label className="label" htmlFor="week-start">
            Week starts on
          </label>
          <select
            id="week-start"
            className="select"
            value={settings.week_starts_on}
            onChange={(e) => void update({ week_starts_on: Number(e.target.value) as 0 | 1 }, 'Preference saved')}
          >
            <option value={1}>Monday</option>
            <option value={0}>Sunday</option>
          </select>
          <span className="hint">Used for weekly totals and calendar layout.</span>
        </div>
      </section>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'New streak rule' : 'Edit streak rule'}>
        <RuleForm rule={editing && editing !== 'new' ? editing : undefined} onClose={() => setEditing(null)} />
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="Delete this streak rule?"
        confirmLabel="Delete rule"
        danger
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          const r = deleting!;
          setDeleting(null);
          try {
            await removeRule(r.id);
            toast.success('Rule deleted');
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      >
        <p>
          "{deleting?.name}" will be removed. Your entries and activities are not affected; only this definition of a
          successful day goes away.
        </p>
      </ConfirmDialog>
    </div>
  );
}
