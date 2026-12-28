-- Master Planner: atomic guided weekly review completion.

create or replace function public.complete_weekly_review(
  p_week_start date,
  p_win text,
  p_reflection text,
  p_outcomes text[],
  p_intention text,
  p_task_decisions jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_account_id uuid;
  target_review_id uuid;
  outcome text;
  decision jsonb;
  decision_task_id uuid;
  decision_date date;
begin
  select profile.account_id
  into target_account_id
  from public.profiles profile
  where profile.user_id = (select auth.uid());

  if target_account_id is null then
    raise exception 'Planner profile not found';
  end if;

  if p_week_start is null then
    raise exception 'Week start is required';
  end if;

  if coalesce(array_length(p_outcomes, 1), 0) not between 1 and 3 then
    raise exception 'Choose between one and three outcomes';
  end if;

  foreach outcome in array p_outcomes loop
    if char_length(trim(outcome)) not between 1 and 180 then
      raise exception 'Each outcome must be between 1 and 180 characters';
    end if;
  end loop;

  if char_length(trim(p_win)) > 1000 or char_length(trim(p_reflection)) > 2000 or char_length(trim(p_intention)) > 500 then
    raise exception 'Review response is too long';
  end if;

  insert into public.weekly_reviews (
    account_id, week_start, status, current_step, weekly_intention, completed_at
  ) values (
    target_account_id, p_week_start, 'completed', 6, nullif(trim(p_intention), ''), now()
  )
  on conflict (account_id, week_start) do update
  set status = 'completed',
      current_step = 6,
      weekly_intention = excluded.weekly_intention,
      completed_at = now()
  returning id into target_review_id;

  insert into public.review_items (account_id, review_id, step_number, completed, response, completed_at)
  values
    (target_account_id, target_review_id, 1, true, nullif(trim(p_win), ''), now()),
    (target_account_id, target_review_id, 2, true, nullif(trim(p_reflection), ''), now()),
    (target_account_id, target_review_id, 3, true, pg_catalog.to_jsonb(p_outcomes)::text, now()),
    (target_account_id, target_review_id, 4, true, nullif(trim(p_intention), ''), now())
  on conflict (account_id, review_id, step_number) do update
  set completed = true,
      response = excluded.response,
      completed_at = now();

  for decision in select value from pg_catalog.jsonb_array_elements(coalesce(p_task_decisions, '[]'::jsonb)) loop
    decision_task_id := (decision ->> 'taskId')::uuid;
    decision_date := nullif(decision ->> 'targetDate', '')::date;

    if decision_date is not null and decision_date not between p_week_start + 7 and p_week_start + 13 then
      raise exception 'Task decision is outside next week';
    end if;

    update public.tasks
    set scheduled_for = decision_date,
        priority_rank = null
    where id = decision_task_id
      and account_id = target_account_id
      and deleted_at is null
      and status in ('open', 'in_progress');

    if not found then
      raise exception 'Review task not found';
    end if;
  end loop;

  return target_review_id;
end;
$$;

revoke all on function public.complete_weekly_review(date, text, text, text[], text, jsonb) from public, anon;
grant execute on function public.complete_weekly_review(date, text, text, text[], text, jsonb) to authenticated;
