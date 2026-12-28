-- Master Planner: authentication bootstrap and account-scoped authorization.
-- Depends on 202610040001_initial_schema.sql.

create or replace function private.is_account_member(target_account_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.account_members membership
    where membership.account_id = target_account_id
      and membership.user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_account_member(uuid) from public, anon;
grant execute on function private.is_account_member(uuid) to authenticated;

create or replace function private.prevent_account_identity_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id or new.owner_user_id <> old.owner_user_id then
    raise exception 'Account identity fields are immutable';
  end if;
  return new;
end;
$$;

create trigger trg_accounts_identity
before update on public.accounts
for each row execute function private.prevent_account_identity_change();

create or replace function private.prevent_profile_identity_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id <> old.user_id or new.account_id <> old.account_id then
    raise exception 'Profile identity fields are immutable';
  end if;
  return new;
end;
$$;

create trigger trg_profiles_identity
before update on public.profiles
for each row execute function private.prevent_profile_identity_change();

create or replace function private.bootstrap_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_account_id uuid := pg_catalog.gen_random_uuid();
  requested_name text;
  requested_timezone text;
  requested_locale text;
begin
  requested_name := nullif(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '');
  requested_timezone := nullif(trim(coalesce(new.raw_user_meta_data ->> 'timezone', '')), '');
  requested_locale := nullif(trim(coalesce(new.raw_user_meta_data ->> 'locale', '')), '');

  insert into public.accounts (id, owner_user_id, name)
  values (
    new_account_id,
    new.id,
    coalesce(requested_name || '''s planner', 'My planner')
  );

  insert into public.account_members (account_id, user_id, role)
  values (new_account_id, new.id, 'owner');

  insert into public.profiles (user_id, account_id, display_name, timezone, locale)
  values (
    new.id,
    new_account_id,
    requested_name,
    coalesce(requested_timezone, 'UTC'),
    coalesce(requested_locale, 'en')
  );

  insert into public.preferences (account_id)
  values (new_account_id);

  insert into public.enabled_hubs (account_id, hub_key, sort_order)
  values
    (new_account_id, 'plan', 1),
    (new_account_id, 'outcomes', 2),
    (new_account_id, 'routines', 3),
    (new_account_id, 'learning', 4),
    (new_account_id, 'reflection', 5),
    (new_account_id, 'money', 6),
    (new_account_id, 'health', 7),
    (new_account_id, 'lifestyle', 8);

  return new;
end;
$$;

revoke all on function private.bootstrap_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.bootstrap_new_user();

alter table public.accounts enable row level security;
alter table public.account_members enable row level security;

create policy accounts_member_access
on public.accounts
for all
to authenticated
using ((select private.is_account_member(id)))
with check ((select private.is_account_member(id)));

create policy memberships_self_read
on public.account_members
for select
to authenticated
using (user_id = (select auth.uid()));

-- All ordinary user-owned tables use the same account boundary.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'preferences', 'enabled_hubs', 'areas', 'inbox_items', 'projects',
    'goals', 'tasks', 'task_occurrences', 'calendar_events', 'project_milestones',
    'goal_measurements', 'habits', 'habit_logs', 'study_items', 'learning_items',
    'notes', 'journal_entries', 'budgets', 'transactions', 'subscriptions',
    'workouts', 'health_metrics', 'health_metric_entries', 'shopping_items',
    'recipes', 'watch_items', 'weekly_reviews', 'review_items', 'notification_rules'
  ]
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format(
      'create policy %I on public.%I for all to authenticated using ((select private.is_account_member(account_id))) with check ((select private.is_account_member(account_id)))',
      table_name || '_account_access',
      table_name
    );
  end loop;
end;
$$;

-- Operational records are written only by trusted server functions. Users may read their own status.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'notification_queue', 'delivery_attempts', 'import_jobs', 'import_row_results'
  ]
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select private.is_account_member(account_id)))',
      table_name || '_account_read',
      table_name
    );
  end loop;
end;
$$;

revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;

grant select on table
  public.accounts,
  public.profiles,
  public.preferences,
  public.enabled_hubs
to authenticated;

grant update (name) on public.accounts to authenticated;
grant update (display_name, timezone, locale, onboarding_completed_at) on public.profiles to authenticated;
grant update (
  guided_mode,
  reduced_motion,
  daily_capacity_minutes,
  week_starts_on,
  quiet_hours_start,
  quiet_hours_end,
  notification_paused_until
) on public.preferences to authenticated;
grant update (enabled, sort_order) on public.enabled_hubs to authenticated;

grant select, insert, update, delete on table
  public.areas,
  public.inbox_items,
  public.projects,
  public.goals,
  public.tasks,
  public.task_occurrences,
  public.calendar_events,
  public.project_milestones,
  public.goal_measurements,
  public.habits,
  public.habit_logs,
  public.study_items,
  public.learning_items,
  public.notes,
  public.journal_entries,
  public.budgets,
  public.transactions,
  public.subscriptions,
  public.workouts,
  public.health_metrics,
  public.health_metric_entries,
  public.shopping_items,
  public.recipes,
  public.watch_items,
  public.weekly_reviews,
  public.review_items,
  public.notification_rules
to authenticated;

grant select on table
  public.account_members,
  public.notification_queue,
  public.delivery_attempts,
  public.import_jobs,
  public.import_row_results
to authenticated;
