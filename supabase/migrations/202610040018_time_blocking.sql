-- LIFE OS Time Blocking. Reuses calendar_events so Today and external calendars share one schedule.

alter table public.calendar_events drop constraint if exists calendar_events_account_id_source_external_id_key;
create unique index if not exists calendar_events_external_identity
  on public.calendar_events(account_id,source,external_id) where external_id is not null and deleted_at is null;

alter table public.calendar_events
  add column task_id uuid,
  add column block_type text,
  add column block_status text,
  add column timezone text,
  add column completed_at timestamptz,
  add column released_at timestamptz,
  add constraint calendar_events_task_account_fk foreign key(account_id,task_id) references public.tasks(account_id,id) on delete set null (task_id),
  add constraint calendar_events_block_type_check check(block_type is null or block_type in ('focus','admin','personal','buffer')),
  add constraint calendar_events_block_status_check check(block_status is null or block_status in ('planned','completed','moved','skipped','released')),
  add constraint calendar_events_time_block_shape check(source <> 'time_block' or (
    block_type is not null and block_status is not null and timezone is not null and char_length(btrim(timezone))>0
    and all_day=false and external_id is null and char_length(btrim(title)) between 1 and 180
    and (block_status='released')=(released_at is not null)
    and (block_status='completed')=(completed_at is not null)
  ));

create index calendar_events_time_blocks on public.calendar_events(account_id,starts_at)
  where source='time_block' and deleted_at is null;

-- Calendar reads remain available, while all user Time Block writes go through audited RPCs.
revoke insert, update, delete on table public.calendar_events from authenticated;

create or replace function private.time_block_account_id()
returns uuid language plpgsql stable security definer set search_path='' as $$
declare result uuid;
begin
  if auth.uid() is null or not private.has_active_access(auth.uid()) then raise exception 'Active authentication is required'; end if;
  select profile.account_id into result from public.profiles profile where profile.user_id=auth.uid();
  if result is null then raise exception 'Planner account not found'; end if;
  return result;
end; $$;

create or replace function private.time_block_start(p_local_start timestamp without time zone,p_timezone text)
returns timestamptz language plpgsql stable security definer set search_path='' as $$
declare result timestamptz; matching_instants integer;
begin
  if p_local_start is null then raise exception 'A local start time is required'; end if;
  if p_timezone is null or btrim(p_timezone)='' then raise exception 'A timezone is required'; end if;
  if not exists(select 1 from pg_catalog.pg_timezone_names where name=p_timezone) then raise exception 'Unknown timezone'; end if;
  result:=p_local_start at time zone p_timezone;
  if to_char(result at time zone p_timezone,'YYYY-MM-DD"T"HH24:MI:SS') <> to_char(p_local_start,'YYYY-MM-DD"T"HH24:MI:SS') then
    raise exception 'That local time does not exist because the clock changes there';
  end if;
  select count(*) into matching_instants
  from pg_catalog.generate_series(result-interval '4 hours',result+interval '4 hours',interval '1 minute') candidate
  where candidate at time zone p_timezone=p_local_start;
  if matching_instants>1 then
    raise exception 'That local time happens twice because the clock changes there; choose a nearby time';
  end if;
  return result;
end; $$;

create or replace function private.assert_time_block_week(p_account_id uuid,p_starts_at timestamptz,p_timezone text)
returns void language plpgsql stable security definer set search_path='' as $$
declare local_day date; today_day date; first_day date; week_start integer;
begin
  if p_starts_at is null then raise exception 'A start time is required'; end if;
  select preferences.week_starts_on into week_start from public.preferences preferences where preferences.account_id=p_account_id;
  week_start:=coalesce(week_start,1);
  local_day:=(p_starts_at at time zone p_timezone)::date;
  today_day:=(clock_timestamp() at time zone p_timezone)::date;
  first_day:=today_day-((extract(dow from today_day)::integer-week_start+7)%7);
  if local_day<first_day or local_day>first_day+6 then raise exception 'Choose a day in the currently loaded week'; end if;
end; $$;

create or replace function private.assert_time_block_overlap(
  p_account_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_exclude_id uuid,p_allow_overlap boolean
) returns void language plpgsql stable security definer set search_path='' as $$
begin
  if p_allow_overlap is null then raise exception 'Overlap choice is required'; end if;
  if not p_allow_overlap and exists(
    select 1 from public.calendar_events event
    where event.account_id=p_account_id and event.id is distinct from p_exclude_id
      and event.deleted_at is null and event.archived_at is null
      and (event.source <> 'time_block' or event.block_status in ('planned','moved'))
      and event.starts_at < p_ends_at and event.ends_at > p_starts_at
  ) then raise exception 'Time block overlaps another commitment'; end if;
end; $$;

create or replace function public.create_time_block(
  p_task_id uuid,p_title text,p_description text,p_local_start timestamp without time zone,
  p_duration_minutes integer,p_block_type text,p_timezone text,p_allow_overlap boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare target_account uuid:=private.time_block_account_id(); start_time timestamptz; end_time timestamptz; task_name text; result public.calendar_events%rowtype; profile_timezone text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_account::text,18018));
  select profile.timezone into profile_timezone from public.profiles profile where profile.user_id=auth.uid();
  if p_timezone is distinct from coalesce(profile_timezone,'UTC') then raise exception 'Planner timezone changed; refresh before saving'; end if;
  if p_duration_minutes is null or p_duration_minutes not between 5 and 720 then raise exception 'Duration must be between 5 and 720 minutes'; end if;
  if p_block_type is null or p_block_type not in ('focus','admin','personal','buffer') then raise exception 'Unknown block type'; end if;
  if p_allow_overlap is null then raise exception 'Overlap choice is required'; end if;
  if p_task_id is not null then
    select task.title into task_name from public.tasks task where task.account_id=target_account and task.id=p_task_id and task.deleted_at is null and task.status in ('open','in_progress');
    if task_name is null then raise exception 'Open task not found'; end if;
  end if;
  if char_length(btrim(coalesce(nullif(p_title,''),task_name,''))) not between 1 and 180 then raise exception 'A short title is required'; end if;
  if char_length(coalesce(p_description,''))>1000 then raise exception 'Description is too long'; end if;
  start_time:=private.time_block_start(p_local_start,p_timezone); end_time:=start_time+make_interval(mins=>p_duration_minutes);
  perform private.assert_time_block_week(target_account,start_time,p_timezone);
  perform private.assert_time_block_overlap(target_account,start_time,end_time,null,p_allow_overlap);
  insert into public.calendar_events(account_id,task_id,title,description,starts_at,ends_at,all_day,source,block_type,block_status,timezone)
  values(target_account,p_task_id,btrim(coalesce(nullif(p_title,''),task_name)),nullif(btrim(coalesce(p_description,'')),''),start_time,end_time,false,'time_block',p_block_type,'planned',p_timezone)
  returning * into result;
  return to_jsonb(result);
end; $$;

create or replace function public.update_time_block(
  p_event_id uuid,p_expected_version bigint,p_task_id uuid,p_title text,p_description text,
  p_local_start timestamp without time zone,p_duration_minutes integer,p_block_type text,p_timezone text,
  p_allow_overlap boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare target_account uuid:=private.time_block_account_id(); current_record public.calendar_events%rowtype; start_time timestamptz; end_time timestamptz; task_name text; profile_timezone text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_account::text,18018));
  if p_event_id is null then raise exception 'Time block id is required'; end if;
  if p_expected_version is null then raise exception 'Expected version is required'; end if;
  select * into current_record from public.calendar_events where account_id=target_account and id=p_event_id and source='time_block' for update;
  if current_record.id is null or current_record.block_status='released' then raise exception 'Active time block not found'; end if;
  if current_record.version<>p_expected_version then raise exception 'Time block changed in another tab'; end if;
  select profile.timezone into profile_timezone from public.profiles profile where profile.user_id=auth.uid();
  if p_timezone is distinct from coalesce(profile_timezone,'UTC') then raise exception 'Planner timezone changed; refresh before saving'; end if;
  if p_duration_minutes is null or p_duration_minutes not between 5 and 720 then raise exception 'Duration must be between 5 and 720 minutes'; end if;
  if p_block_type is null or p_block_type not in ('focus','admin','personal','buffer') then raise exception 'Unknown block type'; end if;
  if p_allow_overlap is null then raise exception 'Overlap choice is required'; end if;
  if p_task_id is not null then
    select task.title into task_name from public.tasks task where task.account_id=target_account and task.id=p_task_id and task.deleted_at is null and task.status in ('open','in_progress');
    if task_name is null then raise exception 'Open task not found'; end if;
  end if;
  if char_length(btrim(coalesce(nullif(p_title,''),task_name,''))) not between 1 and 180 then raise exception 'A short title is required'; end if;
  if char_length(coalesce(p_description,''))>1000 then raise exception 'Description is too long'; end if;
  start_time:=private.time_block_start(p_local_start,p_timezone); end_time:=start_time+make_interval(mins=>p_duration_minutes);
  perform private.assert_time_block_week(target_account,start_time,p_timezone);
  perform private.assert_time_block_overlap(target_account,start_time,end_time,p_event_id,p_allow_overlap);
  update public.calendar_events set task_id=p_task_id,title=btrim(coalesce(nullif(p_title,''),task_name)),description=nullif(btrim(coalesce(p_description,'')),''),
    starts_at=start_time,ends_at=end_time,block_type=p_block_type,block_status='moved',timezone=p_timezone,completed_at=null,released_at=null
  where id=p_event_id returning * into current_record;
  return to_jsonb(current_record);
end; $$;

create or replace function public.set_time_block_status(p_event_id uuid,p_expected_version bigint,p_status text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target_account uuid:=private.time_block_account_id(); result public.calendar_events%rowtype;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_account::text,18018));
  if p_event_id is null then raise exception 'Time block id is required'; end if;
  if p_expected_version is null then raise exception 'Expected version is required'; end if;
  if p_status is null or p_status not in ('planned','completed','skipped') then raise exception 'Unknown time block status'; end if;
  select * into result from public.calendar_events where account_id=target_account and id=p_event_id and source='time_block' for update;
  if result.id is null or result.block_status='released' then raise exception 'Active time block not found'; end if;
  if result.version<>p_expected_version then raise exception 'Time block changed in another tab'; end if;
  update public.calendar_events set block_status=p_status,completed_at=case when p_status='completed' then clock_timestamp() else null end where id=result.id returning * into result;
  return to_jsonb(result);
end; $$;

create or replace function public.release_time_block(p_event_id uuid,p_expected_version bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target_account uuid:=private.time_block_account_id(); result public.calendar_events%rowtype;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_account::text,18018));
  if p_event_id is null then raise exception 'Time block id is required'; end if;
  if p_expected_version is null then raise exception 'Expected version is required'; end if;
  select * into result from public.calendar_events where account_id=target_account and id=p_event_id and source='time_block' for update;
  if result.id is null then raise exception 'Time block not found'; end if;
  if result.block_status='released' then return to_jsonb(result); end if;
  if result.version<>p_expected_version then raise exception 'Time block changed in another tab'; end if;
  update public.calendar_events set block_status='released',released_at=clock_timestamp(),completed_at=null where id=result.id returning * into result;
  return to_jsonb(result);
end; $$;

revoke all on function private.time_block_account_id() from public,anon,authenticated;
revoke all on function private.time_block_start(timestamp without time zone,text) from public,anon,authenticated;
revoke all on function private.assert_time_block_week(uuid,timestamptz,text) from public,anon,authenticated;
revoke all on function private.assert_time_block_overlap(uuid,timestamptz,timestamptz,uuid,boolean) from public,anon,authenticated;
revoke all on function public.create_time_block(uuid,text,text,timestamp without time zone,integer,text,text,boolean) from public,anon,authenticated;
revoke all on function public.update_time_block(uuid,bigint,uuid,text,text,timestamp without time zone,integer,text,text,boolean) from public,anon,authenticated;
revoke all on function public.set_time_block_status(uuid,bigint,text) from public,anon,authenticated;
revoke all on function public.release_time_block(uuid,bigint) from public,anon,authenticated;
grant execute on function public.create_time_block(uuid,text,text,timestamp without time zone,integer,text,text,boolean),
  public.update_time_block(uuid,bigint,uuid,text,text,timestamp without time zone,integer,text,text,boolean),
  public.set_time_block_status(uuid,bigint,text),public.release_time_block(uuid,bigint) to authenticated;
