-- LifeMetrics: flexible, user-owned activity system.
-- Tables: activities, activity_entries, streak_rules, user_settings.
-- Every row belongs to one auth user and is protected by Row Level Security.
-- Requires PostgreSQL 15+ (Supabase default): uses ON DELETE SET NULL (column).

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- activities
-- duration values and targets are stored in MINUTES; `unit` ('minutes'|'hours')
-- is only the display/input unit, so switching it never reinterprets history.
-- ---------------------------------------------------------------------------
create table public.activities (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null,
  category       text,
  tracking_type  text not null,
  unit           text,
  daily_target   numeric,
  direction      text not null default 'neutral',
  color          text not null default '#2a78d6',
  icon           text,
  notes_enabled  boolean not null default false,
  is_active      boolean not null default true,
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  -- lets entries reference (activity_id, user_id) so ownership can never diverge
  constraint activities_id_user_key unique (id, user_id),
  constraint activities_name_len check (char_length(btrim(name)) between 1 and 80),
  constraint activities_category_len check (category is null or char_length(btrim(category)) between 1 and 40),
  constraint activities_tracking_type check (tracking_type in ('duration', 'count', 'checkbox')),
  constraint activities_direction check (direction in ('positive', 'negative', 'neutral')),
  constraint activities_color_fmt check (color ~ '^#[0-9a-fA-F]{6}$'),
  constraint activities_icon_len check (icon is null or char_length(icon) <= 40),
  constraint activities_target_positive check (daily_target is null or (daily_target > 0 and daily_target <= 1000000)),
  constraint activities_unit_rules check (
    (tracking_type = 'checkbox' and unit is null and daily_target is null)
    or (tracking_type = 'duration' and unit in ('minutes', 'hours')
        and (daily_target is null or daily_target <= 1440))
    or (tracking_type = 'count' and unit is not null and char_length(btrim(unit)) between 1 and 30)
  )
);

create unique index activities_user_name_key on public.activities (user_id, lower(btrim(name)));
create index activities_user_sort_idx on public.activities (user_id, sort_order, created_at);
create index activities_user_active_idx on public.activities (user_id, is_active);

-- ---------------------------------------------------------------------------
-- activity_entries
-- One row per logged session. Daily totals are computed by queries/app logic.
-- Checkbox activities: one row per day, value 1 = done, 0 = explicitly skipped.
-- ---------------------------------------------------------------------------
create table public.activity_entries (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  activity_id    uuid not null,
  -- copied from the parent activity by trigger (cannot be spoofed by clients)
  tracking_type  text not null,
  entry_date     date not null,
  value          numeric not null,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  -- the activity must belong to the same user as the entry
  constraint activity_entries_activity_owner_fk
    foreign key (activity_id, user_id)
    references public.activities (id, user_id) on delete cascade,
  constraint activity_entries_value_range check (value >= 0 and value <= 1000000),
  constraint activity_entries_notes_len check (notes is null or char_length(notes) <= 500)
);

create index activity_entries_user_date_idx on public.activity_entries (user_id, entry_date);
create index activity_entries_activity_date_idx on public.activity_entries (activity_id, entry_date);
-- a checkbox activity can only have one entry per day
create unique index activity_entries_checkbox_once_key
  on public.activity_entries (activity_id, entry_date)
  where tracking_type = 'checkbox';

-- ---------------------------------------------------------------------------
-- streak_rules: explicit, user-defined definition of a "successful day"
--   any_log       - any entry logged that day
--   activity_goal - one activity met its goal that day
--   all_goals     - every selected activity met its goal that day
-- ---------------------------------------------------------------------------
create table public.streak_rules (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name          text not null,
  rule_type     text not null,
  activity_ids  uuid[] not null default '{}',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint streak_rules_id_user_key unique (id, user_id),
  constraint streak_rules_name_len check (char_length(btrim(name)) between 1 and 80),
  constraint streak_rules_type check (rule_type in ('any_log', 'activity_goal', 'all_goals')),
  constraint streak_rules_ids_shape check (
    (rule_type = 'any_log' and cardinality(activity_ids) = 0)
    or (rule_type = 'activity_goal' and cardinality(activity_ids) = 1)
    or (rule_type = 'all_goals' and cardinality(activity_ids) between 1 and 50)
  )
);
create index streak_rules_user_idx on public.streak_rules (user_id);

-- ---------------------------------------------------------------------------
-- user_settings: onboarding state and dashboard preferences
-- ---------------------------------------------------------------------------
create table public.user_settings (
  user_id                 uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  onboarding_completed    boolean not null default false,
  -- empty = dashboard highlights show all active activities
  dashboard_activity_ids  uuid[] not null default '{}',
  default_streak_rule_id  uuid,
  week_starts_on          smallint not null default 1,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),

  constraint user_settings_week_start check (week_starts_on in (0, 1)),
  constraint user_settings_dashboard_len check (cardinality(dashboard_activity_ids) <= 100),
  constraint user_settings_rule_fk
    foreign key (default_streak_rule_id, user_id)
    references public.streak_rules (id, user_id)
    on delete set null (default_streak_rule_id)
);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create trigger activities_set_updated_at before update on public.activities
  for each row execute function public.set_updated_at();
create trigger activity_entries_set_updated_at before update on public.activity_entries
  for each row execute function public.set_updated_at();
create trigger streak_rules_set_updated_at before update on public.streak_rules
  for each row execute function public.set_updated_at();
create trigger user_settings_set_updated_at before update on public.user_settings
  for each row execute function public.set_updated_at();

create or replace function public.activities_guard()
returns trigger language plpgsql as $$
declare
  n integer;
begin
  if tg_op = 'INSERT' then
    select count(*) into n from public.activities where user_id = new.user_id;
    if n >= 100 then
      raise exception 'Activity limit reached (100 per user)' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.user_id <> old.user_id then
    raise exception 'The owner of an activity cannot be changed' using errcode = 'check_violation';
  end if;
  if new.tracking_type <> old.tracking_type
     and exists (select 1 from public.activity_entries e where e.activity_id = old.id) then
    raise exception 'Tracking type cannot be changed once entries exist. Create a new activity instead.'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger activities_guard_trg before insert or update on public.activities
  for each row execute function public.activities_guard();

create or replace function public.activity_entries_validate()
returns trigger language plpgsql as $$
declare
  a_type text;
  a_active boolean;
  n integer;
begin
  select tracking_type, is_active into a_type, a_active
    from public.activities
   where id = new.activity_id and user_id = new.user_id;
  if not found then
    raise exception 'Activity not found' using errcode = 'foreign_key_violation';
  end if;

  new.tracking_type := a_type;

  if tg_op = 'UPDATE' then
    if new.activity_id <> old.activity_id or new.user_id <> old.user_id then
      raise exception 'An entry cannot be moved to another activity or owner' using errcode = 'check_violation';
    end if;
  else
    if not a_active then
      raise exception 'Cannot add entries to an archived activity. Restore it first.' using errcode = 'check_violation';
    end if;
    -- one day of slack so every timezone can log "today"
    if new.entry_date > (now() at time zone 'utc')::date + 1 then
      raise exception 'Entries cannot be logged for future dates' using errcode = 'check_violation';
    end if;
    select count(*) into n from public.activity_entries
     where activity_id = new.activity_id and entry_date = new.entry_date;
    if n >= 50 then
      raise exception 'Too many entries for one activity on one day (max 50)' using errcode = 'check_violation';
    end if;
  end if;

  if a_type = 'checkbox' and new.value not in (0, 1) then
    raise exception 'Checkbox entries must be 0 (not done) or 1 (done)' using errcode = 'check_violation';
  end if;
  if a_type = 'duration' and new.value > 1440 then
    raise exception 'A single duration entry cannot exceed 1440 minutes' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger activity_entries_validate_trg before insert or update on public.activity_entries
  for each row execute function public.activity_entries_validate();

-- Deleting an activity removes it from streak rules and dashboard highlights.
create or replace function public.activities_cleanup_refs()
returns trigger language plpgsql as $$
begin
  delete from public.streak_rules
   where user_id = old.user_id
     and old.id = any (activity_ids)
     and (rule_type = 'activity_goal' or cardinality(activity_ids) = 1);
  update public.streak_rules
     set activity_ids = array_remove(activity_ids, old.id)
   where user_id = old.user_id and old.id = any (activity_ids);
  update public.user_settings
     set dashboard_activity_ids = array_remove(dashboard_activity_ids, old.id)
   where user_id = old.user_id and old.id = any (dashboard_activity_ids);
  return old;
end $$;

create trigger activities_cleanup_refs_trg after delete on public.activities
  for each row execute function public.activities_cleanup_refs();

-- ---------------------------------------------------------------------------
-- Row Level Security: a user only ever sees and changes their own rows.
-- ---------------------------------------------------------------------------
alter table public.activities       enable row level security;
alter table public.activity_entries enable row level security;
alter table public.streak_rules     enable row level security;
alter table public.user_settings    enable row level security;

revoke all on public.activities, public.activity_entries, public.streak_rules, public.user_settings from anon;
grant select, insert, update, delete
  on public.activities, public.activity_entries, public.streak_rules, public.user_settings
  to authenticated;

create policy activities_select on public.activities
  for select to authenticated using (user_id = (select auth.uid()));
create policy activities_insert on public.activities
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy activities_update on public.activities
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy activities_delete on public.activities
  for delete to authenticated using (user_id = (select auth.uid()));

create policy entries_select on public.activity_entries
  for select to authenticated using (user_id = (select auth.uid()));
create policy entries_insert on public.activity_entries
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy entries_update on public.activity_entries
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy entries_delete on public.activity_entries
  for delete to authenticated using (user_id = (select auth.uid()));

create policy streak_rules_select on public.streak_rules
  for select to authenticated using (user_id = (select auth.uid()));
create policy streak_rules_insert on public.streak_rules
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy streak_rules_update on public.streak_rules
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy streak_rules_delete on public.streak_rules
  for delete to authenticated using (user_id = (select auth.uid()));

create policy user_settings_select on public.user_settings
  for select to authenticated using (user_id = (select auth.uid()));
create policy user_settings_insert on public.user_settings
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy user_settings_update on public.user_settings
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy user_settings_delete on public.user_settings
  for delete to authenticated using (user_id = (select auth.uid()));
