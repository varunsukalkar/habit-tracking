import { useCallback, useEffect, useRef, useState } from 'react';
import type { Entry } from '../lib/types';
import { fetchEntries } from './api';

interface State {
  key: string;
  entries: Entry[];
  loading: boolean;
  error: string | null;
}

/**
 * Loads the signed-in user's entries for a date range (RLS limits the rows server-side).
 * `loading` is true only while a different range is loading; a plain reload keeps the old rows on screen.
 */
export function useEntries(from: string, to: string, activityId?: string) {
  const key = `${from}|${to}|${activityId ?? ''}`;
  const [state, setState] = useState<State>({ key, entries: [], loading: true, error: null });
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setState((s) =>
      s.key === key ? { ...s, error: null } : { key, entries: [], loading: true, error: null },
    );
    try {
      const entries = await fetchEntries(from, to, activityId);
      if (mine === seq.current) setState({ key, entries, loading: false, error: null });
    } catch (e) {
      if (mine === seq.current) setState((s) => ({ ...s, key, loading: false, error: (e as Error).message }));
    }
  }, [from, to, activityId, key]);

  useEffect(() => {
    void load();
  }, [load]);

  const stale = state.key !== key;
  return {
    entries: stale ? [] : state.entries,
    loading: stale || state.loading,
    error: stale ? null : state.error,
    reload: load,
  };
}
