-- LIFE OS Focus Sessions. Server timestamps are authoritative; task completion is separate.

create table public.focus_sessions (
  id uuid primary key default gen_random_uuid(), account_id uuid not null references public.accounts(id) on delete cascade,
  task_id uuid, task_title text not null, label text not null check (char_length(label) between 1 and 80),
  planned_seconds integer not null check (planned_seconds between 60 and 10800), remaining_seconds integer not null check (remaining_seconds between 0 and 10800),
  focused_seconds integer not null default 0 check (focused_seconds between 0 and 10800),
  status text not null default 'running' check (status in ('running','paused','completed','interrupted')),
  end_reason text check (end_reason is null or end_reason in ('timer_elapsed','finished_early','interrupted')),
  started_at timestamptz not null default clock_timestamp(), ends_at timestamptz, paused_at timestamptz, last_resumed_at timestamptz, completed_at timestamptz,
  interruption_count integer not null default 0 check (interruption_count >= 0), last_interruption_at timestamptz,
  last_interruption_note text check (last_interruption_note is null or char_length(last_interruption_note) <= 500),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), version bigint not null default 1,
  unique (account_id,id), foreign key (account_id,task_id) references public.tasks(account_id,id) on delete set null (task_id),
  check ((status='running' and ends_at is not null and paused_at is null and last_resumed_at is not null) or status<>'running'),
  check ((status='paused' and paused_at is not null and ends_at is null and last_resumed_at is null) or status<>'paused'),
  check ((status in ('completed','interrupted') and completed_at is not null and end_reason is not null) or status in ('running','paused'))
);
create unique index focus_sessions_one_current_per_account on public.focus_sessions(account_id) where status in ('running','paused');
create trigger trg_focus_sessions_touch before update on public.focus_sessions for each row execute function private.touch_record();
create trigger trg_focus_sessions_active_access before insert or update or delete on public.focus_sessions for each row execute function private.enforce_active_user_write();
alter table public.focus_sessions enable row level security;
create policy focus_sessions_account_read on public.focus_sessions for select to authenticated using ((select private.is_account_member(account_id)));
revoke all on table public.focus_sessions from public,anon,authenticated;
grant select on table public.focus_sessions to authenticated;

create or replace function private.focus_account_id() returns uuid language plpgsql stable security definer set search_path='' as $$
declare result uuid;
begin
  if auth.uid() is null or not private.has_active_access(auth.uid()) then raise exception 'Active authentication is required'; end if;
  select profile.account_id into result from public.profiles profile where profile.user_id=auth.uid();
  if result is null then raise exception 'Planner account not found'; end if;
  return result;
end; $$;

create or replace function public.reconcile_focus_session(p_session_id uuid default null,p_expected_version bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target_account uuid:=private.focus_account_id(); session_record public.focus_sessions%rowtype;
begin
  select * into session_record from public.focus_sessions where account_id=target_account
    and ((p_session_id is not null and id=p_session_id) or (p_session_id is null and status in ('running','paused')))
    order by started_at desc limit 1 for update;
  if session_record.id is null then return null; end if;
  if p_expected_version is not null and session_record.version<>p_expected_version then raise exception 'Focus session changed in another tab'; end if;
  if session_record.status='running' and session_record.ends_at<=clock_timestamp() then
    update public.focus_sessions set status='completed',end_reason='timer_elapsed',focused_seconds=planned_seconds,remaining_seconds=0,
      ends_at=null,paused_at=null,last_resumed_at=null,completed_at=clock_timestamp() where id=session_record.id returning * into session_record;
  end if;
  return to_jsonb(session_record);
end; $$;

create or replace function public.start_focus_session(p_task_id uuid,p_duration_seconds integer,p_label text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target_account uuid:=private.focus_account_id(); task_name text; session_record public.focus_sessions%rowtype; started timestamptz:=clock_timestamp();
begin
  perform public.reconcile_focus_session();
  if p_task_id is null then raise exception 'A focus session requires a task'; end if;
  if p_duration_seconds not between 60 and 10800 then raise exception 'Focus duration must be between 1 and 180 minutes'; end if;
  if char_length(btrim(coalesce(p_label,''))) not between 1 and 80 then raise exception 'Focus label is required'; end if;
  select task.title into task_name from public.tasks task where task.account_id=target_account and task.id=p_task_id and task.deleted_at is null and task.status in ('open','in_progress');
  if task_name is null then raise exception 'Open task not found'; end if;
  insert into public.focus_sessions(account_id,task_id,task_title,label,planned_seconds,remaining_seconds,focused_seconds,status,started_at,ends_at,last_resumed_at)
  values(target_account,p_task_id,task_name,btrim(p_label),p_duration_seconds,p_duration_seconds,0,'running',started,started+make_interval(secs=>p_duration_seconds),started)
  returning * into session_record;
  return to_jsonb(session_record);
end; $$;

create or replace function public.pause_focus_session(p_session_id uuid,p_expected_version bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target_account uuid:=private.focus_account_id(); session_record public.focus_sessions%rowtype; elapsed integer; actual integer; seconds_left integer;
begin
  select * into session_record from public.focus_sessions where account_id=target_account and id=p_session_id for update;
  if session_record.id is null then raise exception 'Focus session not found'; end if;
  if session_record.version<>p_expected_version then raise exception 'Focus session changed in another tab'; end if;
  if session_record.status<>'running' then raise exception 'Focus session is not running'; end if;
  elapsed:=greatest(0,least(session_record.remaining_seconds,floor(extract(epoch from (clock_timestamp()-session_record.last_resumed_at)))::integer));
  actual:=least(session_record.planned_seconds,session_record.focused_seconds+elapsed); seconds_left:=greatest(0,session_record.planned_seconds-actual);
  update public.focus_sessions set status=case when seconds_left=0 then 'completed' else 'paused' end,
    end_reason=case when seconds_left=0 then 'timer_elapsed' else null end,focused_seconds=actual,remaining_seconds=seconds_left,
    ends_at=null,last_resumed_at=null,paused_at=case when seconds_left=0 then null else clock_timestamp() end,
    completed_at=case when seconds_left=0 then clock_timestamp() else null end where id=session_record.id returning * into session_record;
  return to_jsonb(session_record);
end; $$;

create or replace function public.resume_focus_session(p_session_id uuid,p_expected_version bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target_account uuid:=private.focus_account_id(); session_record public.focus_sessions%rowtype; resumed timestamptz:=clock_timestamp();
begin
  select * into session_record from public.focus_sessions where account_id=target_account and id=p_session_id for update;
  if session_record.id is null then raise exception 'Focus session not found'; end if;
  if session_record.version<>p_expected_version then raise exception 'Focus session changed in another tab'; end if;
  if session_record.status<>'paused' then raise exception 'Focus session is not paused'; end if;
  update public.focus_sessions set status='running',ends_at=resumed+make_interval(secs=>session_record.remaining_seconds),paused_at=null,last_resumed_at=resumed
    where id=session_record.id returning * into session_record;
  return to_jsonb(session_record);
end; $$;

create or replace function public.finish_focus_session(p_session_id uuid,p_expected_version bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target_account uuid:=private.focus_account_id(); session_record public.focus_sessions%rowtype; elapsed integer:=0; actual integer;
begin
  select * into session_record from public.focus_sessions where account_id=target_account and id=p_session_id for update;
  if session_record.id is null then raise exception 'Focus session not found'; end if;
  if session_record.status in ('completed','interrupted') then return to_jsonb(session_record); end if;
  if session_record.version<>p_expected_version then raise exception 'Focus session changed in another tab'; end if;
  if session_record.status='running' then elapsed:=greatest(0,least(session_record.remaining_seconds,floor(extract(epoch from (clock_timestamp()-session_record.last_resumed_at)))::integer)); end if;
  actual:=least(session_record.planned_seconds,session_record.focused_seconds+elapsed);
  update public.focus_sessions set status='completed',end_reason=case when actual>=planned_seconds then 'timer_elapsed' else 'finished_early' end,
    focused_seconds=actual,remaining_seconds=greatest(0,planned_seconds-actual),ends_at=null,paused_at=null,last_resumed_at=null,completed_at=clock_timestamp()
    where id=session_record.id returning * into session_record;
  return to_jsonb(session_record);
end; $$;

create or replace function public.interrupt_focus_session(p_session_id uuid,p_expected_version bigint,p_note text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare target_account uuid:=private.focus_account_id(); session_record public.focus_sessions%rowtype; elapsed integer:=0; actual integer;
begin
  if char_length(btrim(coalesce(p_note,'')))>500 then raise exception 'Interruption note is too long'; end if;
  select * into session_record from public.focus_sessions where account_id=target_account and id=p_session_id for update;
  if session_record.id is null then raise exception 'Focus session not found'; end if;
  if session_record.status in ('completed','interrupted') then return to_jsonb(session_record); end if;
  if session_record.version<>p_expected_version then raise exception 'Focus session changed in another tab'; end if;
  if session_record.status='running' then elapsed:=greatest(0,least(session_record.remaining_seconds,floor(extract(epoch from (clock_timestamp()-session_record.last_resumed_at)))::integer)); end if;
  actual:=least(session_record.planned_seconds,session_record.focused_seconds+elapsed);
  update public.focus_sessions set status='interrupted',end_reason='interrupted',focused_seconds=actual,remaining_seconds=greatest(0,planned_seconds-actual),
    ends_at=null,paused_at=null,last_resumed_at=null,completed_at=clock_timestamp(),interruption_count=interruption_count+1,
    last_interruption_at=clock_timestamp(),last_interruption_note=nullif(btrim(coalesce(p_note,'')),'') where id=session_record.id returning * into session_record;
  return to_jsonb(session_record);
end; $$;

revoke all on function private.focus_account_id() from public,anon,authenticated;
revoke all on function public.reconcile_focus_session(uuid,bigint) from public,anon,authenticated;
revoke all on function public.start_focus_session(uuid,integer,text) from public,anon,authenticated;
revoke all on function public.pause_focus_session(uuid,bigint) from public,anon,authenticated;
revoke all on function public.resume_focus_session(uuid,bigint) from public,anon,authenticated;
revoke all on function public.finish_focus_session(uuid,bigint) from public,anon,authenticated;
revoke all on function public.interrupt_focus_session(uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.reconcile_focus_session(uuid,bigint),public.start_focus_session(uuid,integer,text),public.pause_focus_session(uuid,bigint),public.resume_focus_session(uuid,bigint),public.finish_focus_session(uuid,bigint),public.interrupt_focus_session(uuid,bigint,text) to authenticated;
