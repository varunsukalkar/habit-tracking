export type TrackingType = 'duration' | 'count' | 'checkbox';
export type Direction = 'positive' | 'negative' | 'neutral';
export type DurationUnit = 'minutes' | 'hours';

export interface Activity {
  id: string;
  user_id: string;
  name: string;
  category: string | null;
  tracking_type: TrackingType;
  /** duration: 'minutes' | 'hours' (display unit); count: free-text label; checkbox: null */
  unit: string | null;
  /** duration targets are stored in minutes; count targets in the activity's unit */
  daily_target: number | null;
  direction: Direction;
  color: string;
  icon: string | null;
  notes_enabled: boolean;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** Fields the client may write when creating or editing an activity (canonical units). */
export interface ActivityInput {
  name: string;
  category: string | null;
  tracking_type: TrackingType;
  unit: string | null;
  daily_target: number | null;
  direction: Direction;
  color: string;
  icon: string | null;
  notes_enabled: boolean;
}

export interface Entry {
  id: string;
  user_id: string;
  activity_id: string;
  tracking_type: TrackingType;
  /** YYYY-MM-DD */
  entry_date: string;
  /** duration: minutes; count: quantity; checkbox: 1 done / 0 skipped */
  value: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type StreakRuleType = 'any_log' | 'activity_goal' | 'all_goals';

export interface StreakRule {
  id: string;
  user_id: string;
  name: string;
  rule_type: StreakRuleType;
  activity_ids: string[];
  created_at: string;
  updated_at: string;
}

export interface UserSettings {
  user_id: string;
  onboarding_completed: boolean;
  dashboard_activity_ids: string[];
  default_streak_rule_id: string | null;
  week_starts_on: 0 | 1;
}

export interface DateRange {
  from: string;
  to: string;
}
