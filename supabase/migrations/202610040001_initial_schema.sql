-- Master Planner: initial canonical schema.
-- Forward-only migration. Do not edit after deployment.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.touch_record()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  new.version = old.version + 1;
  return new;
end;
$$;

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'My planner',
  status text not null default 'active' check (status in ('active', 'recovery', 'suspended')),
  deletion_requested_at timestamptz,
  purge_after timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (owner_user_id),
  unique (id, owner_user_id),
  check (purge_after is null or deletion_requested_at is not null),
  check (purge_after is null or purge_after >= deletion_requested_at)
);

create table public.account_members (
  account_id uuid not null references public.accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (account_id, user_id)
);

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_id uuid not null unique references public.accounts(id) on delete cascade,
  display_name text,
  timezone text not null default 'UTC',
  locale text not null default 'en',
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, user_id)
);

create table public.preferences (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null unique references public.accounts(id) on delete cascade,
  guided_mode boolean not null default true,
  reduced_motion boolean not null default false,
  daily_capacity_minutes integer not null default 360 check (daily_capacity_minutes between 30 and 1440),
  week_starts_on smallint not null default 1 check (week_starts_on between 0 and 6),
  quiet_hours_start time,
  quiet_hours_end time,
  notification_paused_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id)
);

create table public.enabled_hubs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  hub_key text not null check (hub_key in ('plan', 'outcomes', 'routines', 'learning', 'reflection', 'money', 'health', 'lifestyle')),
  enabled boolean not null default true,
  sort_order smallint not null check (sort_order between 1 and 8),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, hub_key),
  unique (account_id, sort_order),
  unique (account_id, id)
);

create table public.areas (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null,
  color text,
  sort_order integer not null default 0,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id)
);

create table public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 10000),
  kind text not null default 'capture' check (kind in ('capture', 'task', 'note', 'idea', 'distraction')),
  source text not null default 'manual',
  processed_at timestamptz,
  resolution text check (resolution in ('task', 'event', 'note', 'project', 'reference', 'deleted')),
  resolved_record_id uuid,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  area_id uuid,
  title text not null,
  description text,
  desired_outcome text,
  status text not null default 'active' check (status in ('planned', 'active', 'paused', 'completed', 'cancelled')),
  start_date date,
  target_date date,
  completed_at timestamptz,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  foreign key (account_id, area_id) references public.areas(account_id, id) on delete set null (area_id),
  check (target_date is null or start_date is null or target_date >= start_date)
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  area_id uuid,
  title text not null,
  description text,
  current_value numeric(14,2),
  target_value numeric(14,2),
  unit text,
  status text not null default 'active' check (status in ('planned', 'active', 'paused', 'achieved', 'released')),
  target_date date,
  achieved_at timestamptz,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  foreign key (account_id, area_id) references public.areas(account_id, id) on delete set null (area_id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  area_id uuid,
  project_id uuid,
  goal_id uuid,
  title text not null,
  next_action text,
  status text not null default 'open' check (status in ('open', 'in_progress', 'completed', 'cancelled')),
  energy_level text check (energy_level in ('low', 'medium', 'high')),
  estimate_minutes integer check (estimate_minutes between 1 and 1440),
  due_at timestamptz,
  scheduled_for date,
  priority_rank smallint check (priority_rank between 1 and 3),
  completed_at timestamptz,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  foreign key (account_id, area_id) references public.areas(account_id, id) on delete set null (area_id),
  foreign key (account_id, project_id) references public.projects(account_id, id) on delete set null (project_id),
  foreign key (account_id, goal_id) references public.goals(account_id, id) on delete set null (goal_id)
);

create table public.task_occurrences (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  task_id uuid not null,
  occurrence_date date not null,
  status text not null default 'planned' check (status in ('planned', 'completed', 'skipped', 'deferred')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, task_id, occurrence_date),
  unique (account_id, id),
  foreign key (account_id, task_id) references public.tasks(account_id, id) on delete cascade
);

create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  area_id uuid,
  project_id uuid,
  title text not null,
  description text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  location text,
  source text not null default 'manual',
  external_id text,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  unique nulls not distinct (account_id, source, external_id),
  foreign key (account_id, area_id) references public.areas(account_id, id) on delete set null (area_id),
  foreign key (account_id, project_id) references public.projects(account_id, id) on delete set null (project_id),
  check (ends_at >= starts_at)
);

create table public.project_milestones (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  project_id uuid not null,
  title text not null,
  target_date date,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  foreign key (account_id, project_id) references public.projects(account_id, id) on delete cascade
);

create table public.goal_measurements (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  goal_id uuid not null,
  measured_on date not null default current_date,
  value numeric(14,2) not null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, goal_id, measured_on),
  unique (account_id, id),
  foreign key (account_id, goal_id) references public.goals(account_id, id) on delete cascade
);

create table public.habits (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  area_id uuid,
  title text not null,
  minimum_version text,
  cadence jsonb not null default '{"type":"daily"}'::jsonb,
  active boolean not null default true,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  foreign key (account_id, area_id) references public.areas(account_id, id) on delete set null (area_id)
);

create table public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  habit_id uuid not null,
  logged_on date not null default current_date,
  outcome text not null check (outcome in ('complete', 'minimum', 'intentional_skip')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, habit_id, logged_on),
  unique (account_id, id),
  foreign key (account_id, habit_id) references public.habits(account_id, id) on delete cascade
);

create table public.study_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  area_id uuid,
  title text not null,
  item_type text not null default 'assignment' check (item_type in ('assignment', 'exam', 'deadline', 'session')),
  course text,
  due_at timestamptz,
  status text not null default 'open' check (status in ('open', 'in_progress', 'completed', 'cancelled')),
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  foreign key (account_id, area_id) references public.areas(account_id, id) on delete set null (area_id)
);

create table public.learning_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  title text not null,
  item_type text not null check (item_type in ('book', 'course', 'podcast', 'article', 'video', 'other')),
  creator text,
  url text,
  status text not null default 'saved' check (status in ('saved', 'active', 'completed', 'paused', 'released')),
  progress_value numeric(8,2),
  progress_total numeric(8,2),
  started_on date,
  completed_on date,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  check (progress_value is null or progress_value >= 0),
  check (progress_total is null or progress_total > 0)
);

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  area_id uuid,
  project_id uuid,
  learning_item_id uuid,
  title text not null,
  body text not null default '',
  pinned boolean not null default false,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  foreign key (account_id, area_id) references public.areas(account_id, id) on delete set null (area_id),
  foreign key (account_id, project_id) references public.projects(account_id, id) on delete set null (project_id),
  foreign key (account_id, learning_item_id) references public.learning_items(account_id, id) on delete set null (learning_item_id)
);

create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  entry_date date not null default current_date,
  body text not null default '',
  mood_rating smallint check (mood_rating between 1 and 5),
  energy_rating smallint check (energy_rating between 1 and 5),
  win text,
  challenge text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, entry_date),
  unique (account_id, id)
);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null,
  category text not null,
  period_start date not null,
  period_end date not null,
  amount numeric(14,2) not null check (amount >= 0),
  currency text not null default 'USD' check (char_length(currency) = 3),
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  check (period_end >= period_start)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  budget_id uuid,
  occurred_on date not null default current_date,
  direction text not null check (direction in ('income', 'expense')),
  amount numeric(14,2) not null check (amount >= 0),
  currency text not null default 'USD' check (char_length(currency) = 3),
  category text,
  merchant text,
  note text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  foreign key (account_id, budget_id) references public.budgets(account_id, id) on delete set null (budget_id)
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null,
  amount numeric(14,2) not null check (amount >= 0),
  currency text not null default 'USD' check (char_length(currency) = 3),
  cadence text not null check (cadence in ('weekly', 'monthly', 'quarterly', 'yearly', 'custom')),
  next_renewal_on date,
  active boolean not null default true,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id)
);

create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  performed_at timestamptz not null default now(),
  activity text not null,
  duration_minutes integer check (duration_minutes between 1 and 1440),
  effort smallint check (effort between 1 and 10),
  note text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id)
);

create table public.health_metrics (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null,
  unit text,
  value_type text not null default 'number' check (value_type in ('number', 'text', 'boolean')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, name),
  unique (account_id, id)
);

create table public.health_metric_entries (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  metric_id uuid not null,
  measured_at timestamptz not null default now(),
  numeric_value numeric(14,4),
  text_value text,
  boolean_value boolean,
  note text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  foreign key (account_id, metric_id) references public.health_metrics(account_id, id) on delete cascade,
  check (num_nonnulls(numeric_value, text_value, boolean_value) = 1)
);

create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null,
  quantity text,
  category text,
  purchased boolean not null default false,
  purchased_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id)
);

create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  title text not null,
  ingredients jsonb not null default '[]'::jsonb,
  method text,
  source_url text,
  favorite boolean not null default false,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id)
);

create table public.watch_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  title text not null,
  media_type text not null check (media_type in ('film', 'series', 'documentary', 'video', 'other')),
  status text not null default 'saved' check (status in ('saved', 'watching', 'completed', 'released')),
  progress_note text,
  completed_on date,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id)
);

create table public.weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  week_start date not null,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed', 'abandoned')),
  current_step smallint not null default 1 check (current_step between 1 and 6),
  weekly_intention text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, week_start),
  unique (account_id, id)
);

create table public.review_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  review_id uuid not null,
  step_number smallint not null check (step_number between 1 and 6),
  completed boolean not null default false,
  response text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, review_id, step_number),
  unique (account_id, id),
  foreign key (account_id, review_id) references public.weekly_reviews(account_id, id) on delete cascade
);

create table public.notification_rules (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  channel text not null check (channel in ('email', 'web_push', 'in_app')),
  event_type text not null,
  enabled boolean not null default false,
  schedule jsonb not null default '{}'::jsonb,
  consented_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, channel, event_type),
  unique (account_id, id),
  check (enabled = false or consented_at is not null)
);

create table public.notification_queue (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  rule_id uuid not null,
  deduplication_key text not null,
  eligible_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'suppressed', 'failed')),
  safe_payload jsonb not null default '{}'::jsonb,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, deduplication_key),
  unique (account_id, id),
  foreign key (account_id, rule_id) references public.notification_rules(account_id, id) on delete cascade
);

create table public.delivery_attempts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  queue_id uuid not null,
  attempted_at timestamptz not null default now(),
  outcome text not null check (outcome in ('sent', 'retry', 'failed', 'suppressed')),
  provider_message_id text,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  foreign key (account_id, queue_id) references public.notification_queue(account_id, id) on delete cascade
);

create table public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  source_type text not null check (source_type in ('google_sheets', 'excel', 'csv_archive')),
  source_fingerprint text not null,
  status text not null default 'uploaded' check (status in ('uploaded', 'previewed', 'importing', 'completed', 'completed_with_errors', 'failed')),
  summary jsonb not null default '{}'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, source_fingerprint),
  unique (account_id, id)
);

create table public.import_row_results (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  import_job_id uuid not null,
  source_sheet text not null,
  source_row integer not null check (source_row > 0),
  source_key text,
  status text not null check (status in ('ready', 'imported', 'skipped', 'error')),
  destination_type text,
  destination_id uuid,
  error_code text,
  error_detail text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, import_job_id, source_sheet, source_row),
  unique (account_id, id),
  foreign key (account_id, import_job_id) references public.import_jobs(account_id, id) on delete cascade
);

-- Query-path indexes. Primary and unique constraints already cover record identity.
create index idx_tasks_today on public.tasks (account_id, scheduled_for, status) where deleted_at is null;
create index idx_tasks_due on public.tasks (account_id, due_at) where status in ('open', 'in_progress') and deleted_at is null;
create index idx_inbox_unprocessed on public.inbox_items (account_id, created_at) where processed_at is null and deleted_at is null;
create index idx_events_range on public.calendar_events (account_id, starts_at, ends_at) where deleted_at is null;
create index idx_projects_active on public.projects (account_id, status, updated_at desc) where deleted_at is null;
create index idx_goals_active on public.goals (account_id, status, target_date) where deleted_at is null;
create index idx_habit_logs_recent on public.habit_logs (account_id, habit_id, logged_on desc);
create index idx_study_due on public.study_items (account_id, due_at) where status in ('open', 'in_progress') and deleted_at is null;
create index idx_learning_active on public.learning_items (account_id, status, updated_at desc) where deleted_at is null;
create index idx_notes_recent on public.notes (account_id, updated_at desc) where deleted_at is null;
create index idx_journal_recent on public.journal_entries (account_id, entry_date desc) where deleted_at is null;
create index idx_transactions_period on public.transactions (account_id, occurred_on desc) where deleted_at is null;
create index idx_subscriptions_renewal on public.subscriptions (account_id, next_renewal_on) where active and deleted_at is null;
create index idx_workouts_recent on public.workouts (account_id, performed_at desc) where deleted_at is null;
create index idx_metric_entries_recent on public.health_metric_entries (account_id, metric_id, measured_at desc) where deleted_at is null;
create index idx_shopping_open on public.shopping_items (account_id, category, created_at) where not purchased and deleted_at is null;
create index idx_watch_active on public.watch_items (account_id, status, updated_at desc) where deleted_at is null;
create index idx_notifications_ready on public.notification_queue (status, eligible_at) where status in ('pending', 'failed');
create index idx_import_rows_status on public.import_row_results (account_id, import_job_id, status);

-- Optimistic concurrency and updated timestamps for every mutable record.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'accounts', 'profiles', 'preferences', 'enabled_hubs', 'areas', 'inbox_items',
    'projects', 'goals', 'tasks', 'task_occurrences', 'calendar_events',
    'project_milestones', 'goal_measurements', 'habits', 'habit_logs', 'study_items',
    'learning_items', 'notes', 'journal_entries', 'budgets', 'transactions',
    'subscriptions', 'workouts', 'health_metrics', 'health_metric_entries',
    'shopping_items', 'recipes', 'watch_items', 'weekly_reviews', 'review_items',
    'notification_rules', 'notification_queue', 'delivery_attempts', 'import_jobs',
    'import_row_results'
  ]
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.touch_record()',
      'trg_' || table_name || '_touch',
      table_name
    );
  end loop;
end;
$$;
