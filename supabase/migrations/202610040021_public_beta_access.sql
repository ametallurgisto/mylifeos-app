-- LIFE OS free public beta registration.
-- New identities receive isolated active access while owner pause/revoke controls remain authoritative.

alter table private.access_audit_log
  drop constraint access_audit_log_action_check;

alter table private.access_audit_log
  add constraint access_audit_log_action_check
  check (action in (
    'invite_created', 'invite_resent', 'invite_sent', 'invite_delivery_failed',
    'invite_accepted', 'public_signup', 'access_paused', 'access_resumed', 'access_revoked'
  ));

create or replace function private.bootstrap_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_account_id uuid := pg_catalog.gen_random_uuid();
  normalized_email text := pg_catalog.lower(pg_catalog.btrim(coalesce(new.email, '')));
  requested_name text;
  requested_timezone text;
  requested_locale text;
  matched_grant public.access_grants%rowtype;
  created_public_grant boolean := false;
begin
  if pg_catalog.char_length(normalized_email) not between 3 and 254
    or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'A valid email address is required';
  end if;

  select grant_record.* into matched_grant
  from public.access_grants grant_record
  where grant_record.email = normalized_email
  for update;

  if matched_grant.id is null then
    insert into public.access_grants (email, user_id, status, accepted_at)
    values (normalized_email, new.id, 'active', pg_catalog.now())
    on conflict (email) do nothing
    returning * into matched_grant;

    if matched_grant.id is not null then
      created_public_grant := true;
    else
      select grant_record.* into matched_grant
      from public.access_grants grant_record
      where grant_record.email = normalized_email
      for update;
    end if;
  end if;

  if matched_grant.id is null then
    raise exception 'Account access could not be prepared';
  end if;

  if not created_public_grant then
    if matched_grant.user_id is not null and matched_grant.user_id <> new.id then
      raise exception 'This email is already connected to another account';
    end if;

    if matched_grant.status in ('paused', 'revoked') then
      raise exception 'Account access is not active';
    end if;

    if matched_grant.status = 'active' and matched_grant.user_id is null then
      raise exception 'Active access is missing its account identity';
    end if;

    if matched_grant.status = 'invited' then
      update public.access_grants
      set user_id = new.id,
          updated_by = coalesce(updated_by, created_by)
      where id = matched_grant.id;
    end if;
  else
    insert into private.access_audit_log
      (actor_user_id, target_grant_id, target_user_id, target_email, action, previous_status, new_status)
    values
      (null, matched_grant.id, new.id, normalized_email, 'public_signup', null, 'active');
  end if;

  requested_name := case
    when pg_catalog.jsonb_typeof(new.raw_user_meta_data -> 'display_name') = 'string'
      then new.raw_user_meta_data ->> 'display_name'
    when pg_catalog.jsonb_typeof(new.raw_user_meta_data -> 'full_name') = 'string'
      then new.raw_user_meta_data ->> 'full_name'
    when pg_catalog.jsonb_typeof(new.raw_user_meta_data -> 'name') = 'string'
      then new.raw_user_meta_data ->> 'name'
    else null
  end;
  requested_name := pg_catalog.left(
    nullif(
      pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(requested_name, ''), '[[:cntrl:][:space:]]+', ' ', 'g')),
      ''
    ),
    80
  );

  requested_timezone := case
    when pg_catalog.jsonb_typeof(new.raw_user_meta_data -> 'timezone') = 'string'
      then pg_catalog.left(nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'timezone'), ''), 64)
    else null
  end;
  requested_locale := case
    when pg_catalog.jsonb_typeof(new.raw_user_meta_data -> 'locale') = 'string'
      then pg_catalog.left(nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'locale'), ''), 32)
    else null
  end;

  insert into public.accounts (id, owner_user_id, name)
  values (new_account_id, new.id, coalesce(requested_name || '''s planner', 'My planner'));
  insert into public.account_members (account_id, user_id, role)
  values (new_account_id, new.id, 'owner');
  insert into public.profiles (user_id, account_id, display_name, timezone, locale)
  values (
    new.id,
    new_account_id,
    requested_name,
    coalesce(requested_timezone, 'UTC'),
    coalesce(requested_locale, 'en')
  );
  insert into public.preferences (account_id) values (new_account_id);
  insert into public.enabled_hubs (account_id, hub_key, sort_order) values
    (new_account_id, 'plan', 1), (new_account_id, 'outcomes', 2),
    (new_account_id, 'routines', 3), (new_account_id, 'learning', 4),
    (new_account_id, 'reflection', 5), (new_account_id, 'money', 6),
    (new_account_id, 'health', 7), (new_account_id, 'lifestyle', 8);

  return new;
end;
$$;

revoke all on function private.bootstrap_new_user() from public, anon, authenticated;
