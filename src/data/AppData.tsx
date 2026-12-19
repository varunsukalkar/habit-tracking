import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Activity, ActivityInput, StreakRule, UserSettings } from '../lib/types';
import * as api from './api';
import { useAuth } from './AuthContext';

type Status = 'loading' | 'ready' | 'error';

interface AppData {
  userId: string;
  status: Status;
  error: string | null;
  activities: Activity[];
  activeActivities: Activity[];
  archivedActivities: Activity[];
  categories: string[];
  settings: UserSettings;
  rules: StreakRule[];
  reload: () => Promise<void>;
  createActivity: (input: ActivityInput) => Promise<Activity>;
  createActivities: (inputs: ActivityInput[]) => Promise<Activity[]>;
  editActivity: (id: string, patch: Partial<ActivityInput>) => Promise<Activity>;
  setArchived: (id: string, archived: boolean) => Promise<void>;
  removeActivity: (id: string) => Promise<void>;
  moveActivity: (id: string, direction: -1 | 1, scope: Activity[]) => Promise<void>;
  saveSettings: (patch: Partial<Omit<UserSettings, 'user_id'>>) => Promise<void>;
  createRule: (input: api.RuleInput) => Promise<StreakRule>;
  editRule: (id: string, input: api.RuleInput) => Promise<StreakRule>;
  removeRule: (id: string) => Promise<void>;
}

const Ctx = createContext<AppData | null>(null);

const DEFAULT_SETTINGS = (userId: string): UserSettings => ({
  user_id: userId,
  onboarding_completed: false,
  dashboard_activity_ids: [],
  default_streak_rule_id: null,
  week_starts_on: 1,
});

export function AppDataProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user!.id;
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<string | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [settings, setSettings] = useState<UserSettings>(() => DEFAULT_SETTINGS(userId));
  const [rules, setRules] = useState<StreakRule[]>([]);
  const activitiesRef = useRef(activities);
  activitiesRef.current = activities;

  const reload = useCallback(async () => {
    try {
      setError(null);
      const [a, s, r] = await Promise.all([api.fetchActivities(), api.fetchOrCreateSettings(), api.fetchRules()]);
      setActivities(a);
      setSettings(s);
      setRules(r);
      setStatus('ready');
    } catch (e) {
      setError((e as Error).message);
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    setStatus('loading');
    void reload();
  }, [reload, userId]);

  const value = useMemo<AppData>(() => {
    const nextSort = () => activitiesRef.current.reduce((m, a) => Math.max(m, a.sort_order), -1) + 1;
    const replace = (a: Activity) => setActivities((list) => list.map((x) => (x.id === a.id ? a : x)));

    return {
      userId,
      status,
      error,
      activities,
      activeActivities: activities.filter((a) => a.is_active),
      archivedActivities: activities.filter((a) => !a.is_active),
      categories: [...new Set(activities.map((a) => a.category).filter((c): c is string => !!c))].sort((a, b) =>
        a.localeCompare(b),
      ),
      settings,
      rules,
      reload,
      async createActivity(input) {
        const a = await api.insertActivity(input, nextSort());
        setActivities((list) => [...list, a]);
        return a;
      },
      async createActivities(inputs) {
        const created = await api.insertActivities(inputs, nextSort());
        setActivities((list) => [...list, ...created]);
        return created;
      },
      async editActivity(id, patch) {
        const a = await api.updateActivity(id, patch);
        replace(a);
        return a;
      },
      async setArchived(id, archived) {
        replace(await api.updateActivity(id, { is_active: !archived }));
      },
      async removeActivity(id) {
        await api.deleteActivity(id);
        setActivities((list) => list.filter((a) => a.id !== id));
        // the database also cleans these up; mirror it locally
        const [s, r] = await Promise.all([api.fetchOrCreateSettings(), api.fetchRules()]);
        setSettings(s);
        setRules(r);
      },
      async moveActivity(id, direction, scope) {
        const idx = scope.findIndex((a) => a.id === id);
        const a = scope[idx];
        const b = scope[idx + direction];
        if (idx < 0 || !b) return;
        const results = await Promise.all([
          api.updateActivity(a.id, { sort_order: b.sort_order }),
          api.updateActivity(b.id, { sort_order: a.sort_order }),
        ]);
        setActivities((list) => {
          const map = new Map(results.map((r) => [r.id, r]));
          return list.map((x) => map.get(x.id) ?? x).sort((x, y) => x.sort_order - y.sort_order);
        });
      },
      async saveSettings(patch) {
        setSettings(await api.updateSettings(patch, userId));
      },
      async createRule(input) {
        const r = await api.insertRule(input);
        setRules((list) => [...list, r]);
        return r;
      },
      async editRule(id, input) {
        const r = await api.updateRule(id, input);
        setRules((list) => list.map((x) => (x.id === id ? r : x)));
        return r;
      },
      async removeRule(id) {
        await api.deleteRule(id);
        setRules((list) => list.filter((r) => r.id !== id));
        setSettings((s) => (s.default_streak_rule_id === id ? { ...s, default_streak_rule_id: null } : s));
      },
    };
  }, [userId, status, error, activities, settings, rules, reload]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppData(): AppData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppData must be used inside AppDataProvider');
  return v;
}
