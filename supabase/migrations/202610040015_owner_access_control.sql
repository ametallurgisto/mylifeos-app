-- LIFE OS owner-controlled invitations and account access.
-- Forward-only migration. Revocation preserves planner data; deletion remains separate.

create table public.access_grants (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  user_id uuid unique references auth.users(id) on delete set null,
  status text not null default 'invited' check (status in ('invited', 'active', 'paused', 'revoked')),
  invited_at timestamptz not null default now(),
  accepted_at timestamptz,
  paused_at timestamptz,
  revoked_at timestamptz,
  last_invited_at timestamptz not null default now(),
  invite_count integer not null default 1 check (invite_count >= 1),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  check (email = lower(btrim(email))),
  check (char_length(email) between 3 and 254)
);

create trigger trg_access_grants_touch
before update on public.access_grants
for each row execute function private.touch_record();

create table private.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table private.access_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  target_grant_id uuid references public.access_grants(id) on delete set null,
  target_user_id uuid references auth.users(id) on delete set null,
  target_email text not null,
  action text not null check (action in ('invite_created', 'invite_resent', 'invite_sent', 'invite_delivery_failed', 'invite_accepted', 'access_paused', 'access_resumed', 'access_revoked')),
  previous_status text,
  new_status text,
  created_at timestamptz not null default now()
);

revoke all on table public.access_grants from public, anon, authenticated;
revoke all on table private.app_admins from public, anon, authenticated;
revoke all on table private.access_audit_log from public, anon, authenticated;

alter table public.access_grants enable row level security;

create or replace function private.is_app_admin(target_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select target_user_id is not null and exists (
    select 1 from private.app_admins admin where admin.user_id = target_user_id
  );
$$;

create or replace function private.has_active_access(target_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select target_user_id is not null and (
    private.is_app_admin(target_user_id)
    or exists (
      select 1 from public.access_grants grant_record
      where grant_record.user_id = target_user_id and grant_record.status = 'active'
    )
  );
$$;

revoke all on function private.is_app_admin(uuid) from public, anon, authenticated;
revoke all on function private.has_active_access(uuid) from public, anon, authenticated;
grant execute on function private.is_app_admin(uuid) to authenticated;
grant execute on function private.has_active_access(uuid) to authenticated;

-- Preserve access for every account that existed before this control center.
insert into public.access_grants (email, user_id, status, accepted_at, created_by, updated_by)
select lower(btrim(users.email)), users.id, 'active', coalesce(users.created_at, now()), users.id, users.id
from auth.users users
where nullif(lower(btrim(users.email)), '') is not null
on conflict (email) do update
set user_id = excluded.user_id, status = 'active',
    accepted_at = coalesce(public.access_grants.accepted_at, excluded.accepted_at),
    updated_by = excluded.updated_by;

create policy access_grants_admin_read on public.access_grants
for select to authenticated using ((select private.is_app_admin(auth.uid())));

-- Every existing account policy now also checks the global access state.
create or replace function private.is_account_member(target_account_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_active_access(auth.uid()) and exists (
    select 1 from public.account_members membership
    where membership.account_id = target_account_id and membership.user_id = auth.uid()
  );
$$;

drop policy if exists memberships_self_read on public.account_members;
create policy memberships_self_read on public.account_members for select to authenticated
using (user_id = auth.uid() and (select private.has_active_access(auth.uid())));

create or replace function private.enforce_active_user_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Trusted bootstrap and maintenance calls have no end-user JWT.
  -- Ordinary deletes are still stopped by RLS. Allow cascades from the separately
  -- authorized self-service deletion function so suspended users retain privacy rights.
  if tg_op <> 'DELETE' and auth.uid() is not null and not private.has_active_access(auth.uid()) then
    raise exception 'Account access is not active';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'profiles', 'preferences', 'enabled_hubs', 'areas', 'inbox_items', 'projects',
    'goals', 'tasks', 'task_occurrences', 'calendar_events', 'project_milestones',
    'goal_measurements', 'habits', 'habit_logs', 'study_items', 'learning_items',
    'notes', 'journal_entries', 'budgets', 'transactions', 'subscriptions',
    'workouts', 'health_metrics', 'health_metric_entries', 'shopping_items',
    'recipes', 'watch_items', 'weekly_reviews', 'review_items', 'notification_rules',
    'notification_queue', 'delivery_attempts', 'import_jobs', 'import_row_results'
  ] loop
    execute format(
      'create trigger %I before insert or update or delete on public.%I for each row execute function private.enforce_active_user_write()',
      'trg_' || table_name || '_active_access', table_name
    );
  end loop;
end;
$$;

-- New auth identities are accepted only after the owner has invited the email.
create or replace function private.bootstrap_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  new_account_id uuid := gen_random_uuid();
  requested_name text;
  requested_timezone text;
  requested_locale text;
  matched_grant_id uuid;
begin
  select grant_record.id into matched_grant_id
  from public.access_grants grant_record
  where grant_record.email = lower(btrim(new.email))
    and grant_record.status = 'invited' and grant_record.user_id is null
  for update;

  if matched_grant_id is null then
    raise exception 'This email does not have a LIFE OS invitation';
  end if;

  update public.access_grants set user_id = new.id,
    updated_by = coalesce(updated_by, created_by) where id = matched_grant_id;

  requested_name := nullif(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '');
  requested_timezone := nullif(trim(coalesce(new.raw_user_meta_data ->> 'timezone', '')), '');
  requested_locale := nullif(trim(coalesce(new.raw_user_meta_data ->> 'locale', '')), '');

  insert into public.accounts (id, owner_user_id, name)
  values (new_account_id, new.id, coalesce(requested_name || '''s planner', 'My planner'));
  insert into public.account_members (account_id, user_id, role) values (new_account_id, new.id, 'owner');
  insert into public.profiles (user_id, account_id, display_name, timezone, locale)
  values (new.id, new_account_id, requested_name, coalesce(requested_timezone, 'UTC'), coalesce(requested_locale, 'en'));
  insert into public.preferences (account_id) values (new_account_id);
  insert into public.enabled_hubs (account_id, hub_key, sort_order) values
    (new_account_id, 'plan', 1), (new_account_id, 'outcomes', 2),
    (new_account_id, 'routines', 3), (new_account_id, 'learning', 4),
    (new_account_id, 'reflection', 5), (new_account_id, 'money', 6),
    (new_account_id, 'health', 7), (new_account_id, 'lifestyle', 8);
  return new;
end;
$$;

create or replace function public.get_my_access_context()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'status', case when auth.uid() is null then 'signed_out'
      when private.is_app_admin(auth.uid()) then 'active'
      else coalesce((select grant_record.status from public.access_grants grant_record where grant_record.user_id = auth.uid()), 'revoked') end,
    'isAdmin', private.is_app_admin(auth.uid())
  );
$$;

create or replace function public.activate_own_access()
returns text language plpgsql security definer set search_path = '' as $$
declare current_user_id uuid := auth.uid(); current_grant public.access_grants%rowtype;
begin
  if current_user_id is null then raise exception 'Authentication is required'; end if;
  select * into current_grant from public.access_grants where user_id = current_user_id for update;
  if current_grant.id is null then raise exception 'Invitation not found'; end if;
  if current_grant.status in ('paused', 'revoked') then return current_grant.status; end if;
  if current_grant.status = 'invited' then
    update public.access_grants set status = 'active', accepted_at = coalesce(accepted_at, now()),
      paused_at = null, revoked_at = null where id = current_grant.id;
    insert into private.access_audit_log
      (actor_user_id, target_grant_id, target_user_id, target_email, action, previous_status, new_status)
    values (current_user_id, current_grant.id, current_user_id, current_grant.email, 'invite_accepted', 'invited', 'active');
  end if;
  return 'active';
end;
$$;

create or replace function public.admin_prepare_invitation(p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := auth.uid();
  normalized_email text := lower(btrim(coalesce(p_email, '')));
  grant_record public.access_grants%rowtype;
  action_name text;
  prior_status text;
begin
  if not private.is_app_admin(actor_id) then raise exception 'Administrator access is required'; end if;
  if char_length(normalized_email) not between 3 and 254 or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'A valid email address is required';
  end if;
  select * into grant_record from public.access_grants where email = normalized_email for update;
  if grant_record.id is null then
    insert into public.access_grants (email, status, created_by, updated_by)
    values (normalized_email, 'invited', actor_id, actor_id) returning * into grant_record;
    action_name := 'invite_created';
  else
    prior_status := grant_record.status;
    if grant_record.status in ('active', 'paused') then raise exception 'This account has already accepted its invitation'; end if;
    if grant_record.status = 'invited' and grant_record.last_invited_at > now() - interval '60 seconds' then
      raise exception 'Wait one minute before resending this invitation';
    end if;
    action_name := case when grant_record.status = 'invited' then 'invite_resent' else 'invite_created' end;
    update public.access_grants set status = 'invited',
      invited_at = case when status = 'revoked' then now() else invited_at end,
      last_invited_at = now(), invite_count = invite_count + 1,
      paused_at = null, revoked_at = null, updated_by = actor_id
    where id = grant_record.id returning * into grant_record;
  end if;
  insert into private.access_audit_log
    (actor_user_id, target_grant_id, target_user_id, target_email, action, previous_status, new_status)
  values (actor_id, grant_record.id, grant_record.user_id, grant_record.email, action_name, prior_status, 'invited');
  return jsonb_build_object('id', grant_record.id, 'email', grant_record.email, 'status', grant_record.status);
end;
$$;

create or replace function public.admin_record_invitation_delivery(p_grant_id uuid, p_succeeded boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := auth.uid(); grant_record public.access_grants%rowtype;
begin
  if not private.is_app_admin(actor_id) then raise exception 'Administrator access is required'; end if;
  select * into grant_record from public.access_grants where id = p_grant_id;
  if grant_record.id is null then raise exception 'Invitation not found'; end if;
  insert into private.access_audit_log
    (actor_user_id, target_grant_id, target_user_id, target_email, action, previous_status, new_status)
  values (actor_id, grant_record.id, grant_record.user_id, grant_record.email,
    case when p_succeeded then 'invite_sent' else 'invite_delivery_failed' end,
    grant_record.status, grant_record.status);
end;
$$;

create or replace function public.admin_set_access_status(p_grant_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := auth.uid(); grant_record public.access_grants%rowtype; action_name text;
begin
  if not private.is_app_admin(actor_id) then raise exception 'Administrator access is required'; end if;
  if p_status not in ('active', 'paused', 'revoked') then raise exception 'Invalid access state'; end if;
  select * into grant_record from public.access_grants where id = p_grant_id for update;
  if grant_record.id is null then raise exception 'Access record not found'; end if;
  if grant_record.user_id is not null and private.is_app_admin(grant_record.user_id) then
    raise exception 'Administrator access cannot be changed here';
  end if;
  if p_status = 'active' and grant_record.user_id is null then raise exception 'An invitation must be accepted before access can be activated'; end if;
  if grant_record.status = p_status then return; end if;
  action_name := case p_status when 'paused' then 'access_paused' when 'revoked' then 'access_revoked' else 'access_resumed' end;
  update public.access_grants set status = p_status,
    accepted_at = case when p_status = 'active' then coalesce(accepted_at, now()) else accepted_at end,
    paused_at = case when p_status = 'paused' then now() else null end,
    revoked_at = case when p_status = 'revoked' then now() else null end,
    updated_by = actor_id where id = grant_record.id;
  insert into private.access_audit_log
    (actor_user_id, target_grant_id, target_user_id, target_email, action, previous_status, new_status)
  values (actor_id, grant_record.id, grant_record.user_id, grant_record.email, action_name, grant_record.status, p_status);
end;
$$;

create or replace function public.admin_list_access_grants()
returns table (id uuid, email text, user_id uuid, status text, invited_at timestamptz,
  accepted_at timestamptz, paused_at timestamptz, revoked_at timestamptz,
  last_invited_at timestamptz, invite_count integer, is_admin boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_app_admin(auth.uid()) then raise exception 'Administrator access is required'; end if;
  return query select grants.id, grants.email, grants.user_id, grants.status, grants.invited_at,
    grants.accepted_at, grants.paused_at, grants.revoked_at, grants.last_invited_at,
    grants.invite_count, private.is_app_admin(grants.user_id)
  from public.access_grants grants order by grants.created_at desc;
end;
$$;

create or replace function public.admin_list_access_audit(p_limit integer default 50)
returns table (id uuid, actor_email text, target_email text, action text,
  previous_status text, new_status text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_app_admin(auth.uid()) then raise exception 'Administrator access is required'; end if;
  return query select log.id, actor.email, log.target_email, log.action,
    log.previous_status, log.new_status, log.created_at
  from private.access_audit_log log left join auth.users actor on actor.id = log.actor_user_id
  order by log.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;

revoke all on function public.get_my_access_context() from public, anon;
revoke all on function public.activate_own_access() from public, anon;
revoke all on function public.admin_prepare_invitation(text) from public, anon;
revoke all on function public.admin_record_invitation_delivery(uuid, boolean) from public, anon;
revoke all on function public.admin_set_access_status(uuid, text) from public, anon;
revoke all on function public.admin_list_access_grants() from public, anon;
revoke all on function public.admin_list_access_audit(integer) from public, anon;
grant execute on function public.get_my_access_context() to authenticated;
grant execute on function public.activate_own_access() to authenticated;
grant execute on function public.admin_prepare_invitation(text) to authenticated;
grant execute on function public.admin_record_invitation_delivery(uuid, boolean) to authenticated;
grant execute on function public.admin_set_access_status(uuid, text) to authenticated;
grant execute on function public.admin_list_access_grants() to authenticated;
grant execute on function public.admin_list_access_audit(integer) to authenticated;
