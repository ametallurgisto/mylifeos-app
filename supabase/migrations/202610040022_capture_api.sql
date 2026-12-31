-- Resolve and schedule in one transaction, using the same rank lock as create_today_task.
create or replace function public.promote_inbox_item_to_scheduled_task(
  p_inbox_id uuid, p_expected_version bigint, p_title text, p_next_action text,
  p_estimate_minutes integer, p_energy_level text, p_project_id uuid default null,
  p_goal_id uuid default null, p_scheduled_for date default null
) returns public.tasks language plpgsql security definer set search_path = '' as $$
declare
  target_account_id uuid := private.gtd_account_id();
  item public.inbox_items%rowtype;
  created_task public.tasks%rowtype;
  local_today date;
  target_date date;
  next_rank smallint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_account_id::text, 19019));
  select * into item from public.inbox_items
    where id = p_inbox_id and account_id = target_account_id for update;
  if not found or item.processed_at is not null or item.deleted_at is not null then
    raise exception 'Inbox item is no longer available';
  end if;
  if p_expected_version is null or item.version <> p_expected_version then
    raise exception 'Inbox item changed in another tab';
  end if;

  if p_title is null or char_length(btrim(p_title)) not between 1 and 180 then
    raise exception 'Title must be between 1 and 180 characters';
  end if;
  if p_next_action is null or char_length(btrim(p_next_action)) not between 1 and 500 then
    raise exception 'Name the smallest visible next action';
  end if;
  if p_estimate_minutes is null or p_estimate_minutes not between 1 and 1440 then
    raise exception 'Estimate must be between 1 and 1440 minutes';
  end if;
  if p_energy_level is null or p_energy_level not in ('low', 'medium', 'high') then
    raise exception 'Energy level is invalid';
  end if;
  if p_project_id is not null and not exists (
    select 1 from public.projects where account_id = target_account_id and id = p_project_id and deleted_at is null
  ) then raise exception 'Project is not available'; end if;
  if p_goal_id is not null and not exists (
    select 1 from public.goals where account_id = target_account_id and id = p_goal_id and deleted_at is null
  ) then raise exception 'Goal is not available'; end if;

  begin
    local_today := (clock_timestamp() at time zone coalesce(
      (select timezone from public.profiles where user_id = auth.uid()), 'UTC'
    ))::date;
  exception when others then
    local_today := (clock_timestamp() at time zone 'UTC')::date;
  end;
  target_date := coalesce(p_scheduled_for, local_today);
  select case when count(*) < 3 then count(*) + 1 else null end::smallint into next_rank
    from public.tasks where account_id = target_account_id and scheduled_for = target_date
      and deleted_at is null and status in ('open', 'in_progress', 'completed') and gtd_list = 'next_action';

  insert into public.tasks (account_id, project_id, goal_id, title, next_action, estimate_minutes,
    energy_level, scheduled_for, priority_rank, status, gtd_list, clarified_at)
  values (target_account_id, p_project_id, p_goal_id, btrim(p_title), btrim(p_next_action), p_estimate_minutes,
    p_energy_level, target_date, next_rank, 'open', 'next_action', now())
  returning * into created_task;
  update public.inbox_items set processed_at = now(), resolution = 'next_action',
    resolved_record_id = created_task.id, processing_started_at = null, processing_user_id = null
    where id = item.id and account_id = target_account_id;
  return created_task;
end;
$$;

-- The label is the only additional metadata visible in planner reads and account exports.
alter table public.inbox_items add column if not exists source_label text
  check (source_label is null or char_length(btrim(source_label)) between 1 and 80);

create table private.capture_tokens (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 80),
  token_prefix text not null check (token_prefix ~ '^los_cap_[A-Za-z0-9_-]{8}$'),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users(id) on delete set null,
  last_used_at timestamptz,
  window_started_at timestamptz,
  window_count integer not null default 0 check (window_count >= 0),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id)
);
create trigger trg_capture_tokens_touch before update on private.capture_tokens
  for each row execute function private.touch_record();

create table private.capture_account_quotas (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  window_started_at timestamptz not null,
  window_count integer not null default 0 check (window_count >= 0)
);

create table private.capture_receipts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  token_id uuid not null,
  dedupe_key_hash text not null check (dedupe_key_hash ~ '^[0-9a-f]{64}$'),
  body_hash text not null check (body_hash ~ '^[0-9a-f]{64}$'),
  inbox_item_id uuid not null,
  created_at timestamptz not null default now(),
  unique (token_id, dedupe_key_hash),
  foreign key (account_id, token_id) references private.capture_tokens(account_id, id) on delete cascade,
  foreign key (account_id, inbox_item_id) references public.inbox_items(account_id, id) on delete cascade
);
create index idx_capture_receipts_item on private.capture_receipts(account_id, inbox_item_id);

alter table private.capture_tokens enable row level security;
alter table private.capture_account_quotas enable row level security;
alter table private.capture_receipts enable row level security;
revoke all on table private.capture_tokens from public, anon, authenticated;
revoke all on table private.capture_account_quotas from public, anon, authenticated;
revoke all on table private.capture_receipts from public, anon, authenticated;

create or replace function private.capture_owner_account_id()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  target_account uuid;
begin
  if auth.uid() is null or not private.has_active_access(auth.uid()) then
    raise exception 'account_inactive' using errcode = '42501';
  end if;
  select account.id into target_account from public.accounts account
    join public.profiles profile on profile.account_id = account.id and profile.user_id = auth.uid()
    where account.owner_user_id = auth.uid() and account.status = 'active';
  if not found then raise exception 'account_inactive' using errcode = '42501'; end if;
  return target_account;
end;
$$;

create or replace function public.create_capture_token(p_label text, p_token_prefix text, p_token_hash text)
returns table (id uuid, label text, token_prefix text, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  target_account uuid := private.capture_owner_account_id();
begin
  perform 1 from public.accounts a where a.id = target_account and a.status = 'active'
    and a.owner_user_id = auth.uid() for update;
  if not found then raise exception 'account_inactive' using errcode = '42501'; end if;
  if (select count(*) from private.capture_tokens where account_id = target_account and revoked_at is null) >= 10 then
    raise exception 'token_limit_reached' using errcode = '54000';
  end if;
  if p_label is null or char_length(btrim(p_label)) not between 1 and 80
    or p_token_prefix is null or p_token_prefix !~ '^los_cap_[A-Za-z0-9_-]{8}$'
    or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_token_parameters' using errcode = '22023';
  end if;
  return query
    insert into private.capture_tokens as t (account_id, label, token_prefix, token_hash, created_by)
    values (target_account, btrim(p_label), p_token_prefix, p_token_hash, auth.uid())
    returning t.id, t.label, t.token_prefix, t.created_at;
end;
$$;

create or replace function public.list_capture_tokens()
returns table (id uuid, label text, token_prefix text, created_at timestamptz, last_used_at timestamptz, revoked_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  target_account uuid := private.capture_owner_account_id();
begin
  return query select t.id, t.label, t.token_prefix, t.created_at, t.last_used_at, t.revoked_at
    from private.capture_tokens t where t.account_id = target_account
    order by (t.revoked_at is not null), t.created_at desc;
end;
$$;

create or replace function public.revoke_capture_token(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  target_account uuid := private.capture_owner_account_id();
begin
  update private.capture_tokens set revoked_at = clock_timestamp()
    where id = p_id and account_id = target_account and revoked_at is null;
  if not found then raise exception 'token_not_found' using errcode = '22023'; end if;
end;
$$;

create or replace function public.capture_inbox_item_for_token(
  p_token_hash text, p_body text, p_body_hash text, p_dedupe_key_hash text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  token_row private.capture_tokens%rowtype;
  quota_row private.capture_account_quotas%rowtype;
  receipt private.capture_receipts%rowtype;
  item public.inbox_items%rowtype;
  target_account uuid;
  owner_id uuid;
  now_ts timestamptz;
  retry_after integer;
  account_timezone text;
  today_local date;
  account_currency text;
  item_status text;
  is_duplicate boolean := false;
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

  select * into token_row from private.capture_tokens where token_hash = p_token_hash for update;
  if not found or token_row.revoked_at is not null then
    raise exception 'invalid_token' using errcode = '28000';
  end if;
  target_account := token_row.account_id;
  select owner_user_id into owner_id from public.accounts
    where id = target_account and status = 'active' for share;
  if owner_id is null then raise exception 'account_inactive' using errcode = '42501'; end if;
  -- Serialize with admin_set_access_status before checking the owner's current access.
  perform 1 from public.access_grants where user_id = owner_id for share;
  if not private.has_active_access(owner_id) then
    raise exception 'account_inactive' using errcode = '42501';
  end if;
  now_ts := clock_timestamp();

  if p_dedupe_key_hash is not null then
    select * into receipt from private.capture_receipts
      where token_id = token_row.id and dedupe_key_hash = p_dedupe_key_hash;
    is_duplicate := found;
  end if;
  if is_duplicate then
    if receipt.body_hash <> p_body_hash then
      raise exception 'idempotency_conflict' using errcode = '23505';
    end if;
    select * into strict item from public.inbox_items
      where id = receipt.inbox_item_id and account_id = target_account;
    update private.capture_tokens set last_used_at = now_ts where id = token_row.id;
    select * into quota_row from private.capture_account_quotas where account_id = target_account;
  else
    if token_row.window_started_at is null or token_row.window_started_at <= now_ts - interval '1 minute' then
      update private.capture_tokens set window_started_at = now_ts, window_count = 1, last_used_at = now_ts
        where id = token_row.id returning * into token_row;
    elsif token_row.window_count >= 60 then
      retry_after := greatest(1, ceil(extract(epoch from (token_row.window_started_at + interval '1 minute' - now_ts)))::integer);
      raise exception 'rate_limited' using errcode = '54000', detail = retry_after::text;
    else
      update private.capture_tokens set window_count = window_count + 1, last_used_at = now_ts
        where id = token_row.id returning * into token_row;
    end if;

    insert into private.capture_account_quotas (account_id, window_started_at, window_count)
      values (target_account, now_ts, 0) on conflict (account_id) do nothing;
    select * into quota_row from private.capture_account_quotas where account_id = target_account for update;
    if quota_row.window_started_at <= now_ts - interval '24 hours' then
      update private.capture_account_quotas set window_started_at = now_ts, window_count = 1
        where account_id = target_account returning * into quota_row;
    elsif quota_row.window_count >= 500 then
      retry_after := greatest(1, ceil(extract(epoch from (quota_row.window_started_at + interval '24 hours' - now_ts)))::integer);
      raise exception 'daily_limit_exceeded' using errcode = '54000', detail = retry_after::text;
    else
      update private.capture_account_quotas set window_count = window_count + 1
        where account_id = target_account returning * into quota_row;
    end if;

    insert into public.inbox_items (account_id, body, kind, source, source_label)
      values (target_account, btrim(p_body), 'capture', 'api', token_row.label) returning * into item;
    if p_dedupe_key_hash is not null then
      insert into private.capture_receipts (account_id, token_id, dedupe_key_hash, body_hash, inbox_item_id)
        values (target_account, token_row.id, p_dedupe_key_hash, p_body_hash, item.id);
    end if;
  end if;

  -- An expired window on a replay has full capacity. Only new writes start fresh windows.
  if token_row.window_started_at is null or token_row.window_started_at <= now_ts - interval '1 minute' then
    token_row.window_started_at := now_ts;
    token_row.window_count := 0;
  end if;
  if quota_row.window_started_at is null or quota_row.window_started_at <= now_ts - interval '24 hours' then
    quota_row.window_count := 0;
  end if;

  account_timezone := coalesce(
    (select timezone from public.profiles where user_id = owner_id limit 1),
    (select timezone from public.profiles where account_id = target_account order by created_at asc limit 1),
    'UTC'
  );
  begin
    today_local := (now_ts at time zone account_timezone)::date;
  exception when others then
    account_timezone := 'UTC';
    today_local := (now_ts at time zone 'UTC')::date;
  end;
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
    'status', item_status, 'duplicate', is_duplicate, 'timezone', account_timezone, 'currency', account_currency,
    'rateLimit', jsonb_build_object(
      'limit', 60, 'remaining', 60 - token_row.window_count,
      'resetAt', token_row.window_started_at + interval '1 minute',
      'dailyLimit', 500, 'dailyRemaining', 500 - quota_row.window_count
    )
  );
end;
$$;

revoke all on function private.capture_owner_account_id() from public, anon, authenticated;
revoke all on function public.capture_inbox_item_for_token(text, text, text, text) from public, anon, authenticated;
revoke all on function public.create_capture_token(text, text, text) from public, anon;
revoke all on function public.list_capture_tokens() from public, anon;
revoke all on function public.revoke_capture_token(uuid) from public, anon;
revoke all on function public.promote_inbox_item_to_scheduled_task(uuid, bigint, text, text, integer, text, uuid, uuid, date) from public, anon;

grant execute on function public.capture_inbox_item_for_token(text, text, text, text) to service_role;
grant execute on function public.create_capture_token(text, text, text) to authenticated;
grant execute on function public.list_capture_tokens() to authenticated;
grant execute on function public.revoke_capture_token(uuid) to authenticated;
grant execute on function public.promote_inbox_item_to_scheduled_task(uuid, bigint, text, text, integer, text, uuid, uuid, date) to authenticated;
