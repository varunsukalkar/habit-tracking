# LifeMetrics

A personal analytics app where **every user defines their own activities**. There is no built-in list of
"study hours" or "gym hours": activities, units, targets, dashboards, calendars and streak rules are all built from
what the signed-in user creates and logs.

Stack: React 19 + TypeScript + Vite, React Router, Recharts, Supabase (Auth + Postgres + Row Level Security).

## Setup

1. **Create a Supabase project** (free tier is fine).
2. **Apply the migration.** Either paste `supabase/migrations/20260101000000_flexible_activities.sql` into the
   Supabase SQL editor and run it, or use the CLI (`supabase db push`). It needs PostgreSQL 15+ (the Supabase default).
3. **Auth settings** (Authentication, Providers, Email): email + password is used. For quick local trials, turn off
   "Confirm email"; otherwise new users must click the confirmation link before signing in.
4. **Environment variables.** Copy `.env.example` to `.env`:

   | Variable | Where to find it |
   |---|---|
   | `VITE_SUPABASE_URL` | Project Settings, API, Project URL |
   | `VITE_SUPABASE_ANON_KEY` | Project Settings, API, `anon` public key |

   Only the public anon key is used in the browser. Never put the `service_role` key in a `VITE_` variable. All data
   access is protected by RLS, not by hiding keys.
5. `npm install`, then `npm run dev` (development) or `npm run build` (production bundle in `dist/`).

If the variables are missing the app shows a "Connect Supabase" screen instead of failing silently.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Typecheck + production build |
| `npm test` | Unit tests plus database/RLS tests (see below) |
| `node scripts/dev-supabase.mjs` | Optional local stand-in for Supabase (see "Trying it without Supabase") |
| `node tests/e2e/smoke.mjs`, `node tests/e2e/flows.mjs` | Optional browser tests (need Chrome + the local stand-in) |

## Data model

All tables are in `public`, every row has a `user_id`, and RLS is enabled on every table.

**`activities`**: `id, user_id, name, category, tracking_type (duration|count|checkbox), unit, daily_target, direction
(positive|negative|neutral), color, icon, notes_enabled, is_active, sort_order, created_at, updated_at`

**`activity_entries`**: `id, user_id, activity_id, tracking_type, entry_date, value, notes, created_at, updated_at`

**`streak_rules`**: user-defined definition of a successful day (`any_log`, `activity_goal`, `all_goals`) plus the
activity ids involved.

**`user_settings`**: onboarding state, dashboard highlight selection, default streak rule, week start day.

Design decisions worth knowing:

- **Duration values and targets are stored in minutes.** `unit` (`minutes`/`hours`) is only how the user enters and sees
  time, so switching it can never reinterpret history.
- **Checkbox entries**: `1` = done, `0` = explicitly marked not done. No row at all = not logged. A checkbox activity
  has at most one entry per day (partial unique index).
- **Duration/count entries are sessions.** Each is its own row (up to 50 per activity per day); daily totals are summed in
  application logic. Nothing overwrites a previous session.
- **Missing is not zero.** A day without rows is "not logged" everywhere: charts leave a gap, averages and goal rates
  use logged days only, and streak/calendar views never mark it as failed. A logged `0` is real data and is shown
  differently (outlined cell, "0m").
- **Tracking type is locked once an activity has entries** (UI and a database trigger). To measure something
  differently, create a new activity and archive the old one. Changing a count activity's unit label requires explicit
  confirmation because past numbers are re-labelled, not converted.
- **Archive keeps history.** Archived activities leave the daily form but remain in charts, calendars and detail pages
  ("Include archived" on the dashboard). **Delete** removes the activity and its entries, and the confirmation dialog
  states the number of entries that will be lost and offers "Archive instead".
- Deleting an activity also removes it from dashboard highlights and streak rules (database trigger).
- Different units are never added together: charts group duration activities together, count activities by identical unit
  label, and checkboxes separately.

## Security and RLS

- RLS is enabled on all four tables with `select/insert/update/delete` policies restricted to
  `user_id = auth.uid()`. The `anon` role has no table privileges.
- `user_id` defaults to `auth.uid()` in the database; the client never supplies an owner, and a spoofed owner is
  rejected by the `with check` policies.
- `activity_entries` has a **composite foreign key** `(activity_id, user_id) -> activities(id, user_id)`, so an entry's
  owner is always the owner of its activity.
- Triggers enforce what check constraints cannot: entry value rules by tracking type (checkbox 0/1, duration at most
  1440 minutes per entry), no entries on future dates (one day of timezone slack), no new entries on archived activities,
  `tracking_type` copied from the parent activity (clients cannot spoof it), tracking type locked after entries exist,
  and limits of 100 activities per user and 50 entries per activity per day.
- Constraints: name length, hex colour, unit/target rules per tracking type, unique activity name per user
  (case-insensitive), non-negative values.
- Indexes: `activities(user_id, sort_order, created_at)`, `activities(user_id, is_active)`,
  `activity_entries(user_id, entry_date)`, `activity_entries(activity_id, entry_date)`.

Streak rules store activity ids in an array (no foreign key). The app only resolves ids against the user's own activities,
so a foreign id would have no effect and would expose nothing.

## Features

- **Onboarding** for new users: welcome screen, create your own activities, optional suggestion chips grouped by
  category (nothing is added unless the user selects it), or skip.
- **Create/edit activity**: name, tracking type, unit, category (with autocomplete from the user's own categories),
  optional target and direction (a negative-direction target is a daily *limit*), colour, icon, notes. Advanced options
  are collapsed for first-time use.
- **Daily logging** for any date up to today: the input adapts to the tracking type; sessions are listed separately with
  a visible day total; edit and delete with confirmation; "Same as yesterday" filter reuses the activity list without
  copying values; target progress shows only when a target exists.
- **Dashboard**: highlights table (works from 2 to 20+ activities: search, group by category, pagination), user-chosen
  highlight set, date range / category / activity filters, per-unit trend charts, time distribution, streak, consistency
  heatmap.
- **Calendar**: overall and per-activity heatmap plus month view, tooltips (date, value, unit, target progress), click a
  day to see its entries.
- **Streak rules** (Settings): "log anything", "meet one activity's goal", "complete a set of activities". Streaks are
  computed over the last 12 months of data. Today stays open: an empty today does not reset a streak.
- **Activity detail**: 12-month history, KPIs, trend and logged days for one activity.

## Tests

`npm test` runs:

- `tests/logic.test.ts`: date handling (leap years, DST, week/month boundaries), activity and entry validation,
  analytics (sessions, logged-days-only averages, targets and limits, unit grouping, weekly buckets) and streak rules.
- `tests/db.test.ts`: applies the real migration to an in-process PostgreSQL (PGlite) and verifies RLS isolation between
  users, ownership consistency, anon lockout, per-type value validation, checkbox uniqueness, locked tracking type,
  archive/delete behaviour and reference cleanup.

## Trying it without Supabase

`node scripts/dev-supabase.mjs` starts a local server on port 54321 that implements just the auth and REST calls this
app uses, backed by PGlite running the real migration (constraints, triggers and RLS included). Data is in memory.

```
node scripts/dev-supabase.mjs
VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY=local npm run dev
```

It is a development convenience, not a Supabase replacement. The optional browser tests in `tests/e2e` run against it.

## Known limitations

- Streaks and the heatmap look back 12 months; "longest streak" is the longest within that window.
- The dashboard date range is limited to one year, and "vs previous" compares only when the previous period was loaded.
- Entries are loaded per date range in pages of 1000; very heavy users will see slower dashboards on 12-month ranges.
- Reordering uses up/down buttons (keyboard friendly) rather than drag and drop.
- Streak rules reference activities by id array; if an activity is archived, a rule requiring it can no longer be met
  for new days (the Settings page flags this).
- Migrating existing data from a previous schema is not applicable: the project started empty. A future tracking-type
  migration would need an explicit, validated conversion; today the app prevents the change instead.
