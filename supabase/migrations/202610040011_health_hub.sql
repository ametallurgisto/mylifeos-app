create or replace function public.create_health_metric(p_name text, p_unit text default '', p_value_type text default 'number')
returns uuid language plpgsql security invoker set search_path = '' as $$
declare target_account_id uuid; metric_id uuid;
begin
  select profiles.account_id into target_account_id from public.profiles where profiles.user_id = auth.uid();
  if target_account_id is null then raise exception 'Planner profile not found'; end if;
  if length(btrim(coalesce(p_name, ''))) not between 1 and 180 or length(coalesce(p_unit, '')) > 40 then raise exception 'Invalid metric details'; end if;
  if p_value_type not in ('number', 'text', 'boolean') then raise exception 'Invalid metric value type'; end if;
  insert into public.health_metrics (account_id, name, unit, value_type)
  values (target_account_id, btrim(p_name), nullif(btrim(coalesce(p_unit, '')), ''), p_value_type)
  on conflict (account_id, name) do update set unit = excluded.unit, value_type = excluded.value_type, active = true, updated_at = timezone('utc'::text, now()), version = public.health_metrics.version + 1
  returning id into metric_id;
  return metric_id;
end; $$;

create or replace function public.log_health_metric(
  p_metric_id uuid, p_measured_at timestamptz, p_numeric_value numeric default null,
  p_text_value text default null, p_boolean_value boolean default null, p_note text default ''
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare target_account_id uuid; expected_type text; entry_id uuid;
begin
  select profiles.account_id into target_account_id from public.profiles where profiles.user_id = auth.uid();
  if target_account_id is null then raise exception 'Planner profile not found'; end if;
  select value_type into expected_type from public.health_metrics where account_id = target_account_id and id = p_metric_id and active;
  if expected_type is null then raise exception 'Health signal not found'; end if;
  if p_measured_at is null or p_measured_at > now() + interval '1 day' or p_measured_at < now() - interval '10 years' then raise exception 'Measurement date is outside the allowed range'; end if;
  if num_nonnulls(p_numeric_value, p_text_value, p_boolean_value) <> 1 then raise exception 'Provide exactly one value'; end if;
  if expected_type = 'number' and p_numeric_value is null or expected_type = 'text' and p_text_value is null or expected_type = 'boolean' and p_boolean_value is null then raise exception 'Value does not match signal type'; end if;
  if length(coalesce(p_text_value, '')) > 500 or length(coalesce(p_note, '')) > 1000 then raise exception 'Health signal text is too long'; end if;
  insert into public.health_metric_entries (account_id, metric_id, measured_at, numeric_value, text_value, boolean_value, note)
  values (target_account_id, p_metric_id, p_measured_at, p_numeric_value, nullif(btrim(coalesce(p_text_value, '')), ''), p_boolean_value, nullif(btrim(coalesce(p_note, '')), '')) returning id into entry_id;
  return entry_id;
end; $$;

create or replace function public.log_workout(
  p_performed_at timestamptz, p_activity text, p_duration_minutes integer default null,
  p_effort integer default null, p_note text default ''
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare target_account_id uuid; workout_id uuid;
begin
  select profiles.account_id into target_account_id from public.profiles where profiles.user_id = auth.uid();
  if target_account_id is null then raise exception 'Planner profile not found'; end if;
  if length(btrim(coalesce(p_activity, ''))) not between 1 and 180 then raise exception 'Activity is required'; end if;
  if p_performed_at is null or p_performed_at > now() + interval '1 day' or p_performed_at < now() - interval '10 years' then raise exception 'Activity date is outside the allowed range'; end if;
  if p_duration_minutes is not null and p_duration_minutes not between 1 and 1440 then raise exception 'Invalid duration'; end if;
  if p_effort is not null and p_effort not between 1 and 10 then raise exception 'Effort must be between 1 and 10'; end if;
  if length(coalesce(p_note, '')) > 1000 then raise exception 'Activity note is too long'; end if;
  insert into public.workouts (account_id, performed_at, activity, duration_minutes, effort, note)
  values (target_account_id, p_performed_at, btrim(p_activity), p_duration_minutes, p_effort, nullif(btrim(coalesce(p_note, '')), '')) returning id into workout_id;
  return workout_id;
end; $$;

revoke all on function public.create_health_metric(text, text, text) from public;
revoke all on function public.log_health_metric(uuid, timestamptz, numeric, text, boolean, text) from public;
revoke all on function public.log_workout(timestamptz, text, integer, integer, text) from public;
grant execute on function public.create_health_metric(text, text, text) to authenticated;
grant execute on function public.log_health_metric(uuid, timestamptz, numeric, text, boolean, text) to authenticated;
grant execute on function public.log_workout(timestamptz, text, integer, integer, text) to authenticated;
