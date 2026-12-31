-- V1 credentials remain inbox-only. Both generations use the same token and quota rows.
create function private.valid_ai_scopes(p_scopes text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(array_ndims(p_scopes) = 1 and cardinality(p_scopes) between 1 and 7
    and cardinality(p_scopes) = (select count(distinct s) from unnest(p_scopes) s)
    and p_scopes <@ array['inbox:write','plan:read','gtd:read','gtd:write','schedule:write','reflect:read','reflect:write'], false)
$$;

do $$
declare prefix_check name;
begin
  select c.conname into strict prefix_check
  from pg_catalog.pg_constraint c
  where c.conrelid = 'private.capture_tokens'::regclass and c.contype = 'c'
    and c.conkey = array[(select attnum from pg_catalog.pg_attribute
      where attrelid = c.conrelid and attname = 'token_prefix')]
    and position('^los_cap_[A-Za-z0-9_-]{8}$' in pg_catalog.pg_get_constraintdef(c.oid)) > 0;
  execute format('alter table private.capture_tokens drop constraint %I', prefix_check);
end;
$$;

alter table private.capture_tokens
  add column scopes text[] not null default array['inbox:write']::text[],
  add constraint capture_tokens_scopes_check check (private.valid_ai_scopes(scopes)),
  add constraint capture_tokens_prefix_scope_check check (
    (token_prefix ~ '^los_cap_[A-Za-z0-9_-]{8}$' and scopes = array['inbox:write']::text[])
    or token_prefix ~ '^los_ai_[A-Za-z0-9_-]{9}$'
  );

create table private.ai_write_receipts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  token_id uuid not null,
  action text not null,
  dedupe_key_hash text not null check (dedupe_key_hash ~ '^[0-9a-f]{64}$'),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  response_json jsonb not null,
  created_at timestamptz not null default now(),
  unique (token_id, action, dedupe_key_hash),
  foreign key (account_id, token_id) references private.capture_tokens(account_id, id) on delete cascade
);
create index ai_write_receipts_created on private.ai_write_receipts(created_at);

create table private.ai_activity_log (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  token_id uuid,
  token_label text not null check (char_length(btrim(token_label)) between 1 and 80),
  action text not null,
  scope text not null,
  target_kind text not null,
  target_id uuid,
  is_write boolean not null,
  summary text not null check (char_length(btrim(summary)) between 1 and 160),
  created_at timestamptz not null default now(),
  foreign key (account_id, token_id) references private.capture_tokens(account_id, id) on delete set null (token_id)
);
create index ai_activity_account_recent on private.ai_activity_log(account_id, created_at desc, id desc);
alter table private.ai_write_receipts enable row level security;
alter table private.ai_activity_log enable row level security;
revoke all on table private.ai_write_receipts, private.ai_activity_log from public, anon, authenticated;

-- create_capture_token in 022 already locks this same row and counts ALL active tokens.
create function public.create_ai_token(p_label text, p_token_prefix text, p_token_hash text, p_scopes text[])
returns table (id uuid, label text, token_prefix text, scopes text[], created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare a uuid := private.capture_owner_account_id();
begin
  perform 1 from public.accounts ac where ac.id = a and ac.status = 'active' and ac.owner_user_id = auth.uid() for update;
  if not found then raise exception 'account_inactive' using errcode = '42501'; end if;
  if (select count(*) from private.capture_tokens where account_id = a and revoked_at is null) >= 10 then
    raise exception 'token_limit_reached' using errcode = '54000';
  end if;
  if p_label is null or char_length(btrim(p_label)) not between 1 and 80
    or p_token_prefix is null or not (p_token_prefix ~ '^los_ai_[A-Za-z0-9_-]{9}$'
      or (p_token_prefix ~ '^los_cap_[A-Za-z0-9_-]{8}$' and p_scopes = array['inbox:write']))
    or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or not private.valid_ai_scopes(p_scopes) then
    raise exception 'invalid_token_parameters' using errcode = '22023';
  end if;
  return query insert into private.capture_tokens as t(account_id,label,token_prefix,token_hash,scopes,created_by)
    values(a,btrim(p_label),p_token_prefix,p_token_hash,p_scopes,auth.uid())
    returning t.id,t.label,t.token_prefix,t.scopes,t.created_at;
end;
$$;

create function public.list_ai_tokens()
returns table (id uuid, label text, token_prefix text, scopes text[], created_at timestamptz, last_used_at timestamptz, revoked_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare a uuid := private.capture_owner_account_id();
begin
  return query select t.id,t.label,t.token_prefix,t.scopes,t.created_at,t.last_used_at,t.revoked_at
    from private.capture_tokens t where t.account_id = a order by (t.revoked_at is not null), t.created_at desc;
end;
$$;

create function public.list_ai_activity(p_limit integer default 25) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a uuid := private.capture_owner_account_id();
begin
  return jsonb_build_object(
    'changes', coalesce((select jsonb_agg(jsonb_build_object('id',id,'tokenLabel',token_label,'action',action,
      'scope',scope,'targetKind',target_kind,'targetId',target_id,'summary',summary,'createdAt',created_at)
      order by created_at desc,id desc)
      from (select * from private.ai_activity_log where account_id = a and is_write
        order by created_at desc,id desc limit greatest(1,least(coalesce(p_limit,25),100))) w), '[]'),
    'readSummary', coalesce((select jsonb_agg(jsonb_build_object('tokenLabel',token_label,'action',action,
      'count',n,'lastAt',last_at) order by last_at desc)
      from (select token_label,action,count(*) n,max(created_at) last_at from private.ai_activity_log
        where account_id = a and not is_write and created_at >= now() - interval '24 hours'
        group by token_label,action) r), '[]'));
end;
$$;

create function private.safe_owner_timezone(p_account_id uuid, p_owner_id uuid) returns text
language sql stable set search_path = '' as $$
  select coalesce((select p.timezone from public.profiles p where p.account_id = p_account_id and p.user_id = p_owner_id
    and exists(select from pg_catalog.pg_timezone_names z where z.name = p.timezone)), 'UTC')
$$;

create function private.lowest_available_priority_rank(p_account_id uuid, p_scheduled_for date) returns smallint
language sql stable set search_path = '' as $$
  select min(r)::smallint from generate_series(1,3) r where p_scheduled_for is not null and not exists (
    select from public.tasks t where t.account_id = p_account_id and t.scheduled_for = p_scheduled_for
      and t.priority_rank = r and t.deleted_at is null and t.status in ('open','in_progress','completed')
      and t.gtd_list = 'next_action')
$$;

-- Only private functions see the request context. Never serialize it as a response.
create type private.ai_context as (
  account_id uuid, token_id uuid, label text, prefix text, scopes text[], required_scope text,
  now_ts timestamptz, tz text, today date, week_start date, rate_limit jsonb,
  action text, key_hash text, request_hash text, replay jsonb, captured_id uuid
);

create function private.authenticate_ai_token(
  p_token_hash text, p_required_scopes text[], p_charge_minute_quota boolean, p_charge_daily_quota boolean,
  p_action text, p_dedupe_key_hash text default null, p_request_hash text default null
) returns private.ai_context language plpgsql set search_path = '' as $$
declare
  c private.ai_context;
  t private.capture_tokens%rowtype;
  q private.capture_account_quotas%rowtype;
  owner_id uuid;
  missing_scope text;
  prior_hash text;
  retry_after integer;
  week_day integer;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_token' using errcode = '28000';
  end if;
  select * into t from private.capture_tokens where token_hash = p_token_hash for update;
  if not found or t.revoked_at is not null then raise exception 'invalid_token' using errcode = '28000'; end if;
  select owner_user_id into owner_id from public.accounts where id = t.account_id and status = 'active' for share;
  if not found then raise exception 'account_inactive' using errcode = '42501'; end if;
  perform 1 from public.access_grants where user_id = owner_id for share;
  if not found or not private.has_active_access(owner_id) then raise exception 'account_inactive' using errcode = '42501'; end if;
  if (p_required_scopes <@ t.scopes) is not true then
    select s into missing_scope from unnest(p_required_scopes) s where not (s = any(t.scopes)) limit 1;
    raise exception 'insufficient_scope' using errcode = '42501', detail = coalesce(missing_scope,'');
  end if;
  c.account_id := t.account_id;
  c.token_id := t.id;
  c.label := t.label;
  c.prefix := t.token_prefix;
  c.scopes := t.scopes;
  c.required_scope := p_required_scopes[1];
  c.action := p_action;
  c.key_hash := p_dedupe_key_hash;
  c.request_hash := p_request_hash;
  c.now_ts := clock_timestamp();

  -- The token lock serializes receipt lookup with concurrent first attempts and revocation.
  if p_charge_daily_quota then
    if p_request_hash is null or p_request_hash !~ '^[0-9a-f]{64}$'
      or (p_dedupe_key_hash is null and p_action <> 'capture_inbox_item')
      or p_dedupe_key_hash !~ '^[0-9a-f]{64}$' then
      raise exception 'invalid_dedupe_key' using errcode = '22023';
    end if;
    if p_action = 'capture_inbox_item' then
      select body_hash,inbox_item_id into prior_hash,c.captured_id from private.capture_receipts
        where token_id = t.id and dedupe_key_hash = p_dedupe_key_hash;
    else
      select request_hash,response_json into prior_hash,c.replay from private.ai_write_receipts
        where token_id = t.id and action = p_action and dedupe_key_hash = p_dedupe_key_hash;
    end if;
    if prior_hash <> p_request_hash then raise exception 'idempotency_conflict' using errcode = '23505'; end if;
  end if;

  if t.window_started_at is null or t.window_started_at <= c.now_ts - interval '1 minute' then
    t.window_started_at := c.now_ts;
    t.window_count := 0;
  end if;
  if p_charge_minute_quota and prior_hash is null then
    if t.window_count >= 60 then
      retry_after := greatest(1,ceil(extract(epoch from (t.window_started_at + interval '1 minute' - c.now_ts)))::integer);
      raise exception 'rate_limited' using errcode = '54000', detail = retry_after::text;
    end if;
    t.window_count := t.window_count + 1;
    update private.capture_tokens set last_used_at = c.now_ts, window_started_at = t.window_started_at,
      window_count = t.window_count where id = t.id;
  elsif prior_hash is not null then
    update private.capture_tokens set last_used_at = c.now_ts where id = t.id;
  end if;
  if p_charge_daily_quota and prior_hash is null then
    insert into private.capture_account_quotas(account_id,window_started_at,window_count)
      values(t.account_id,c.now_ts,0) on conflict (account_id) do nothing;
    select * into q from private.capture_account_quotas where account_id = t.account_id for update;
    if q.window_started_at <= c.now_ts - interval '24 hours' then
      q.window_started_at := c.now_ts;
      q.window_count := 0;
    end if;
    if q.window_count >= 500 then
      retry_after := greatest(1,ceil(extract(epoch from (q.window_started_at + interval '24 hours' - c.now_ts)))::integer);
      raise exception 'daily_limit_exceeded' using errcode = '54000', detail = retry_after::text;
    end if;
    q.window_count := q.window_count + 1;
    update private.capture_account_quotas set window_started_at = q.window_started_at, window_count = q.window_count
      where account_id = t.account_id;
  else
    select * into q from private.capture_account_quotas where account_id = t.account_id;
    if q.window_started_at is null or q.window_started_at <= c.now_ts - interval '24 hours' then q.window_count := 0; end if;
  end if;
  c.rate_limit := jsonb_build_object('limit',60,'remaining',60-t.window_count,'resetAt',t.window_started_at + interval '1 minute',
    'dailyLimit',500,'dailyRemaining',500-q.window_count);
  if c.replay is not null then c.replay := c.replay || jsonb_build_object('duplicate',true,'rateLimit',c.rate_limit); end if;
  c.tz := private.safe_owner_timezone(t.account_id,owner_id);
  c.today := (c.now_ts at time zone c.tz)::date;
  select week_starts_on into week_day from public.preferences where account_id = t.account_id;
  c.week_start := c.today - ((extract(dow from c.today)::integer - coalesce(week_day,1) + 7) % 7);
  return c;
end;
$$;

create function private.ai_log(c private.ai_context, kind text, target uuid, summary_text text) returns void
language sql set search_path = '' as $$
  insert into private.ai_activity_log(account_id,token_id,token_label,action,scope,target_kind,target_id,is_write,summary)
    values(c.account_id,c.token_id,c.label,c.action,c.required_scope,kind,target,c.request_hash is not null,summary_text)
$$;

create function private.ai_receipt(c private.ai_context, kind text, target uuid, summary_text text, result jsonb)
returns jsonb language plpgsql set search_path = '' as $$
begin
  result := result || jsonb_build_object('duplicate',false,'rateLimit',c.rate_limit);
  insert into private.ai_write_receipts(account_id,token_id,action,dedupe_key_hash,request_hash,response_json)
    values(c.account_id,c.token_id,c.action,c.key_hash,c.request_hash,result);
  perform private.ai_log(c,kind,target,summary_text);
  return result;
end;
$$;

create function public.ai_describe_token(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c private.ai_context := private.authenticate_ai_token(p_token_hash,'{}',false,false,'describe_token');
begin
  return jsonb_build_object('label',c.label,'tokenPrefix',c.prefix,'scopes',c.scopes,'timezone',c.tz,
    'today',c.today,'now',c.now_ts,'bookableFrom',c.week_start,'bookableTo',c.week_start+6);
end;
$$;

create or replace function public.capture_inbox_item_for_token(
  p_token_hash text, p_body text, p_body_hash text, p_dedupe_key_hash text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c private.ai_context;
  item public.inbox_items%rowtype;
  target_account uuid;
  today_local date;
  account_currency text;
  item_status text;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_token' using errcode = '28000';
  end if;
  -- PostgreSQL text cannot contain chr(0). Check the bytes without constructing invalid text.
  if p_body_hash is null or p_body_hash !~ '^[0-9a-f]{64}$'
    or position(decode('00', 'hex') in convert_to(coalesce(p_body, ''), 'UTF8')) > 0
    or nullif(btrim(coalesce(p_body, '')), '') is null or char_length(btrim(p_body)) > 10000 then
    raise exception 'invalid_body' using errcode = '22023';
  end if;
  if p_dedupe_key_hash is not null and p_dedupe_key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_dedupe_key' using errcode = '22023';
  end if;

  c := private.authenticate_ai_token(p_token_hash,array['inbox:write'],true,true,'capture_inbox_item',p_dedupe_key_hash,p_body_hash);
  target_account := c.account_id;
  today_local := c.today;
  if c.captured_id is not null then
    select * into strict item from public.inbox_items where id = c.captured_id and account_id = target_account;
  else
    insert into public.inbox_items(account_id,body,kind,source,source_label)
      values(target_account,btrim(p_body),'capture','api',c.label) returning * into item;
    if p_dedupe_key_hash is not null then
      insert into private.capture_receipts(account_id,token_id,dedupe_key_hash,body_hash,inbox_item_id)
        values(target_account,c.token_id,p_dedupe_key_hash,p_body_hash,item.id);
    end if;
    perform private.ai_log(c,'inbox',item.id,'Added Inbox item');
  end if;
  account_currency := coalesce(
    (select currency from public.budgets where account_id = target_account and deleted_at is null
      and period_start <= today_local and period_end >= today_local order by created_at asc limit 1),
    (select currency from public.transactions where account_id = target_account and deleted_at is null
      and occurred_on between date_trunc('month', today_local)::date and today_local
      order by occurred_on desc, created_at desc limit 1),
    (select currency from public.subscriptions where account_id = target_account and deleted_at is null
      and active = true order by next_renewal_on asc nulls last limit 1),
    'USD'
  );

  item_status := case when item.deleted_at is not null then 'released'
    when item.processed_at is not null then 'processed' else 'in_inbox' end;
  return jsonb_build_object(
    'item', jsonb_build_object('id', item.id, 'body', item.body, 'kind', item.kind, 'source', item.source,
      'sourceLabel', item.source_label, 'createdAt', item.created_at, 'version', item.version),
    'status',item_status,'duplicate',c.captured_id is not null,'timezone',c.tz,'currency',account_currency,
    'rateLimit',c.rate_limit);
end;
$$;

-- Explicit projections keep planner reads independent of future schema additions.
create function private.ai_task(t public.tasks) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',t.id,'version',t.version,'title',t.title,'nextAction',t.next_action,
    'list',t.gtd_list,'status',t.status,'context',t.context,'projectId',t.project_id,'estimateMinutes',t.estimate_minutes,
    'energyLevel',t.energy_level,'scheduledFor',t.scheduled_for,'priorityRank',t.priority_rank,'delegatedTo',t.delegated_to,
    'waitingSince',t.waiting_since,'followUpOn',t.follow_up_on,'reviewOn',t.review_on,'createdAt',t.created_at)
$$;

create function private.ai_event(e public.calendar_events) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',e.id,'version',e.version,'taskId',e.task_id,'title',e.title,
    'startsAt',e.starts_at,'endsAt',e.ends_at,'blockType',e.block_type,'status',e.block_status,
    'source',e.source,'allDay',e.all_day)
$$;

create function public.ai_get_today_briefing(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c private.ai_context := private.authenticate_ai_token(p_token_hash,array['plan:read'],true,false,'get_today_briefing');
  local_time time := (c.now_ts at time zone c.tz)::time;
  day_start timestamptz := c.today::timestamp at time zone c.tz;
  day_end timestamptz := (c.today+1)::timestamp at time zone c.tz;
  pref public.preferences%rowtype;
  capacity integer;
  planned integer;
  blocks jsonb;
  tasks jsonb;
  focus jsonb;
begin
  select * into pref from public.preferences where account_id = c.account_id;
  capacity := coalesce(pref.daily_capacity_minutes,360);
  with events as (
    select e.*,private.ai_event(e) info from public.calendar_events e where e.account_id = c.account_id
      and e.starts_at < day_end and e.ends_at > day_start and e.deleted_at is null and e.archived_at is null
      and (e.source <> 'time_block' or e.block_status in ('planned','moved'))
  )
  select jsonb_build_object(
    'currentBlock',(select info from events where starts_at <= c.now_ts and ends_at > c.now_ts order by starts_at desc,id limit 1),
    'nextBlock',(select info from events where starts_at > c.now_ts order by starts_at,id limit 1),
    'remainingBlocks',coalesce(jsonb_agg(info order by starts_at,id) filter(where ends_at > c.now_ts),'[]')),
    coalesce(sum(round(extract(epoch from (least(ends_at,day_end)-greatest(starts_at,day_start)))/60))
      filter(where not all_day),0) +
    (select coalesce(sum(coalesce(t.estimate_minutes,25)),0) from public.tasks t
      where t.account_id = c.account_id and t.scheduled_for = c.today and t.deleted_at is null and t.archived_at is null
        and t.status in ('open','in_progress') and t.gtd_list = 'next_action'
        and not exists(select from events where task_id = t.id and not all_day))
  into blocks,planned from events;
  select jsonb_build_object(
    'priorities',coalesce(jsonb_agg(private.ai_task(t) order by t.priority_rank,t.id)
      filter(where t.scheduled_for = c.today and t.priority_rank is not null),'[]'),
    'carriedOver',coalesce(jsonb_agg(private.ai_task(t) order by t.scheduled_for,t.id)
      filter(where t.gtd_list = 'next_action' and t.scheduled_for < c.today),'[]'),
    'followUpsDue',coalesce(jsonb_agg(private.ai_task(t) order by t.follow_up_on,t.id)
      filter(where t.gtd_list = 'waiting_for' and t.follow_up_on <= c.today),'[]'))
    into tasks from public.tasks t where t.account_id = c.account_id and t.deleted_at is null and t.archived_at is null
      and t.status in ('open','in_progress');
  select jsonb_build_object('id',s.id,'taskId',s.task_id,'label',s.label,'endsAt',s.ends_at,
    'status',case when s.status = 'running' and s.ends_at <= c.now_ts then 'completed' else s.status end,
    'minutesLeft',greatest(0,ceil((case when s.status = 'paused' then s.remaining_seconds
      else extract(epoch from s.ends_at-c.now_ts) end)/60)))
    into focus from public.focus_sessions s where s.account_id = c.account_id and s.status in ('running','paused');
  perform private.ai_log(c,'plan',null,'Read Today briefing');
  return blocks || tasks || jsonb_build_object('now',c.now_ts,'timezone',c.tz,'today',c.today,
    'quietHours',jsonb_build_object('start',pref.quiet_hours_start,'end',pref.quiet_hours_end,'active',coalesce(
      case when pref.quiet_hours_start > pref.quiet_hours_end then local_time >= pref.quiet_hours_start or local_time < pref.quiet_hours_end
      else local_time >= pref.quiet_hours_start and local_time < pref.quiet_hours_end end,false)),
    'focus',focus,'capacity',jsonb_build_object('limit',capacity,'planned',planned,'remaining',greatest(0,capacity-planned)),
    'inboxCount',(select count(*) from public.inbox_items where account_id = c.account_id and deleted_at is null and processed_at is null),
    'sources',array['life_os'],'rateLimit',c.rate_limit);
end;
$$;

create function public.ai_get_schedule(p_token_hash text, p_range text default 'week') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c private.ai_context := private.authenticate_ai_token(p_token_hash,array['plan:read'],true,false,'get_schedule');
  days jsonb;
  backlog jsonb;
begin
  if p_range is null or p_range not in ('today','week') then raise exception 'invalid_range' using errcode = '22023'; end if;
  select jsonb_agg(jsonb_build_object('date',d,
    'events',coalesce((select jsonb_agg(private.ai_event(e) order by e.starts_at,e.id) from public.calendar_events e
      where e.account_id = c.account_id and e.deleted_at is null and e.archived_at is null
        and e.block_status is distinct from 'released'
        and e.starts_at < ((d+1)::timestamp at time zone c.tz) and e.ends_at > (d::timestamp at time zone c.tz)), '[]'),
    'tasks',coalesce((select jsonb_agg(private.ai_task(t) order by t.priority_rank,t.id) from public.tasks t
      where t.account_id = c.account_id and t.deleted_at is null and t.archived_at is null and t.gtd_list = 'next_action'
        and t.status <> 'cancelled' and t.scheduled_for = d), '[]')) order by d)
    into days from (select c.week_start + n d from generate_series(0,6) n) dates where p_range = 'week' or d = c.today;
  select coalesce(jsonb_agg(private.ai_task(t) order by t.created_at desc,t.id),'[]') into backlog
    from public.tasks t where t.account_id = c.account_id and t.deleted_at is null and t.archived_at is null
      and t.gtd_list = 'next_action' and t.status in ('open','in_progress') and t.scheduled_for is null;
  perform private.ai_log(c,'plan',null,'Read schedule');
  return jsonb_build_object('range',p_range,'timezone',c.tz,'today',c.today,'bookableFrom',c.week_start,
    'bookableTo',c.week_start+6,'days',days,'backlogTasks',backlog,'sources',array['life_os'],'rateLimit',c.rate_limit);
end;
$$;

create function public.ai_list_gtd(p_token_hash text, p_list text default 'all', p_limit integer default 30, p_cursor text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c private.ai_context := private.authenticate_ai_token(p_token_hash,array['gtd:read'],true,false,'list_gtd');
  lists text[] := array['inbox','next_action','waiting_for','someday','projects','reference'];
  result jsonb;
begin
  if p_list is null or (p_list <> 'all' and not p_list = any(lists)) or p_limit is null or p_limit not between 1 and 100
    or (p_cursor is not null and p_cursor !~ '^[0-9]{20}:[0-9a-f-]{36}:[a-z_]{5,12}$') then
    raise exception 'invalid_list_parameters' using errcode = '22023';
  end if;
  -- Keyset pagination remains stable when an Inbox item on the previous page is clarified.
  with records as (
    select i.id,i.created_at,'inbox' kind from public.inbox_items i where i.account_id = c.account_id
      and i.processed_at is null and i.deleted_at is null
    union all select t.id,t.created_at,t.gtd_list from public.tasks t where t.account_id = c.account_id
      and t.deleted_at is null and t.archived_at is null and t.status in ('open','in_progress')
    union all select p.id,p.created_at,'projects' from public.projects p where p.account_id = c.account_id
      and p.deleted_at is null and p.archived_at is null and p.status in ('planned','active','paused')
    union all select n.id,n.created_at,'reference' from public.notes n where n.account_id = c.account_id
      and n.deleted_at is null and n.archived_at is null and n.note_kind = 'reference'
  ), keyed as (
    select id,kind,lpad((extract(epoch from created_at)*1000000)::bigint::text,20,'0') || ':' || id || ':' || kind k
      from records where p_list = 'all' or kind = p_list
  ), page as (
    select * from keyed where p_cursor is null or k < p_cursor order by k desc limit p_limit+1
  ), items as (
    select k,case kind
      when 'inbox' then (select jsonb_build_object('list',page.kind,'id',i.id,'version',i.version,'body',i.body,
        'source',i.source,'sourceLabel',i.source_label,'createdAt',i.created_at)
        from public.inbox_items i where i.account_id = c.account_id and i.id = page.id)
      when 'projects' then (select jsonb_build_object('list',page.kind,'id',p.id,'version',p.version,'title',p.title,
        'status',p.status,'desiredOutcome',p.desired_outcome) from public.projects p where p.account_id = c.account_id and p.id = page.id)
      when 'reference' then (select jsonb_build_object('list',page.kind,'id',n.id,'version',n.version,'title',n.title,
        'preview',left(n.body,1000)) from public.notes n where n.account_id = c.account_id and n.id = page.id)
      else (select private.ai_task(t) from public.tasks t where t.account_id = c.account_id and t.id = page.id)
      end info from page order by k desc limit p_limit
  )
  select jsonb_build_object('items',coalesce(jsonb_agg(info order by k desc),'[]'),
    'nextCursor',case when (select count(*) from page)>p_limit then min(k) end,
    'counts',(select jsonb_object_agg(l,(select count(*) from records where kind = l)) from unnest(lists) l),
    'rateLimit',c.rate_limit) into result from items;
  perform private.ai_log(c,'gtd',null,'Read GTD lists');
  return result;
end;
$$;

create function public.ai_get_reflections(p_token_hash text, p_days integer default 7) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c private.ai_context := private.authenticate_ai_token(p_token_hash,array['reflect:read'],true,false,'get_reflections');
  entries jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id',j.id,'entryDate',j.entry_date,'mode',j.mode,'body',j.body,
    'win',j.win,'challenge',j.challenge,'lesson',j.lesson,'tomorrow',j.tomorrow,'gratitude',j.gratitude,
    'moodRating',j.mood_rating,'energyRating',j.energy_rating,'tags',j.tags,'version',j.version,'updatedAt',j.updated_at)
    order by j.entry_date desc),'[]') into entries from public.journal_entries j where j.account_id = c.account_id
      and j.deleted_at is null and j.entry_date between c.today+1-greatest(1,least(coalesce(p_days,7),30)) and c.today;
  perform private.ai_log(c,'reflection',null,'Read reflections');
  return jsonb_build_object('entries',entries,'timezone',c.tz,'today',c.today,'rateLimit',c.rate_limit);
end;
$$;

-- Share destination validation and insertion between direct creation and Inbox clarification.
create function private.ai_insert_gtd(
  c private.ai_context, p_destination text, p_title text, p_next_action text, p_context text,
  p_estimate_minutes integer, p_energy_level text, p_project_id uuid, p_delegated_to text,
  p_follow_up_on date, p_review_on date, p_reference_body text, p_scheduled_for date
) returns jsonb language plpgsql set search_path = '' as $$
declare
  new_id uuid;
  new_version bigint;
  created timestamptz;
  rank_no smallint;
  list_name text := case when p_destination in ('two_minute','project') then 'next_action' else p_destination end;
begin
  if nullif(btrim(p_title),'') is null or char_length(btrim(p_title)) > 180 or char_length(p_next_action) > 500
    or p_estimate_minutes not between 1 and 1440 or p_energy_level not in ('low','medium','high')
    or p_context not in ('office','home','computer','phone','errands','meetings','anywhere')
    or char_length(p_delegated_to) > 180 or char_length(p_reference_body) > 10000
    or (p_destination = 'waiting_for' and nullif(btrim(p_delegated_to),'') is null)
    or (p_destination <> 'waiting_for' and (p_follow_up_on is not null or nullif(btrim(p_delegated_to),'') is not null))
    or (p_destination <> 'someday' and p_review_on is not null)
    or (p_destination not in ('next_action','project') and p_scheduled_for is not null) then
    raise exception 'invalid_gtd_item' using errcode = '22023';
  end if;
  if p_project_id is not null then
    perform 1 from public.projects where account_id = c.account_id and id = p_project_id and deleted_at is null
      and archived_at is null and status in ('planned','active') for share;
    if not found then raise exception 'project_not_found' using errcode = 'P0002'; end if;
  end if;
  if p_destination = 'reference' then
    insert into public.notes(account_id,project_id,title,body,note_kind)
      values(c.account_id,p_project_id,btrim(p_title),coalesce(btrim(p_reference_body),''),'reference')
      returning id,version,created_at into new_id,new_version,created;
  else
    if p_scheduled_for is not null then
      perform pg_advisory_xact_lock(hashtextextended(c.account_id::text,19019));
      rank_no := private.lowest_available_priority_rank(c.account_id,p_scheduled_for);
    end if;
    insert into public.tasks(account_id,project_id,title,next_action,context,estimate_minutes,energy_level,
      gtd_list,delegated_to,waiting_since,follow_up_on,review_on,scheduled_for,priority_rank,clarified_at,status,completed_at)
    values(c.account_id,p_project_id,btrim(p_title),
      coalesce(nullif(btrim(p_next_action),''),case when list_name = 'next_action' then btrim(p_title) end),p_context,
      case when p_destination = 'two_minute' then least(p_estimate_minutes,2) else p_estimate_minutes end,
      p_energy_level,list_name,nullif(btrim(p_delegated_to),''),case when list_name = 'waiting_for' then c.today end,
      p_follow_up_on,p_review_on,p_scheduled_for,rank_no,c.now_ts,
      case when p_destination = 'two_minute' then 'completed' else 'open' end,
      case when p_destination = 'two_minute' then c.now_ts end)
      returning id,version,created_at into new_id,new_version,created;
  end if;
  return jsonb_build_object('id',new_id,'version',new_version,'createdAt',created,'destination',p_destination,
    'scheduledFor',p_scheduled_for,'inTopThree',rank_no is not null);
end;
$$;

create function public.ai_add_gtd_item(
  p_token_hash text, p_dedupe_key_hash text, p_request_hash text, p_destination text, p_title text,
  p_next_action text default '', p_context text default null, p_estimate_minutes integer default null,
  p_energy_level text default null, p_project_id uuid default null, p_delegated_to text default '',
  p_follow_up_on date default null, p_review_on date default null, p_reference_body text default '', p_scheduled_for date default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c private.ai_context := private.authenticate_ai_token(p_token_hash,
    case when p_scheduled_for is null then array['gtd:write'] else array['gtd:write','schedule:write'] end,
    true,true,'add_gtd_item',p_dedupe_key_hash,p_request_hash);
  result jsonb;
begin
  if c.replay is not null then return c.replay; end if;
  if p_destination is null or p_destination not in ('next_action','waiting_for','someday','reference') then
    raise exception 'invalid_destination' using errcode = '22023';
  end if;
  result := private.ai_insert_gtd(c,p_destination,p_title,p_next_action,p_context,p_estimate_minutes,p_energy_level,
    p_project_id,p_delegated_to,p_follow_up_on,p_review_on,p_reference_body,p_scheduled_for);
  return private.ai_receipt(c,case when p_destination = 'reference' then 'note' else 'task' end,
    (result->>'id')::uuid,'Added GTD item',result);
end;
$$;

create function public.ai_clarify_inbox_item(
  p_token_hash text, p_dedupe_key_hash text, p_request_hash text, p_inbox_id uuid, p_expected_version bigint,
  p_destination text, p_title text default '', p_next_action text default '', p_context text default null,
  p_estimate_minutes integer default null, p_energy_level text default null, p_project_id uuid default null,
  p_project_title text default '', p_desired_outcome text default '', p_delegated_to text default '',
  p_follow_up_on date default null, p_review_on date default null, p_reference_body text default '', p_scheduled_for date default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c private.ai_context := private.authenticate_ai_token(p_token_hash,
    case when p_scheduled_for is null then array['gtd:write'] else array['gtd:write','schedule:write'] end,
    true,true,'clarify_inbox_item',p_dedupe_key_hash,p_request_hash);
  item public.inbox_items%rowtype;
  result jsonb;
  project uuid := p_project_id;
  resolved uuid;
begin
  if c.replay is not null then return c.replay; end if;
  if p_destination is null or p_destination not in ('two_minute','next_action','project','waiting_for','someday','reference') then
    raise exception 'invalid_destination' using errcode = '22023';
  end if;
  if p_scheduled_for is not null then perform pg_advisory_xact_lock(hashtextextended(c.account_id::text,19019)); end if;
  select * into item from public.inbox_items where account_id = c.account_id and id = p_inbox_id
    and deleted_at is null and processed_at is null for update;
  if not found then raise exception 'inbox_item_not_found' using errcode = 'P0002'; end if;
  if p_expected_version is distinct from item.version then raise exception 'version_conflict' using errcode = '40001'; end if;
  if p_destination = 'project' and project is null then
    if nullif(btrim(p_project_title),'') is null or char_length(p_project_title)>180 or char_length(p_desired_outcome)>500 then
      raise exception 'invalid_project' using errcode = '22023';
    end if;
    insert into public.projects(account_id,title,desired_outcome,status)
      values(c.account_id,btrim(p_project_title),nullif(btrim(p_desired_outcome),''),'active') returning id into project;
  end if;
  result := private.ai_insert_gtd(c,p_destination,coalesce(nullif(btrim(p_title),''),left(item.body,180)),
    p_next_action,p_context,p_estimate_minutes,p_energy_level,project,p_delegated_to,p_follow_up_on,p_review_on,
    coalesce(nullif(btrim(p_reference_body),''),item.body),p_scheduled_for);
  resolved := (result->>'id')::uuid;
  update public.inbox_items set processed_at = c.now_ts,resolution = p_destination,resolved_record_id = resolved,
    processing_started_at = null,processing_user_id = null where id = item.id and account_id = c.account_id;
  return private.ai_receipt(c,'inbox',item.id,'Clarified Inbox item',jsonb_build_object('inboxId',item.id,
    'resolvedId',resolved,'destination',p_destination,'scheduledFor',p_scheduled_for,'inTopThree',result->'inTopThree'));
end;
$$;

create function public.ai_complete_task(
  p_token_hash text, p_dedupe_key_hash text, p_request_hash text, p_task_id uuid, p_expected_version bigint, p_completed boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c private.ai_context := private.authenticate_ai_token(p_token_hash,array['gtd:write'],true,true,'complete_task',p_dedupe_key_hash,p_request_hash);
  t public.tasks%rowtype;
begin
  if c.replay is not null then return c.replay; end if;
  if p_completed is null then raise exception 'invalid_completion' using errcode = '22023'; end if;
  select * into t from public.tasks where account_id = c.account_id and id = p_task_id and deleted_at is null
    and archived_at is null and status <> 'cancelled' for update;
  if not found then raise exception 'task_not_found' using errcode = 'P0002'; end if;
  if p_expected_version is distinct from t.version then raise exception 'version_conflict' using errcode = '40001'; end if;
  update public.tasks set status = case when p_completed then 'completed' else 'open' end,
    completed_at = case when p_completed then c.now_ts end where id = t.id and account_id = c.account_id returning * into t;
  return private.ai_receipt(c,'task',t.id,case when p_completed then 'Completed task' else 'Reopened task' end,
    jsonb_build_object('id',t.id,'status',t.status,'version',t.version,'completedAt',t.completed_at));
end;
$$;

create function public.ai_schedule_task(
  p_token_hash text, p_dedupe_key_hash text, p_request_hash text, p_task_id uuid, p_expected_version bigint, p_scheduled_for date default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c private.ai_context := private.authenticate_ai_token(p_token_hash,array['schedule:write'],true,true,'schedule_task',p_dedupe_key_hash,p_request_hash);
  t public.tasks%rowtype;
  rank_no smallint;
begin
  if c.replay is not null then return c.replay; end if;
  perform pg_advisory_xact_lock(hashtextextended(c.account_id::text,19019));
  select * into t from public.tasks where account_id = c.account_id and id = p_task_id
    and deleted_at is null and archived_at is null and status in ('open','in_progress') and gtd_list = 'next_action' for update;
  if not found then raise exception 'task_not_found' using errcode = 'P0002'; end if;
  if p_expected_version is distinct from t.version then raise exception 'version_conflict' using errcode = '40001'; end if;
  if p_scheduled_for = t.scheduled_for and t.priority_rank is not null then
    rank_no := t.priority_rank;
  else
    rank_no := private.lowest_available_priority_rank(c.account_id,p_scheduled_for);
  end if;
  update public.tasks set scheduled_for = p_scheduled_for,priority_rank = rank_no
    where id = t.id and account_id = c.account_id returning * into t;
  return private.ai_receipt(c,'task',t.id,case when p_scheduled_for is null then 'Unscheduled task' else 'Scheduled task' end,
    jsonb_build_object('id',t.id,'scheduledFor',t.scheduled_for,'inTopThree',rank_no is not null,'version',t.version));
end;
$$;

create function private.ai_assert_week(c private.ai_context, starts timestamptz) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.assert_time_block_week(c.account_id,starts,c.tz);
exception when raise_exception then
  if sqlerrm <> 'Choose a day in the currently loaded week' then raise; end if;
  raise exception 'outside_bookable_week' using errcode = '22023',detail = c.week_start::text || '..' || (c.week_start+6)::text;
end;
$$;

create function public.ai_create_time_block(
  p_token_hash text, p_dedupe_key_hash text, p_request_hash text, p_task_id uuid default null,
  p_title text default '', p_description text default '', p_local_start timestamp without time zone default null,
  p_duration_minutes integer default 30, p_block_type text default 'focus', p_allow_overlap boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c private.ai_context := private.authenticate_ai_token(p_token_hash,array['schedule:write'],true,true,'create_time_block',p_dedupe_key_hash,p_request_hash);
  e public.calendar_events%rowtype;
  task_title text;
begin
  if c.replay is not null then return c.replay; end if;
  perform pg_advisory_xact_lock(hashtextextended(c.account_id::text,18018));
  if p_task_id is not null then
    select title into task_title from public.tasks where account_id = c.account_id and id = p_task_id and deleted_at is null
      and archived_at is null and status in ('open','in_progress') and gtd_list = 'next_action' for update;
    if not found then raise exception 'task_not_found' using errcode = 'P0002'; end if;
  end if;
  e.title := coalesce(nullif(btrim(p_title),''),task_title);
  if e.title is null or char_length(e.title) not between 1 and 180 or char_length(p_description)>1000
    or p_duration_minutes is null or p_duration_minutes not between 5 and 720 or p_local_start is null
    or p_block_type is null or p_block_type not in ('focus','admin','personal','buffer') or p_allow_overlap is null then
    raise exception 'invalid_time_block' using errcode = '22023';
  end if;
  e.starts_at := private.time_block_start(p_local_start,c.tz);
  e.ends_at := e.starts_at + make_interval(mins=>p_duration_minutes);
  perform private.ai_assert_week(c,e.starts_at);
  perform private.assert_time_block_overlap(c.account_id,e.starts_at,e.ends_at,null,p_allow_overlap);
  insert into public.calendar_events(account_id,task_id,title,description,starts_at,ends_at,all_day,source,block_type,block_status,timezone)
    values(c.account_id,p_task_id,e.title,nullif(btrim(p_description),''),e.starts_at,e.ends_at,false,'time_block',p_block_type,'planned',c.tz)
    returning * into e;
  return private.ai_receipt(c,'time_block',e.id,'Created time block',jsonb_build_object('id',e.id,'startsAt',e.starts_at,
    'endsAt',e.ends_at,'blockType',e.block_type,'status',e.block_status,'version',e.version));
end;
$$;

create function public.ai_update_time_block(
  p_token_hash text, p_dedupe_key_hash text, p_request_hash text, p_event_id uuid, p_expected_version bigint,
  p_action text, p_local_start timestamp without time zone default null, p_duration_minutes integer default null,
  p_block_type text default null, p_status text default null, p_allow_overlap boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c private.ai_context := private.authenticate_ai_token(p_token_hash,array['schedule:write'],true,true,'update_time_block',p_dedupe_key_hash,p_request_hash);
  e public.calendar_events%rowtype;
  duration interval;
begin
  if c.replay is not null then return c.replay; end if;
  perform pg_advisory_xact_lock(hashtextextended(c.account_id::text,18018));
  select * into e from public.calendar_events where account_id = c.account_id and id = p_event_id and source = 'time_block'
    and block_status <> 'released' and deleted_at is null and archived_at is null for update;
  if not found then raise exception 'event_not_found' using errcode = 'P0002'; end if;
  if p_expected_version is distinct from e.version then raise exception 'version_conflict' using errcode = '40001'; end if;
  if p_action is null or p_action not in ('move','set_status') or p_allow_overlap is null
    or (p_action = 'move' and (p_local_start is null or p_status is not null or p_duration_minutes not between 5 and 720
      or p_block_type not in ('focus','admin','personal','buffer')))
    or (p_action = 'set_status' and (p_status is null or p_status not in ('planned','completed','skipped')
      or p_local_start is not null or p_duration_minutes is not null or p_block_type is not null)) then
    raise exception 'invalid_time_block' using errcode = '22023';
  end if;
  if p_action = 'move' or p_status = 'planned' then
    if e.task_id is not null then
      perform 1 from public.tasks where account_id = c.account_id and id = e.task_id and deleted_at is null
        and archived_at is null and status in ('open','in_progress') and gtd_list = 'next_action' for update;
      if not found then raise exception 'task_not_found' using errcode = 'P0002'; end if;
    end if;
    if p_action = 'move' then
      duration := coalesce(make_interval(mins=>p_duration_minutes),e.ends_at-e.starts_at);
      e.starts_at := private.time_block_start(p_local_start,c.tz);
      e.ends_at := e.starts_at + duration;
      e.timezone := c.tz;
    end if;
    perform private.ai_assert_week(c,e.starts_at);
    perform private.assert_time_block_overlap(c.account_id,e.starts_at,e.ends_at,e.id,p_allow_overlap);
  end if;
  update public.calendar_events set starts_at = e.starts_at,ends_at = e.ends_at,timezone = e.timezone,
    block_type = coalesce(p_block_type,e.block_type),block_status = case when p_action = 'move' then 'moved' else p_status end,
    completed_at = case when p_status = 'completed' then c.now_ts end
    where account_id = c.account_id and id = e.id returning * into e;
  return private.ai_receipt(c,'time_block',e.id,'Updated time block',jsonb_build_object('id',e.id,'startsAt',e.starts_at,
    'endsAt',e.ends_at,'status',e.block_status,'version',e.version));
end;
$$;

create function private.ai_append_text(existing text, addition text, max_chars integer, field_name text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  prefix text := case when coalesce(existing,'') = '' then '' else existing || E'\n\n' end;
begin
  if nullif(btrim(addition),'') is null then return existing; end if;
  if char_length(prefix) + char_length(btrim(addition)) > max_chars then
    raise exception 'reflection_overflow' using errcode = '22023',
      detail = field_name || ':' || greatest(0,max_chars-char_length(prefix))::text;
  end if;
  return prefix || btrim(addition);
end;
$$;

create function public.ai_append_reflection(
  p_token_hash text, p_dedupe_key_hash text, p_request_hash text, p_body text default '', p_win text default '',
  p_challenge text default '', p_lesson text default '', p_tomorrow text default '', p_gratitude text default '',
  p_mood_rating integer default null, p_energy_rating integer default null, p_tags text[] default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c private.ai_context := private.authenticate_ai_token(p_token_hash,array['reflect:write'],true,true,'append_reflection',p_dedupe_key_hash,p_request_hash);
  j public.journal_entries%rowtype;
  merged text[];
  fields text[] := '{}';
begin
  if c.replay is not null then return c.replay; end if;
  perform pg_advisory_xact_lock(hashtextextended(c.account_id::text || ':' || c.today::text,20020));
  select * into j from public.journal_entries where account_id = c.account_id and entry_date = c.today for update;
  if j.deleted_at is not null then raise exception 'reflection_deleted' using errcode = '23505'; end if;
  if p_mood_rating not between 1 and 5 or p_energy_rating not between 1 and 5 or array_ndims(p_tags) > 1
    or exists(select from unnest(p_tags) t where t is null or char_length(lower(btrim(t))) not between 1 and 40) then
    raise exception 'invalid_reflection' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct lower(btrim(t)) order by lower(btrim(t))),'{}') into merged
    from unnest(j.tags || p_tags) t;
  if cardinality(merged)>12 then raise exception 'too_many_tags' using errcode = '22023'; end if;
  if nullif(btrim(p_body),'') is not null then fields := array_append(fields,'body'); end if;
  if nullif(btrim(p_win),'') is not null then fields := array_append(fields,'win'); end if;
  if nullif(btrim(p_challenge),'') is not null then fields := array_append(fields,'challenge'); end if;
  if nullif(btrim(p_lesson),'') is not null then fields := array_append(fields,'lesson'); end if;
  if nullif(btrim(p_tomorrow),'') is not null then fields := array_append(fields,'tomorrow'); end if;
  if nullif(btrim(p_gratitude),'') is not null then fields := array_append(fields,'gratitude'); end if;
  if fields && array['win','challenge','lesson','tomorrow','gratitude'] then j.mode := 'guided'; end if;
  if p_mood_rating is not null and j.mood_rating is null then fields := array_append(fields,'moodRating'); end if;
  if p_energy_rating is not null and j.energy_rating is null then fields := array_append(fields,'energyRating'); end if;
  if cardinality(merged) > coalesce(cardinality(j.tags),0) then fields := array_append(fields,'tags'); end if;
  if cardinality(fields) = 0 and p_mood_rating is null and p_energy_rating is null and coalesce(cardinality(p_tags),0) = 0 then
    raise exception 'invalid_reflection' using errcode = '22023';
  end if;
  j.body := private.ai_append_text(coalesce(j.body,''),p_body,10000,'body');
  j.win := private.ai_append_text(j.win,p_win,1000,'win');
  j.challenge := private.ai_append_text(j.challenge,p_challenge,1000,'challenge');
  j.lesson := private.ai_append_text(j.lesson,p_lesson,1500,'lesson');
  j.tomorrow := private.ai_append_text(j.tomorrow,p_tomorrow,1500,'tomorrow');
  j.gratitude := private.ai_append_text(j.gratitude,p_gratitude,1500,'gratitude');
  if j.id is null then
    insert into public.journal_entries(account_id,entry_date,mode,body,win,challenge,lesson,tomorrow,gratitude,mood_rating,energy_rating,tags)
      values(c.account_id,c.today,coalesce(j.mode,'quick'),j.body,j.win,j.challenge,j.lesson,j.tomorrow,j.gratitude,p_mood_rating,p_energy_rating,merged)
      returning * into j;
  elsif cardinality(fields)>0 then
    update public.journal_entries set mode = j.mode,body = j.body,win = j.win,challenge = j.challenge,lesson = j.lesson,
      tomorrow = j.tomorrow,gratitude = j.gratitude,mood_rating = coalesce(j.mood_rating,p_mood_rating),
      energy_rating = coalesce(j.energy_rating,p_energy_rating),tags = merged
      where account_id = c.account_id and id = j.id returning * into j;
  end if;
  return private.ai_receipt(c,'reflection',j.id,'Appended to daily reflection',jsonb_build_object('id',j.id,
    'entryDate',j.entry_date,'mode',j.mode,'version',j.version,'updatedAt',j.updated_at,'appendedFields',fields));
end;
$$;

-- Explicit privileges, including installations with broad default function grants.
revoke all on function private.valid_ai_scopes(text[]) from public, anon, authenticated, service_role;
revoke all on function public.create_ai_token(text,text,text,text[]) from public, anon, authenticated, service_role;
revoke all on function public.list_ai_tokens() from public, anon, authenticated, service_role;
revoke all on function public.list_ai_activity(integer) from public, anon, authenticated, service_role;
revoke all on function private.safe_owner_timezone(uuid,uuid) from public, anon, authenticated, service_role;
revoke all on function private.lowest_available_priority_rank(uuid,date) from public, anon, authenticated, service_role;
revoke all on function private.authenticate_ai_token(text,text[],boolean,boolean,text,text,text) from public, anon, authenticated, service_role;
revoke all on function private.ai_log(private.ai_context,text,uuid,text) from public, anon, authenticated, service_role;
revoke all on function private.ai_receipt(private.ai_context,text,uuid,text,jsonb) from public, anon, authenticated, service_role;
revoke all on function public.ai_describe_token(text) from public, anon, authenticated, service_role;
revoke all on function public.capture_inbox_item_for_token(text,text,text,text) from public, anon, authenticated, service_role;
revoke all on function private.ai_task(public.tasks) from public, anon, authenticated, service_role;
revoke all on function private.ai_event(public.calendar_events) from public, anon, authenticated, service_role;
revoke all on function public.ai_get_today_briefing(text) from public, anon, authenticated, service_role;
revoke all on function public.ai_get_schedule(text,text) from public, anon, authenticated, service_role;
revoke all on function public.ai_list_gtd(text,text,integer,text) from public, anon, authenticated, service_role;
revoke all on function public.ai_get_reflections(text,integer) from public, anon, authenticated, service_role;
revoke all on function private.ai_insert_gtd(private.ai_context,text,text,text,text,integer,text,uuid,text,date,date,text,date) from public, anon, authenticated, service_role;
revoke all on function public.ai_add_gtd_item(text,text,text,text,text,text,text,integer,text,uuid,text,date,date,text,date) from public, anon, authenticated, service_role;
revoke all on function public.ai_clarify_inbox_item(text,text,text,uuid,bigint,text,text,text,text,integer,text,uuid,text,text,text,date,date,text,date) from public, anon, authenticated, service_role;
revoke all on function public.ai_complete_task(text,text,text,uuid,bigint,boolean) from public, anon, authenticated, service_role;
revoke all on function public.ai_schedule_task(text,text,text,uuid,bigint,date) from public, anon, authenticated, service_role;
revoke all on function private.ai_assert_week(private.ai_context,timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.ai_create_time_block(text,text,text,uuid,text,text,timestamp without time zone,integer,text,boolean) from public, anon, authenticated, service_role;
revoke all on function public.ai_update_time_block(text,text,text,uuid,bigint,text,timestamp without time zone,integer,text,text,boolean) from public, anon, authenticated, service_role;
revoke all on function private.ai_append_text(text,text,integer,text) from public, anon, authenticated, service_role;
revoke all on function public.ai_append_reflection(text,text,text,text,text,text,text,text,text,integer,integer,text[]) from public, anon, authenticated, service_role;

grant execute on function public.create_ai_token(text,text,text,text[]) to authenticated;
grant execute on function public.list_ai_tokens() to authenticated;
grant execute on function public.list_ai_activity(integer) to authenticated;
grant execute on function public.ai_describe_token(text) to service_role;
grant execute on function public.capture_inbox_item_for_token(text,text,text,text) to service_role;
grant execute on function public.ai_get_today_briefing(text) to service_role;
grant execute on function public.ai_get_schedule(text,text) to service_role;
grant execute on function public.ai_list_gtd(text,text,integer,text) to service_role;
grant execute on function public.ai_get_reflections(text,integer) to service_role;
grant execute on function public.ai_add_gtd_item(text,text,text,text,text,text,text,integer,text,uuid,text,date,date,text,date) to service_role;
grant execute on function public.ai_clarify_inbox_item(text,text,text,uuid,bigint,text,text,text,text,integer,text,uuid,text,text,text,date,date,text,date) to service_role;
grant execute on function public.ai_complete_task(text,text,text,uuid,bigint,boolean) to service_role;
grant execute on function public.ai_schedule_task(text,text,text,uuid,bigint,date) to service_role;
grant execute on function public.ai_create_time_block(text,text,text,uuid,text,text,timestamp without time zone,integer,text,boolean) to service_role;
grant execute on function public.ai_update_time_block(text,text,text,uuid,bigint,text,timestamp without time zone,integer,text,text,boolean) to service_role;
grant execute on function public.ai_append_reflection(text,text,text,text,text,text,text,text,text,integer,integer,text[]) to service_role;
