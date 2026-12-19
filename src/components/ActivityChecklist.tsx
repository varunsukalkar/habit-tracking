import { useState } from 'react';
import type { Activity } from '../lib/types';
import { Badge } from './icons';

export default function ActivityChecklist({
  activities,
  selected,
  onChange,
  mode = 'multi',
  label,
}: {
  activities: Activity[];
  selected: string[];
  onChange: (ids: string[]) => void;
  mode?: 'multi' | 'single';
  label: string;
}) {
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const list = activities.filter(
    (a) => !query || a.name.toLowerCase().includes(query) || (a.category ?? '').toLowerCase().includes(query),
  );
  const set = new Set(selected);

  function toggle(id: string) {
    if (mode === 'single') return onChange([id]);
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      {activities.length > 8 && (
        <input
          className="input sm"
          type="search"
          aria-label={`Search ${label}`}
          placeholder="Search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      )}
      <div className="checklist" role="group" aria-label={label}>
        {list.length === 0 && <span className="small muted" style={{ padding: 6 }}>No matches.</span>}
        {list.map((a) => (
          <label key={a.id}>
            <input
              type={mode === 'single' ? 'radio' : 'checkbox'}
              name={mode === 'single' ? label : undefined}
              checked={set.has(a.id)}
              onChange={() => toggle(a.id)}
            />
            <Badge color={a.color} icon={a.icon} name={a.name} size="sm" />
            <span className="grow">{a.name}</span>
            {a.category && <span className="small faint">{a.category}</span>}
            {!a.is_active && <span className="tag warn">Archived</span>}
          </label>
        ))}
      </div>
    </div>
  );
}
