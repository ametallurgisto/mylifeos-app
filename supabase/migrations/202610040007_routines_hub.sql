-- Master Planner: flexible routines without punitive streaks.

create or replace function public.create_routine(
  p_title text,
  p_minimum_version text,
  p_cadence_type text,
  p_target_per_week integer
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_account_id uuid;
  target_habit_id uuid;
  target_cadence jsonb;
begin
  select profile.account_id
  into target_account_id
  from public.profiles profile
  where profile.user_id = (select auth.uid());

  if target_account_id is null then
    raise exception 'Planner profile not found';
  end if;

  if char_length(trim(p_title)) not between 1 and 180 then
    raise exception 'Routine title must be between 1 and 180 characters';
  end if;

  if char_length(trim(coalesce(p_minimum_version, ''))) > 300 then
    raise exception 'Minimum version is too long';
  end if;

  if p_cadence_type not in ('daily', 'weekdays', 'flexible', 'weekly') then
    raise exception 'Unsupported cadence';
  end if;

  if p_target_per_week not between 1 and 7 then
    raise exception 'Weekly target must be between one and seven';
  end if;

  target_cadence := pg_catalog.jsonb_build_object(
    'type', p_cadence_type,
    'targetPerWeek', p_target_per_week
  );

  insert into public.habits (
    account_id, title, minimum_version, cadence, active
  ) values (
    target_account_id,
    trim(p_title),
    nullif(trim(coalesce(p_minimum_version, '')), ''),
    target_cadence,
    true
  )
  returning id into target_habit_id;

  return target_habit_id;
end;
$$;

create or replace function public.log_routine(
  p_habit_id uuid,
  p_logged_on date,
  p_outcome text,
  p_note text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_account_id uuid;
  target_log_id uuid;
begin
  select profile.account_id
  into target_account_id
  from public.profiles profile
  where profile.user_id = (select auth.uid());

  if target_account_id is null then
    raise exception 'Planner profile not found';
  end if;

  if p_logged_on is null or p_logged_on > current_date + 1 then
    raise exception 'Routine date is invalid';
  end if;

  if p_outcome not in ('complete', 'minimum', 'intentional_skip') then
    raise exception 'Routine outcome is invalid';
  end if;

  if char_length(trim(coalesce(p_note, ''))) > 500 then
    raise exception 'Routine note is too long';
  end if;

  if not exists (
    select 1
    from public.habits habit
    where habit.id = p_habit_id
      and habit.account_id = target_account_id
      and habit.active
      and habit.deleted_at is null
  ) then
    raise exception 'Routine not found';
  end if;

  insert into public.habit_logs (
    account_id, habit_id, logged_on, outcome, note
  ) values (
    target_account_id,
    p_habit_id,
    p_logged_on,
    p_outcome,
    nullif(trim(coalesce(p_note, '')), '')
  )
  on conflict (account_id, habit_id, logged_on) do update
  set outcome = excluded.outcome,
      note = excluded.note
  returning id into target_log_id;

  return target_log_id;
end;
$$;

revoke all on function public.create_routine(text, text, text, integer) from public, anon;
grant execute on function public.create_routine(text, text, text, integer) to authenticated;

revoke all on function public.log_routine(uuid, date, text, text) from public, anon;
grant execute on function public.log_routine(uuid, date, text, text) to authenticated;
