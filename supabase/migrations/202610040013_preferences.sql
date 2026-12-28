-- LIFE OS: atomic profile, planner preference, and email-consent settings.
-- Forward-only migration. Reversal requires a new migration that revokes and drops
-- public.save_preferences, then restores direct notification_rules grants if needed.

create or replace function public.save_preferences(
  p_display_name text,
  p_timezone text,
  p_daily_capacity_minutes integer,
  p_week_starts_on smallint,
  p_guided_mode boolean,
  p_reduced_motion boolean,
  p_email_attention_digest_enabled boolean,
  p_email_attention_digest_frequency text,
  p_email_attention_digest_send_time time without time zone,
  p_quiet_hours_start time without time zone,
  p_quiet_hours_end time without time zone
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  target_account_id uuid;
  normalized_display_name text := trim(coalesce(p_display_name, ''));
  normalized_timezone text := trim(coalesce(p_timezone, ''));
begin
  if current_user_id is null then
    raise exception 'Authentication is required';
  end if;

  if char_length(normalized_display_name) not between 1 and 80 then
    raise exception 'Display name must be between 1 and 80 characters';
  end if;

  if char_length(normalized_timezone) not between 1 and 80
     or not exists (
       select 1
       from pg_catalog.pg_timezone_names timezone_name
       where timezone_name.name = normalized_timezone
     ) then
    raise exception 'Timezone is invalid';
  end if;

  if p_daily_capacity_minutes is null
     or p_daily_capacity_minutes not between 30 and 1440 then
    raise exception 'Daily capacity must be between 30 and 1440 minutes';
  end if;

  if p_week_starts_on is null or p_week_starts_on not between 0 and 6 then
    raise exception 'Week start must be between 0 and 6';
  end if;

  if p_guided_mode is null or p_reduced_motion is null then
    raise exception 'Planner mode preferences are required';
  end if;

  if p_email_attention_digest_enabled is null then
    raise exception 'Email reminder preference is required';
  end if;

  if p_email_attention_digest_frequency is null
     or p_email_attention_digest_frequency not in ('daily', 'weekly') then
    raise exception 'Email reminder frequency must be daily or weekly';
  end if;

  if p_email_attention_digest_send_time is null then
    raise exception 'Email reminder send time is required';
  end if;

  if (p_quiet_hours_start is null) <> (p_quiet_hours_end is null) then
    raise exception 'Quiet hours must include both a start and an end time';
  end if;

  select profile.account_id
  into target_account_id
  from public.profiles profile
  where profile.user_id = current_user_id;

  if target_account_id is null then
    raise exception 'Planner profile not found';
  end if;

  update public.profiles
  set display_name = normalized_display_name,
      timezone = normalized_timezone
  where user_id = current_user_id
    and account_id = target_account_id;

  if not found then
    raise exception 'Planner profile not found';
  end if;

  update public.preferences
  set daily_capacity_minutes = p_daily_capacity_minutes,
      week_starts_on = p_week_starts_on,
      guided_mode = p_guided_mode,
      reduced_motion = p_reduced_motion,
      quiet_hours_start = p_quiet_hours_start,
      quiet_hours_end = p_quiet_hours_end
  where account_id = target_account_id;

  if not found then
    raise exception 'Planner preferences not found';
  end if;

  insert into public.notification_rules (
    account_id,
    channel,
    event_type,
    enabled,
    schedule,
    consented_at,
    archived_at
  )
  values (
    target_account_id,
    'email',
    'attention_digest',
    p_email_attention_digest_enabled,
    pg_catalog.jsonb_build_object(
      'frequency', p_email_attention_digest_frequency,
      'send_time', pg_catalog.to_char(p_email_attention_digest_send_time, 'HH24:MI'),
      'timezone', normalized_timezone,
      'content_mode', 'privacy_safe_summary'
    ),
    case when p_email_attention_digest_enabled then pg_catalog.now() else null end,
    case when p_email_attention_digest_enabled then null else pg_catalog.now() end
  )
  on conflict (account_id, channel, event_type)
  do update
  set enabled = excluded.enabled,
      schedule = excluded.schedule,
      consented_at = case
        when excluded.enabled
             and (
               not public.notification_rules.enabled
               or public.notification_rules.consented_at is null
               or public.notification_rules.archived_at is not null
             )
          then pg_catalog.now()
        else public.notification_rules.consented_at
      end,
      archived_at = case
        when excluded.enabled then null
        when public.notification_rules.enabled
             or public.notification_rules.archived_at is null
          then pg_catalog.now()
        else public.notification_rules.archived_at
      end;
end;
$$;

revoke all on function public.save_preferences(
  text,
  text,
  integer,
  smallint,
  boolean,
  boolean,
  boolean,
  text,
  time without time zone,
  time without time zone,
  time without time zone
) from public, anon;

grant execute on function public.save_preferences(
  text,
  text,
  integer,
  smallint,
  boolean,
  boolean,
  boolean,
  text,
  time without time zone,
  time without time zone,
  time without time zone
) to authenticated;

-- Consent records are changed only through the validated workflow above.
revoke insert, update, delete on public.notification_rules from authenticated;
