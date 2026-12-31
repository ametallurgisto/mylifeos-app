-- Keep an explicit ban, but release every other email for a fresh signup.
create or replace function public.delete_own_account()
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  current_user_id uuid := auth.uid();
  owned_account_id uuid;
  owner_grant public.access_grants%rowtype;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  select id into owned_account_id from public.accounts where owner_user_id = current_user_id for update;
  if not found then raise exception 'Owned planner account not found'; end if;
  if exists (select from public.account_members where account_id = owned_account_id and user_id <> current_user_id) then
    raise exception 'Shared accounts require support-assisted deletion';
  end if;

  select * into owner_grant from public.access_grants where user_id = current_user_id for update;
  if found and owner_grant.status <> 'revoked' then
    delete from public.access_grants where id = owner_grant.id;
    update private.access_audit_log set target_email = 'deleted@redacted.invalid'
      where target_user_id = current_user_id;
  end if;

  delete from auth.users where id = current_user_id;
  if not found then raise exception 'Account deletion did not complete'; end if;
  return true;
end;
$$;
revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

create table private.mobile_capture_receipts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  source text not null check (source in ('web', 'ios', 'android')),
  idempotency_key_hash text not null check (idempotency_key_hash ~ '^[0-9a-f]{64}$'),
  body_hash text not null check (body_hash ~ '^[0-9a-f]{64}$'),
  inbox_item_id uuid not null,
  created_at timestamptz not null default now(),
  unique (account_id, source, idempotency_key_hash),
  foreign key (account_id, inbox_item_id) references public.inbox_items(account_id, id) on delete cascade
);
alter table private.mobile_capture_receipts enable row level security;
revoke all on table private.mobile_capture_receipts from public, anon, authenticated;

create function public.capture_inbox_item_v2(
  p_body text, p_source text default 'web', p_idempotency_key text default null, p_source_label text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target_account_id uuid := private.gtd_account_id();
  clean_body text := btrim(coalesce(p_body, ''));
  label text := nullif(btrim(p_source_label), '');
  clean_key text := nullif(btrim(p_idempotency_key), '');
  key_hash text;
  content_hash text;
  receipt private.mobile_capture_receipts%rowtype;
  item public.inbox_items%rowtype;
begin
  if p_source is null or p_source not in ('web', 'ios', 'android') then
    raise exception 'invalid_source' using errcode = '22023';
  end if;
  if position(decode('00', 'hex') in convert_to(coalesce(p_body, ''), 'UTF8')) > 0
    or char_length(clean_body) not between 1 and 10000 then
    raise exception 'invalid_body' using errcode = '22023';
  end if;
  if char_length(label) > 80 or position(decode('00', 'hex') in convert_to(label, 'UTF8')) > 0 then
    raise exception 'invalid_source_label' using errcode = '22023';
  end if;
  label := coalesce(label, case p_source when 'ios' then 'iPhone' when 'android' then 'Android' end);

  if clean_key is not null then
    if char_length(clean_key) not between 8 and 128 or clean_key ~ '[[:cntrl:]]'
      or position(decode('00', 'hex') in convert_to(clean_key, 'UTF8')) > 0 then
      raise exception 'invalid_idempotency_key' using errcode = '22023';
    end if;
    key_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(clean_key, 'UTF8')), 'hex');
    content_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(clean_body, 'UTF8')), 'hex');
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      target_account_id::text || ':' || p_source || ':' || key_hash, 24024));
    select * into receipt from private.mobile_capture_receipts
      where account_id = target_account_id and source = p_source and idempotency_key_hash = key_hash;
    if found then
      if receipt.body_hash <> content_hash then
        raise exception 'idempotency_conflict' using errcode = '23505';
      end if;
      select * into strict item from public.inbox_items
        where account_id = target_account_id and id = receipt.inbox_item_id;
    end if;
  end if;

  if receipt.id is null then
    insert into public.inbox_items(account_id, body, kind, source, source_label)
      values (target_account_id, clean_body, 'capture', p_source, label) returning * into item;
    if clean_key is not null then
      insert into private.mobile_capture_receipts(account_id, source, idempotency_key_hash, body_hash, inbox_item_id)
        values (target_account_id, p_source, key_hash, content_hash, item.id);
    end if;
  end if;
  return jsonb_build_object('duplicate', receipt.id is not null, 'item', jsonb_build_object(
    'id', item.id, 'body', item.body, 'kind', item.kind, 'source', item.source, 'sourceLabel', item.source_label,
    'createdAt', item.created_at, 'version', item.version, 'processedAt', item.processed_at, 'deletedAt', item.deleted_at));
end;
$$;
revoke all on function public.capture_inbox_item_v2(text,text,text,text) from public, anon;
grant execute on function public.capture_inbox_item_v2(text,text,text,text) to authenticated;

alter table public.habits add column if not exists reminder_time time;

create function public.set_routine_reminder_time(p_habit_id uuid, p_reminder_time time default null)
returns public.habits language plpgsql security invoker set search_path = '' as $$
declare
  routine public.habits%rowtype;
begin
  update public.habits set reminder_time = p_reminder_time
    where id = p_habit_id and deleted_at is null
      and account_id = (select account_id from public.profiles where user_id = (select auth.uid()))
    returning * into routine;
  if not found then raise exception 'Routine not found'; end if;
  return routine;
end;
$$;
revoke all on function public.set_routine_reminder_time(uuid,time) from public, anon;
grant execute on function public.set_routine_reminder_time(uuid,time) to authenticated;

-- Keep the component reads on one MVCC snapshot, including counts and list previews.
create function public.get_mobile_today_snapshot()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  profile public.profiles%rowtype;
  pref public.preferences%rowtype;
  tz text;
  now_ts timestamptz := clock_timestamp();
  today date;
  local_time time;
  week_start date;
  day_start timestamptz;
  day_end timestamptz;
  capacity integer;
  planned integer;
  blocks jsonb;
  tasks jsonb;
  focus jsonb;
  routines jsonb;
  routines_done integer;
  reflection jsonb;
  inbox_count bigint;
  recent_inbox jsonb;
  waiting_count bigint;
begin
  if caller is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not private.has_active_access(caller) then
    raise exception 'Account access is not active' using errcode = '42501';
  end if;
  select * into profile from public.profiles where user_id = caller;
  if not found then raise exception 'Planner profile not found'; end if;
  select * into pref from public.preferences where account_id = profile.account_id;
  tz := private.safe_owner_timezone(profile.account_id, caller);
  today := (now_ts at time zone tz)::date;
  local_time := (now_ts at time zone tz)::time;
  week_start := today - ((extract(dow from today)::integer - coalesce(pref.week_starts_on, 1) + 7) % 7);
  day_start := today::timestamp at time zone tz;
  day_end := (today + 1)::timestamp at time zone tz;
  capacity := coalesce(pref.daily_capacity_minutes, 360);

  -- Clip timed events to this local day and count linked work only once.
  with events as (
    select e.id, e.starts_at, e.ends_at, e.all_day, e.task_id, private.ai_event(e) info
    from public.calendar_events e
    where e.account_id = profile.account_id and e.starts_at < day_end and e.ends_at > day_start
      and e.deleted_at is null and e.archived_at is null and e.block_status is distinct from 'released'
      and (e.source <> 'time_block' or e.block_status in ('planned','moved'))
  )
  select jsonb_build_object(
    'todayBlocks', coalesce(jsonb_agg(info order by starts_at,id), '[]'),
    'currentBlock', (select info from events where starts_at <= now_ts and ends_at > now_ts order by starts_at desc,id limit 1),
    'nextBlock', (select info from events where starts_at > now_ts order by starts_at,id limit 1),
    'remainingBlocks', coalesce(jsonb_agg(info order by starts_at,id) filter (where ends_at > now_ts), '[]')),
    coalesce(sum(round(extract(epoch from (least(ends_at,day_end) - greatest(starts_at,day_start))) / 60))
      filter (where not all_day), 0) +
    (select coalesce(sum(coalesce(t.estimate_minutes, 25)), 0) from public.tasks t
      where t.account_id = profile.account_id and t.scheduled_for = today and t.deleted_at is null and t.archived_at is null
        and t.status in ('open','in_progress') and t.gtd_list = 'next_action'
        and not exists (select from events where task_id = t.id and not all_day))
    into blocks, planned from events;

  with relevant as (
    select t.*, jsonb_build_object('id',t.id,'version',t.version,'title',t.title,'nextAction',t.next_action,
      'list',t.gtd_list,'status',t.status,'context',t.context,'projectId',t.project_id,'estimateMinutes',t.estimate_minutes,
      'energyLevel',t.energy_level,'scheduledFor',t.scheduled_for,'priorityRank',t.priority_rank,
      'completedAt',t.completed_at,'createdAt',t.created_at) info
    from public.tasks t where t.account_id = profile.account_id and t.deleted_at is null and t.archived_at is null
      and (t.status in ('open','in_progress') or (t.status = 'completed' and t.scheduled_for = today))
  )
  select jsonb_build_object(
    'priorities', coalesce(jsonb_agg(info order by priority_rank nulls last,id) filter (where scheduled_for = today), '[]'),
    'carriedOver', coalesce(jsonb_agg(info order by scheduled_for,id)
      filter (where gtd_list = 'next_action' and scheduled_for < today), '[]'),
    'followUpsDue', coalesce(jsonb_agg(info || jsonb_build_object('followUpOn',follow_up_on) order by follow_up_on,id)
      filter (where gtd_list = 'waiting_for' and follow_up_on <= today), '[]')),
    count(*) filter (where gtd_list = 'waiting_for' and status in ('open','in_progress'))
    into tasks, waiting_count from relevant;

  select jsonb_build_object('id',s.id,'version',s.version,'taskId',s.task_id,'label',s.label,
    'startedAt',s.started_at,'endsAt',s.ends_at,'plannedSeconds',s.planned_seconds,
    'remainingSeconds',s.remaining_seconds,
    'status',case when s.status = 'running' and s.ends_at <= now_ts then 'completed' else s.status end,
    'minutesLeft',greatest(0,ceil((case when s.status = 'paused' then s.remaining_seconds
      else extract(epoch from s.ends_at - now_ts) end) / 60)))
    into focus from public.focus_sessions s where s.account_id = profile.account_id and s.status in ('running','paused');

  select count(*) into inbox_count from public.inbox_items
    where account_id = profile.account_id and processed_at is null and deleted_at is null;
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'version',i.version,'body',i.body,'kind',i.kind,
    'source',i.source,'sourceLabel',i.source_label,'createdAt',i.created_at) order by i.created_at desc,i.id), '[]')
    into recent_inbox from (select * from public.inbox_items
      where account_id = profile.account_id and processed_at is null and deleted_at is null
      order by created_at desc,id limit 10) i;

  select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'version',h.version,'title',h.title,
    'minimumVersion',h.minimum_version,'cadence',h.cadence,'reminderTime',h.reminder_time,
    'todayOutcome',l.outcome) order by h.created_at,h.id), '[]'),
    count(*) filter (where l.outcome in ('complete','minimum'))
    into routines, routines_done from public.habits h left join public.habit_logs l
      on l.account_id = h.account_id and l.habit_id = h.id and l.logged_on = today
    where h.account_id = profile.account_id and h.active and h.deleted_at is null;

  -- The Today screen needs presence and ratings only. Never serialize a journal row.
  select jsonb_build_object('id',j.id,'version',j.version,'entryDate',j.entry_date,'mode',j.mode,
    'moodRating',j.mood_rating,'energyRating',j.energy_rating,'updatedAt',j.updated_at,
    'hasContent',btrim(concat(j.body,j.win,j.challenge,j.lesson,j.tomorrow,j.gratitude)) <> '')
    into reflection from public.journal_entries j
    where j.account_id = profile.account_id and j.entry_date = today and j.deleted_at is null;

  return blocks || tasks || jsonb_build_object(
    'now',now_ts,'timezone',tz,'today',today,'bookableFrom',week_start,'bookableTo',week_start + 6,
    'profile',jsonb_build_object('displayName',profile.display_name,'onboardingCompletedAt',profile.onboarding_completed_at,
      'locale',profile.locale),
    'preferences',jsonb_build_object('dailyCapacityMinutes',capacity,'weekStartsOn',coalesce(pref.week_starts_on,1),
      'guidedMode',coalesce(pref.guided_mode,true),'reducedMotion',coalesce(pref.reduced_motion,false),
      'quietHoursStart',pref.quiet_hours_start,'quietHoursEnd',pref.quiet_hours_end,
      'quietHoursActive',coalesce(case when pref.quiet_hours_start > pref.quiet_hours_end
        then local_time >= pref.quiet_hours_start or local_time < pref.quiet_hours_end
        else local_time >= pref.quiet_hours_start and local_time < pref.quiet_hours_end end,false)),
    'capacity',jsonb_build_object('limit',capacity,'planned',planned,'remaining',greatest(0,capacity-planned)),
    'focus',focus,'inboxCount',inbox_count,'recentInbox',recent_inbox,'routinesToday',routines,'todayReflection',reflection,
    'livingSignals',jsonb_build_object('routinesDone',routines_done,'routinesTotal',jsonb_array_length(routines),
      'activeGoalsCount',(select count(*) from public.goals where account_id = profile.account_id
        and status = 'active' and deleted_at is null and archived_at is null),
      'activeProjectsCount',(select count(*) from public.projects where account_id = profile.account_id
        and status = 'active' and deleted_at is null and archived_at is null),
      'waitingCount',waiting_count,'inboxCount',inbox_count),
    'sources',array['life_os']);
end;
$$;
revoke all on function public.get_mobile_today_snapshot() from public, anon;
grant execute on function public.get_mobile_today_snapshot() to authenticated;
