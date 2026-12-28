-- Master Planner: transactional onboarding and inbox-to-task workflows.

create or replace function public.complete_onboarding(
  p_display_name text,
  p_timezone text,
  p_daily_capacity_minutes integer,
  p_week_starts_on smallint,
  p_guided_mode boolean,
  p_reduced_motion boolean
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_account_id uuid;
begin
  if char_length(trim(p_display_name)) not between 1 and 80 then
    raise exception 'Display name must be between 1 and 80 characters';
  end if;

  if char_length(trim(p_timezone)) not between 1 and 80 then
    raise exception 'Timezone is required';
  end if;

  if p_daily_capacity_minutes not between 30 and 1440 then
    raise exception 'Daily capacity must be between 30 and 1440 minutes';
  end if;

  if p_week_starts_on not between 0 and 6 then
    raise exception 'Week start must be between 0 and 6';
  end if;

  select profile.account_id
  into target_account_id
  from public.profiles profile
  where profile.user_id = (select auth.uid());

  if target_account_id is null then
    raise exception 'Planner profile not found';
  end if;

  update public.profiles
  set display_name = trim(p_display_name),
      timezone = p_timezone,
      onboarding_completed_at = now()
  where user_id = (select auth.uid());

  update public.preferences
  set daily_capacity_minutes = p_daily_capacity_minutes,
      week_starts_on = p_week_starts_on,
      guided_mode = p_guided_mode,
      reduced_motion = p_reduced_motion
  where account_id = target_account_id;
end;
$$;

create or replace function public.process_inbox_to_task(
  p_inbox_id uuid,
  p_title text,
  p_next_action text,
  p_estimate_minutes integer,
  p_energy_level text,
  p_scheduled_for date,
  p_priority_rank smallint
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_account_id uuid;
  new_task_id uuid;
begin
  if char_length(trim(p_title)) not between 1 and 180 then
    raise exception 'Task title must be between 1 and 180 characters';
  end if;

  if p_estimate_minutes is not null and p_estimate_minutes not between 1 and 1440 then
    raise exception 'Estimate must be between 1 and 1440 minutes';
  end if;

  if p_energy_level is not null and p_energy_level not in ('low', 'medium', 'high') then
    raise exception 'Energy level is invalid';
  end if;

  if p_priority_rank is not null and p_priority_rank not between 1 and 3 then
    raise exception 'Priority rank must be between 1 and 3';
  end if;

  select item.account_id
  into target_account_id
  from public.inbox_items item
  where item.id = p_inbox_id
    and item.processed_at is null
    and item.deleted_at is null;

  if target_account_id is null then
    raise exception 'Inbox item not found';
  end if;

  insert into public.tasks (
    account_id, title, next_action, estimate_minutes, energy_level,
    scheduled_for, priority_rank, status
  )
  values (
    target_account_id, trim(p_title), nullif(trim(p_next_action), ''),
    p_estimate_minutes, p_energy_level, p_scheduled_for, p_priority_rank, 'open'
  )
  returning id into new_task_id;

  update public.inbox_items
  set processed_at = now(),
      resolution = 'task',
      resolved_record_id = new_task_id
  where id = p_inbox_id
    and account_id = target_account_id;

  return new_task_id;
end;
$$;

revoke all on function public.complete_onboarding(text, text, integer, smallint, boolean, boolean) from public, anon;
grant execute on function public.complete_onboarding(text, text, integer, smallint, boolean, boolean) to authenticated;

revoke all on function public.process_inbox_to_task(uuid, text, text, integer, text, date, smallint) from public, anon;
grant execute on function public.process_inbox_to_task(uuid, text, text, integer, text, date, smallint) to authenticated;
