import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Check, Plus, Sparkles } from 'lucide-react';
import { useAppData } from '../data/AppData';
import { ACTIVITY_COLORS, SUGGESTIONS } from '../lib/constants';
import type { ActivityInput } from '../lib/types';
import { ActivityFormModal } from '../components/ActivityForm';
import { Badge } from '../components/icons';
import { useToast } from '../components/ui';
import { formatTarget } from '../lib/format';

export default function Onboarding() {
  const { activities, settings, createActivities, saveSettings } = useAppData();
  const navigate = useNavigate();
  const toast = useToast();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (settings.onboarding_completed) return <Navigate to="/" replace />;

  const existing = new Set(activities.map((a) => a.name.trim().toLowerCase()));
  const keyOf = (cat: string, name: string) => `${cat}::${name}`;

  function toggle(key: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  }

  async function addSelected() {
    const inputs: ActivityInput[] = [];
    SUGGESTIONS.forEach((group) =>
      group.items.forEach((item) => {
        if (!selected.has(keyOf(group.category, item.name))) return;
        inputs.push({
          name: item.name,
          category: group.category,
          tracking_type: item.tracking_type,
          unit: item.unit,
          daily_target: null,
          direction: item.direction,
          color: ACTIVITY_COLORS[(activities.length + inputs.length) % 8],
          icon: item.icon,
          notes_enabled: false,
        });
      }),
    );
    if (inputs.length === 0) return;
    setBusy(true);
    try {
      await createActivities(inputs);
      setSelected(new Set());
      toast.success(`Added ${inputs.length} activit${inputs.length === 1 ? 'y' : 'ies'}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    try {
      await saveSettings({ onboarding_completed: true });
      navigate('/', { replace: true });
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap" style={{ alignItems: 'start' }}>
      <div className="stack-lg" style={{ width: 'min(860px, 100%)', padding: '12px 0 40px' }}>
        <section className="hero stack">
          <div className="row">
            <Sparkles size={22} aria-hidden />
            <span className="small" style={{ fontWeight: 600 }}>
              Welcome to LifeMetrics
            </span>
          </div>
          <h1>Track anything in your life.</h1>
          <p className="muted" style={{ maxWidth: 620 }}>
            There is no fixed list. Study, gym, client work, reading, water, meditation, a hobby nobody else has: you
            decide what to measure, how to measure it (time, a count, or a simple yes/no), and what a good day looks
            like. You can change all of it later.
          </p>
          <div className="row wrap">
            <button className="btn primary" onClick={() => setFormOpen(true)}>
              <Plus size={16} aria-hidden /> Create my own activity
            </button>
          </div>
        </section>

        <section className="card stack" aria-labelledby="mine">
          <h2 id="mine">Your activities {activities.length > 0 && <span className="faint">({activities.length})</span>}</h2>
          {activities.length === 0 ? (
            <p className="muted">
              Nothing yet. Create your own above, pick from the ideas below, or skip and add activities whenever you
              like.
            </p>
          ) : (
            <ul className="row wrap" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {activities.map((a) => (
                <li key={a.id} className="row tag" style={{ padding: '4px 10px 4px 4px', gap: 8 }}>
                  <Badge color={a.color} icon={a.icon} name={a.name} size="sm" />
                  <span>{a.name}</span>
                  <span className="faint">{a.tracking_type}</span>
                  {formatTarget(a) && <span className="faint">{formatTarget(a)}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card stack" aria-labelledby="ideas">
          <div>
            <h2 id="ideas">Need ideas? (optional)</h2>
            <p className="muted small" style={{ marginTop: 4 }}>
              These are only suggestions. Nothing is added unless you select it and press the button, and you can edit
              every detail afterwards.
            </p>
          </div>
          {SUGGESTIONS.map((group) => (
            <div key={group.category} className="suggest-group">
              <h3>{group.category}</h3>
              <div className="row wrap" role="group" aria-label={group.category}>
                {group.items.map((item) => {
                  const key = keyOf(group.category, item.name);
                  const added = existing.has(item.name.toLowerCase());
                  const on = selected.has(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      className="chip"
                      aria-pressed={on}
                      disabled={added}
                      onClick={() => toggle(key)}
                    >
                      {(on || added) && <Check size={14} aria-hidden />}
                      {item.name}
                      {added && <span className="faint">added</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div>
            <button className="btn" disabled={selected.size === 0 || busy} onClick={() => void addSelected()}>
              {selected.size === 0 ? 'Select ideas to add' : `Add ${selected.size} selected`}
            </button>
          </div>
        </section>

        <div className="row spread wrap">
          <button className="btn ghost" onClick={() => void finish()} disabled={busy}>
            Skip for now
          </button>
          <button className="btn primary" onClick={() => void finish()} disabled={busy || activities.length === 0}>
            Go to my dashboard
          </button>
        </div>
      </div>
      <ActivityFormModal open={formOpen} onClose={() => setFormOpen(false)} />
    </div>
  );
}
