-- LIFE OS GTD workflow: clarify captured thoughts into connected planner records.
-- Forward-only migration. Existing tasks become clarified next actions.

alter table public.tasks add column gtd_list text not null default 'next_action'
  check (gtd_list in ('next_action','waiting_for','someday'));
alter table public.tasks add column context text
  check (context in ('office','home','computer','phone','errands','meetings','anywhere'));
alter table public.tasks add column delegated_to text check (delegated_to is null or char_length(delegated_to)<=180);
alter table public.tasks add column waiting_since date;
alter table public.tasks add column follow_up_on date;
alter table public.tasks add column review_on date;
alter table public.tasks add column clarified_at timestamptz;
alter table public.tasks add constraint tasks_gtd_waiting_metadata check (
  (gtd_list = 'waiting_for' and nullif(btrim(delegated_to),'') is not null and waiting_since is not null)
  or (gtd_list <> 'waiting_for' and delegated_to is null and waiting_since is null and follow_up_on is null)
);
alter table public.tasks add constraint tasks_gtd_someday_review check (gtd_list = 'someday' or review_on is null);
alter table public.tasks add constraint tasks_gtd_actionable_planning check (gtd_list='next_action' or (scheduled_for is null and priority_rank is null));
update public.tasks set clarified_at = created_at where clarified_at is null;

alter table public.notes add column note_kind text not null default 'general'
  check (note_kind in ('general','reference'));

alter table public.inbox_items add column processing_started_at timestamptz;
alter table public.inbox_items add column processing_user_id uuid references auth.users(id) on delete set null;
alter table public.inbox_items drop constraint if exists inbox_items_resolution_check;
alter table public.inbox_items add constraint inbox_items_resolution_check check (
  resolution in ('task','event','note','project','reference','two_minute','next_action','waiting_for','someday','released','deleted')
);

create index idx_tasks_gtd_lists on public.tasks(account_id,gtd_list,follow_up_on,review_on)
  where deleted_at is null and status in ('open','in_progress');
create index idx_notes_reference on public.notes(account_id,updated_at desc)
  where note_kind='reference' and deleted_at is null;

-- Captures are insert-only from browsers. Resolution must pass the atomic workflow.
-- Active account membership is enforced by private.is_account_member through every table's RLS policy.
revoke insert, update, delete on table public.inbox_items from authenticated;
grant select on table public.inbox_items to authenticated;
revoke insert, update, delete on table public.tasks from authenticated;
grant select on table public.tasks to authenticated;

create or replace function private.gtd_account_id()
returns uuid language plpgsql stable security definer set search_path='' as $$
declare result uuid;
begin
  if auth.uid() is null or not private.has_active_access(auth.uid()) then raise exception 'Active authentication is required'; end if;
  select profile.account_id into result from public.profiles profile where profile.user_id=auth.uid();
  if result is null then raise exception 'Planner account not found'; end if;
  return result;
end; $$;
revoke all on function private.gtd_account_id() from public,anon,authenticated;

create or replace function public.reschedule_task(p_task_id uuid,p_scheduled_for date)
returns void language plpgsql security definer set search_path='' as $$
declare target_account_id uuid; next_rank smallint; item public.tasks%rowtype;
begin
  target_account_id:=private.gtd_account_id();
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_account_id::text,19019));
  select * into item from public.tasks where account_id=target_account_id and id=p_task_id and deleted_at is null for update;
  if not found then raise exception 'Task not found'; end if;
  if item.gtd_list<>'next_action' or item.status not in ('open','in_progress') then raise exception 'Only open Next Actions can be scheduled'; end if;
  if p_scheduled_for is null then next_rank:=null;
  else
    select case when count(*)<3 then (count(*)+1)::smallint else null end into next_rank from public.tasks task
      where task.account_id=target_account_id and task.scheduled_for=p_scheduled_for and task.id<>p_task_id and task.deleted_at is null
        and task.status in ('open','in_progress','completed') and task.gtd_list='next_action';
  end if;
  update public.tasks set scheduled_for=p_scheduled_for,priority_rank=next_rank where id=item.id;
end; $$;

create or replace function private.enforce_gtd_actionable_task()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if (new.gtd_list<>'next_action' or new.status not in ('open','in_progress') or new.deleted_at is not null) and (
    exists(select 1 from public.calendar_events event where event.account_id=new.account_id and event.task_id=new.id and event.source='time_block' and event.deleted_at is null and event.block_status in ('planned','moved'))
    or exists(select 1 from public.focus_sessions session where session.account_id=new.account_id and session.task_id=new.id and session.status in ('running','paused'))
  ) then raise exception 'Move or finish the active block before changing this GTD list'; end if;
  return new;
end; $$;
create trigger trg_tasks_gtd_actionable before update of gtd_list,status,deleted_at on public.tasks for each row execute function private.enforce_gtd_actionable_task();

create or replace function private.enforce_gtd_link_target()
returns trigger language plpgsql security definer set search_path='' as $$
declare target_list text; target_status text; target_deleted_at timestamptz;
begin
  if new.task_id is not null then
    select task.gtd_list,task.status,task.deleted_at into target_list,target_status,target_deleted_at
    from public.tasks task where task.account_id=new.account_id and task.id=new.task_id for update;
    if not found or target_list<>'next_action' or target_status not in ('open','in_progress') or target_deleted_at is not null then
      raise exception 'Only open Next Actions can be scheduled or focused';
    end if;
  end if;
  return new;
end; $$;
create trigger trg_calendar_events_gtd_link before insert or update of task_id on public.calendar_events for each row execute function private.enforce_gtd_link_target();
create trigger trg_focus_sessions_gtd_link before insert or update of task_id on public.focus_sessions for each row execute function private.enforce_gtd_link_target();

create or replace function public.capture_inbox_item(p_body text)
returns public.inbox_items language plpgsql security definer set search_path='' as $$
declare target_account_id uuid; item public.inbox_items%rowtype;
begin
  target_account_id:=private.gtd_account_id();
  if nullif(btrim(p_body),'') is null or char_length(btrim(p_body))>10000 then raise exception 'Capture must be between 1 and 10000 characters'; end if;
  insert into public.inbox_items(account_id,body,kind,source)
    values(target_account_id,btrim(p_body),'capture','web') returning * into item;
  return item;
end; $$;

create or replace function public.create_today_task(
  p_title text,p_next_action text,p_estimate_minutes integer,p_energy_level text,p_project_id uuid default null,p_goal_id uuid default null
)
returns public.tasks language plpgsql security definer set search_path='' as $$
declare target_account_id uuid; today_date date; next_rank smallint; item public.tasks%rowtype;
begin
  target_account_id:=private.gtd_account_id();
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_account_id::text,19019));
  select (clock_timestamp() at time zone coalesce(profile.timezone,'UTC'))::date into today_date
    from public.profiles profile where profile.user_id=auth.uid();
  if nullif(btrim(p_title),'') is null or char_length(btrim(p_title))>180 then raise exception 'Title must be between 1 and 180 characters'; end if;
  if nullif(btrim(p_next_action),'') is null or char_length(btrim(p_next_action))>500 then raise exception 'Name the smallest visible next action'; end if;
  if p_estimate_minutes is null or p_estimate_minutes not between 1 and 1440 then raise exception 'Estimate must be between 1 and 1440 minutes'; end if;
  if p_energy_level is null or p_energy_level not in ('low','medium','high') then raise exception 'Energy level is invalid'; end if;
  if p_project_id is not null and not exists(select 1 from public.projects where account_id=target_account_id and id=p_project_id and deleted_at is null) then raise exception 'Project is not available'; end if;
  if p_goal_id is not null and not exists(select 1 from public.goals where account_id=target_account_id and id=p_goal_id and deleted_at is null) then raise exception 'Goal is not available'; end if;
  select case when count(*)<3 then count(*)+1 else null end::smallint into next_rank from public.tasks
    where account_id=target_account_id and scheduled_for=today_date and deleted_at is null and status in ('open','in_progress','completed');
  insert into public.tasks(account_id,project_id,goal_id,title,next_action,estimate_minutes,energy_level,scheduled_for,priority_rank,status,gtd_list,clarified_at)
    values(target_account_id,p_project_id,p_goal_id,btrim(p_title),nullif(btrim(p_next_action),''),p_estimate_minutes,p_energy_level,today_date,next_rank,'open','next_action',now()) returning * into item;
  return item;
end; $$;

create or replace function public.set_task_completion(p_task_id uuid,p_completed boolean)
returns public.tasks language plpgsql security definer set search_path='' as $$
declare target_account_id uuid; item public.tasks%rowtype;
begin
  target_account_id:=private.gtd_account_id();
  if p_task_id is null or p_completed is null then raise exception 'Task and completion state are required'; end if;
  select * into item from public.tasks where account_id=target_account_id and id=p_task_id and deleted_at is null for update;
  if not found then raise exception 'Task not found'; end if;
  update public.tasks set status=case when p_completed then 'completed' else 'open' end,completed_at=case when p_completed then now() else null end
    where id=item.id returning * into item;
  return item;
end; $$;

create or replace function public.process_inbox_gtd(
  p_inbox_id uuid,
  p_expected_version bigint,
  p_destination text,
  p_title text default '',
  p_next_action text default '',
  p_context text default null,
  p_estimate_minutes integer default null,
  p_energy_level text default null,
  p_project_id uuid default null,
  p_project_title text default '',
  p_desired_outcome text default '',
  p_delegated_to text default '',
  p_follow_up_on date default null,
  p_review_on date default null,
  p_reference_body text default ''
)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  target_account_id uuid;
  item public.inbox_items%rowtype;
  destination_list text;
  resolved_id uuid;
  target_project_id uuid := p_project_id;
  normalized_title text := nullif(btrim(p_title),'');
begin
  if p_expected_version is null then raise exception 'Expected version is required'; end if;
  if p_destination is null or p_destination not in ('two_minute','next_action','project','waiting_for','someday','reference','release') then raise exception 'Choose a valid GTD destination'; end if;
  if p_context is not null and p_context not in ('office','home','computer','phone','errands','meetings','anywhere') then raise exception 'Choose a valid context'; end if;
  if p_estimate_minutes is not null and p_estimate_minutes not between 1 and 1440 then raise exception 'Estimate must be between 1 and 1440 minutes'; end if;
  if p_energy_level is not null and p_energy_level not in ('low','medium','high') then raise exception 'Energy level is invalid'; end if;

  target_account_id:=private.gtd_account_id();
  select * into item from public.inbox_items where id=p_inbox_id and account_id=target_account_id for update;
  if not found or item.processed_at is not null or item.deleted_at is not null then raise exception 'Inbox item is no longer available'; end if;
  if item.version<>p_expected_version then raise exception 'Inbox item changed in another tab'; end if;
  update public.inbox_items set processing_started_at=now(),processing_user_id=auth.uid() where id=item.id;

  if p_destination='release' then
    update public.inbox_items set processed_at=now(),resolution='released',deleted_at=now(),processing_started_at=null,processing_user_id=null where id=item.id;
    return item.id;
  end if;

  if normalized_title is null or char_length(normalized_title)>180 then raise exception 'Title must be between 1 and 180 characters'; end if;
  if char_length(coalesce(p_next_action,''))>500 then raise exception 'Next action must be 500 characters or fewer'; end if;
  if p_destination in ('next_action','project') and nullif(btrim(p_next_action),'') is null then raise exception 'Name the smallest visible next action'; end if;
  if char_length(coalesce(p_delegated_to,''))>180 then raise exception 'Waiting For owner must be 180 characters or fewer'; end if;
  if char_length(coalesce(p_reference_body,''))>10000 then raise exception 'Reference note must be 10000 characters or fewer'; end if;

  if p_destination='reference' then
    insert into public.notes(account_id,title,body,note_kind)
      values(target_account_id,normalized_title,coalesce(nullif(btrim(p_reference_body),''),item.body),'reference') returning id into resolved_id;
  else
    if p_destination='project' then
      if target_project_id is null then
        if char_length(btrim(p_project_title)) not between 1 and 180 then raise exception 'Project title must be between 1 and 180 characters'; end if;
        insert into public.projects(account_id,title,desired_outcome,status)
          values(target_account_id,btrim(p_project_title),nullif(btrim(p_desired_outcome),''),'active') returning id into target_project_id;
      elsif not exists(select 1 from public.projects where account_id=target_account_id and id=target_project_id and deleted_at is null and status in ('planned','active')) then
        raise exception 'Project is not available';
      end if;
    elsif target_project_id is not null and not exists(select 1 from public.projects where account_id=target_account_id and id=target_project_id and deleted_at is null) then
      raise exception 'Project is not available';
    end if;
    destination_list := case p_destination when 'waiting_for' then 'waiting_for' when 'someday' then 'someday' else 'next_action' end;
    if destination_list='waiting_for' and nullif(btrim(p_delegated_to),'') is null then raise exception 'Waiting For needs a person or source'; end if;
    insert into public.tasks(account_id,project_id,title,next_action,status,energy_level,estimate_minutes,gtd_list,context,delegated_to,waiting_since,follow_up_on,review_on,clarified_at,completed_at)
    values(target_account_id,target_project_id,normalized_title,nullif(btrim(p_next_action),''),case when p_destination='two_minute' then 'completed' else 'open' end,
      p_energy_level,case when p_destination='two_minute' then least(coalesce(p_estimate_minutes,2),2) else p_estimate_minutes end,destination_list,p_context,
      case when destination_list='waiting_for' then btrim(p_delegated_to) else null end,
      case when destination_list='waiting_for' then current_date else null end,
      case when destination_list='waiting_for' then p_follow_up_on else null end,
      case when destination_list='someday' then p_review_on else null end,
      now(),case when p_destination='two_minute' then now() else null end) returning id into resolved_id;
  end if;

  update public.inbox_items set processed_at=now(),resolution=p_destination,resolved_record_id=resolved_id,
    processing_started_at=null,processing_user_id=null where id=item.id;
  return resolved_id;
end;
$$;

create or replace function public.set_task_gtd_list(
  p_task_id uuid,p_expected_version bigint,p_gtd_list text,p_context text default null,
  p_delegated_to text default '',p_follow_up_on date default null,p_review_on date default null,p_next_action text default ''
)
returns public.tasks
language plpgsql security definer set search_path='' as $$
declare target_account_id uuid; item public.tasks%rowtype;
begin
  if p_expected_version is null then raise exception 'Expected version is required'; end if;
  if p_gtd_list is null or p_gtd_list not in ('next_action','waiting_for','someday') then raise exception 'Choose a valid GTD list'; end if;
  if p_context is not null and p_context not in ('office','home','computer','phone','errands','meetings','anywhere') then raise exception 'Choose a valid context'; end if;
  target_account_id:=private.gtd_account_id();
  select * into item from public.tasks where id=p_task_id and account_id=target_account_id and deleted_at is null for update;
  if not found then raise exception 'Task not found'; end if;
  if item.version<>p_expected_version then raise exception 'Task changed in another tab'; end if;
  if p_gtd_list='waiting_for' and nullif(btrim(p_delegated_to),'') is null then raise exception 'Waiting For needs a person or source'; end if;
  if char_length(coalesce(p_delegated_to,''))>180 then raise exception 'Waiting For owner must be 180 characters or fewer'; end if;
  if char_length(coalesce(p_next_action,''))>500 then raise exception 'Next action must be 500 characters or fewer'; end if;
  if p_gtd_list='next_action' and coalesce(nullif(btrim(p_next_action),''),nullif(btrim(item.next_action),'')) is null then raise exception 'Name the smallest visible next action'; end if;
  update public.tasks set gtd_list=p_gtd_list,context=p_context,next_action=case when p_gtd_list='next_action' then coalesce(nullif(btrim(p_next_action),''),next_action) else next_action end,
    delegated_to=case when p_gtd_list='waiting_for' then btrim(p_delegated_to) else null end,
    waiting_since=case when p_gtd_list='waiting_for' then coalesce(waiting_since,current_date) else null end,
    follow_up_on=case when p_gtd_list='waiting_for' then p_follow_up_on else null end,
    review_on=case when p_gtd_list='someday' then p_review_on else null end,
    scheduled_for=case when p_gtd_list='next_action' then scheduled_for else null end,priority_rank=case when p_gtd_list='next_action' then priority_rank else null end,
    clarified_at=coalesce(clarified_at,now()) where id=item.id returning * into item;
  return item;
end;
$$;

create or replace function public.get_gtd_project_health()
returns table(project_id uuid,open_next_actions bigint)
language sql stable security definer set search_path='' as $$
  select project.id,count(task.id)
  from public.projects project
  left join public.tasks task on task.account_id=project.account_id and task.project_id=project.id and task.gtd_list='next_action'
    and task.status in ('open','in_progress') and task.deleted_at is null
  where project.account_id=private.gtd_account_id() and project.status='active' and project.deleted_at is null
  group by project.id
$$;

create or replace function public.create_project_next_action(
  p_project_title text,p_desired_outcome text,p_action_title text,p_next_action text,
  p_context text default null,p_estimate_minutes integer default null,p_energy_level text default null
)
returns uuid
language plpgsql security definer set search_path='' as $$
declare target_account_id uuid; project_id uuid;
begin
  target_account_id:=private.gtd_account_id();
  if nullif(btrim(p_project_title),'') is null or char_length(btrim(p_project_title))>180 or nullif(btrim(p_action_title),'') is null or char_length(btrim(p_action_title))>180 then raise exception 'Project and action titles are required'; end if;
  if nullif(btrim(p_next_action),'') is null or char_length(btrim(p_next_action))>500 then raise exception 'Name a next action of 500 characters or fewer'; end if;
  if char_length(coalesce(p_desired_outcome,''))>500 then raise exception 'Desired outcome must be 500 characters or fewer'; end if;
  if p_context is not null and p_context not in ('office','home','computer','phone','errands','meetings','anywhere') then raise exception 'Choose a valid context'; end if;
  if p_estimate_minutes is not null and p_estimate_minutes not between 1 and 1440 then raise exception 'Estimate must be between 1 and 1440 minutes'; end if;
  if p_energy_level is not null and p_energy_level not in ('low','medium','high') then raise exception 'Energy level is invalid'; end if;
  insert into public.projects(account_id,title,desired_outcome,status) values(target_account_id,btrim(p_project_title),nullif(btrim(p_desired_outcome),''),'active') returning id into project_id;
  insert into public.tasks(account_id,project_id,title,next_action,status,gtd_list,context,estimate_minutes,energy_level,clarified_at)
    values(target_account_id,project_id,btrim(p_action_title),nullif(btrim(p_next_action),''),'open','next_action',p_context,p_estimate_minutes,p_energy_level,now());
  return project_id;
end;
$$;

create or replace function public.complete_weekly_review_v2(
  p_week_start date,p_win text,p_reflection text,p_outcomes text[],p_intention text,p_task_decisions jsonb,p_gtd_checklist jsonb
)
returns uuid language plpgsql security definer set search_path='' as $$
declare target_review_id uuid;
begin
  if p_gtd_checklist is null or jsonb_typeof(p_gtd_checklist)<>'object'
    or (select count(*) from pg_catalog.jsonb_object_keys(p_gtd_checklist))<>5
    or exists(
      select 1 from pg_catalog.jsonb_each(p_gtd_checklist) entry
      where entry.key not in ('inbox_clarified','waiting_followed_up','someday_reviewed','projects_have_actions','calendar_reviewed')
        or pg_catalog.jsonb_typeof(entry.value)<>'boolean'
    ) then
    raise exception 'GTD checklist must contain the five boolean review checks';
  end if;
  target_review_id:=public.complete_weekly_review(p_week_start,p_win,p_reflection,p_outcomes,p_intention,p_task_decisions);
  insert into public.review_items(account_id,review_id,step_number,completed,response,completed_at)
  select profile.account_id,target_review_id,5,true,p_gtd_checklist::text,now()
  from public.profiles profile where profile.user_id=auth.uid()
  on conflict(account_id,review_id,step_number) do update
    set completed=true,response=excluded.response,completed_at=excluded.completed_at;
  return target_review_id;
end;
$$;

revoke all on function public.process_inbox_to_task(uuid,text,text,integer,text,date,smallint) from public,anon,authenticated;
revoke all on function public.capture_inbox_item(text) from public,anon;
revoke all on function public.create_today_task(text,text,integer,text,uuid,uuid) from public,anon;
revoke all on function public.set_task_completion(uuid,boolean) from public,anon;
revoke all on function public.process_inbox_gtd(uuid,bigint,text,text,text,text,integer,text,uuid,text,text,text,date,date,text) from public,anon;
revoke all on function public.set_task_gtd_list(uuid,bigint,text,text,text,date,date,text) from public,anon;
revoke all on function public.get_gtd_project_health() from public,anon;
revoke all on function public.create_project_next_action(text,text,text,text,text,integer,text) from public,anon;
revoke all on function public.complete_weekly_review_v2(date,text,text,text[],text,jsonb,jsonb) from public,anon;
grant execute on function public.process_inbox_gtd(uuid,bigint,text,text,text,text,integer,text,uuid,text,text,text,date,date,text) to authenticated;
grant execute on function public.capture_inbox_item(text) to authenticated;
grant execute on function public.create_today_task(text,text,integer,text,uuid,uuid) to authenticated;
grant execute on function public.set_task_completion(uuid,boolean) to authenticated;
grant execute on function public.set_task_gtd_list(uuid,bigint,text,text,text,date,date,text) to authenticated;
grant execute on function public.get_gtd_project_health() to authenticated;
grant execute on function public.create_project_next_action(text,text,text,text,text,integer,text) to authenticated;
grant execute on function public.complete_weekly_review_v2(date,text,text,text[],text,jsonb,jsonb) to authenticated;
