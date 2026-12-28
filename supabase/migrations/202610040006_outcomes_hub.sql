-- Master Planner: atomic Outcomes creation and milestone progress.

alter table public.projects
  add column if not exists goal_id uuid;

alter table public.projects
  drop constraint if exists projects_account_id_goal_id_fkey;

alter table public.projects
  add constraint projects_account_id_goal_id_fkey
  foreign key (account_id, goal_id)
  references public.goals(account_id, id)
  on delete set null (goal_id);

create or replace function public.create_outcome(
  p_goal_title text,
  p_target_value numeric,
  p_unit text,
  p_target_date date,
  p_project_title text,
  p_desired_outcome text,
  p_milestone_title text,
  p_milestone_date date
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_account_id uuid;
  target_goal_id uuid;
  target_project_id uuid;
  target_milestone_id uuid;
begin
  select profile.account_id
  into target_account_id
  from public.profiles profile
  where profile.user_id = (select auth.uid());

  if target_account_id is null then
    raise exception 'Planner profile not found';
  end if;

  if char_length(trim(p_goal_title)) not between 1 and 180 then
    raise exception 'Goal title must be between 1 and 180 characters';
  end if;

  if p_target_value is not null and p_target_value <= 0 then
    raise exception 'Target value must be positive';
  end if;

  if char_length(trim(coalesce(p_unit, ''))) > 40
    or char_length(trim(coalesce(p_project_title, ''))) > 180
    or char_length(trim(coalesce(p_desired_outcome, ''))) > 500
    or char_length(trim(coalesce(p_milestone_title, ''))) > 180 then
    raise exception 'Outcome detail is too long';
  end if;

  if nullif(trim(coalesce(p_milestone_title, '')), '') is not null
    and nullif(trim(coalesce(p_project_title, '')), '') is null then
    raise exception 'A milestone requires a project';
  end if;

  insert into public.goals (
    account_id, title, current_value, target_value, unit, target_date, status
  ) values (
    target_account_id,
    trim(p_goal_title),
    case when p_target_value is null then null else 0 end,
    p_target_value,
    nullif(trim(coalesce(p_unit, '')), ''),
    p_target_date,
    'active'
  )
  returning id into target_goal_id;

  if nullif(trim(coalesce(p_project_title, '')), '') is not null then
    insert into public.projects (
      account_id, goal_id, title, desired_outcome, status, target_date
    ) values (
      target_account_id,
      target_goal_id,
      trim(p_project_title),
      nullif(trim(coalesce(p_desired_outcome, '')), ''),
      'active',
      p_target_date
    )
    returning id into target_project_id;

    if nullif(trim(coalesce(p_milestone_title, '')), '') is not null then
      insert into public.project_milestones (
        account_id, project_id, title, target_date
      ) values (
        target_account_id,
        target_project_id,
        trim(p_milestone_title),
        p_milestone_date
      )
      returning id into target_milestone_id;
    end if;
  end if;

  return pg_catalog.jsonb_build_object(
    'goalId', target_goal_id,
    'projectId', target_project_id,
    'milestoneId', target_milestone_id
  );
end;
$$;

create or replace function public.set_milestone_completion(
  p_milestone_id uuid,
  p_completed boolean
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_account_id uuid;
begin
  select profile.account_id
  into target_account_id
  from public.profiles profile
  where profile.user_id = (select auth.uid());

  update public.project_milestones
  set completed_at = case when p_completed then now() else null end
  where id = p_milestone_id
    and account_id = target_account_id;

  if not found then
    raise exception 'Milestone not found';
  end if;
end;
$$;

revoke all on function public.create_outcome(text, numeric, text, date, text, text, text, date) from public, anon;
grant execute on function public.create_outcome(text, numeric, text, date, text, text, text, date) to authenticated;

revoke all on function public.set_milestone_completion(uuid, boolean) from public, anon;
grant execute on function public.set_milestone_completion(uuid, boolean) to authenticated;
