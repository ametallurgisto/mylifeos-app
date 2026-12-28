-- Master Planner: accessible week planning and safe task rescheduling.

create or replace function public.reschedule_task(
  p_task_id uuid,
  p_scheduled_for date
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_account_id uuid;
  next_rank smallint;
begin
  select task.account_id
  into target_account_id
  from public.tasks task
  where task.id = p_task_id
    and task.deleted_at is null
  for update;

  if target_account_id is null then
    raise exception 'Task not found';
  end if;

  if p_scheduled_for is null then
    next_rank := null;
  else
    select case when count(*) < 3 then (count(*) + 1)::smallint else null end
    into next_rank
    from public.tasks task
    where task.account_id = target_account_id
      and task.scheduled_for = p_scheduled_for
      and task.id <> p_task_id
      and task.deleted_at is null
      and task.status in ('open', 'in_progress', 'completed');
  end if;

  update public.tasks
  set scheduled_for = p_scheduled_for,
      priority_rank = next_rank
  where id = p_task_id
    and account_id = target_account_id;
end;
$$;

revoke all on function public.reschedule_task(uuid, date) from public, anon;
grant execute on function public.reschedule_task(uuid, date) to authenticated;
