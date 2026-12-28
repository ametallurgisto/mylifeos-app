create or replace function public.save_daily_reflection(
  p_entry_date date,
  p_body text default '',
  p_mood_rating integer default null,
  p_energy_rating integer default null,
  p_win text default '',
  p_challenge text default ''
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_account_id uuid;
  reflection_id uuid;
begin
  select profiles.account_id
    into target_account_id
  from public.profiles
  where profiles.user_id = auth.uid();

  if target_account_id is null then
    raise exception 'Planner profile not found';
  end if;
  if p_entry_date is null or p_entry_date > current_date + 1 or p_entry_date < current_date - 366 then
    raise exception 'Reflection date is outside the allowed range';
  end if;
  if p_mood_rating is not null and p_mood_rating not between 1 and 5 then
    raise exception 'Mood rating must be between 1 and 5';
  end if;
  if p_energy_rating is not null and p_energy_rating not between 1 and 5 then
    raise exception 'Energy rating must be between 1 and 5';
  end if;
  if length(coalesce(p_body, '')) > 10000 or length(coalesce(p_win, '')) > 1000 or length(coalesce(p_challenge, '')) > 1000 then
    raise exception 'Reflection text is too long';
  end if;

  insert into public.journal_entries (
    account_id, entry_date, body, mood_rating, energy_rating, win, challenge, deleted_at
  ) values (
    target_account_id,
    p_entry_date,
    btrim(coalesce(p_body, '')),
    p_mood_rating,
    p_energy_rating,
    nullif(btrim(coalesce(p_win, '')), ''),
    nullif(btrim(coalesce(p_challenge, '')), ''),
    null
  )
  on conflict (account_id, entry_date) do update set
    body = excluded.body,
    mood_rating = excluded.mood_rating,
    energy_rating = excluded.energy_rating,
    win = excluded.win,
    challenge = excluded.challenge,
    deleted_at = null,
    updated_at = timezone('utc'::text, now()),
    version = public.journal_entries.version + 1
  returning id into reflection_id;

  return reflection_id;
end;
$$;

revoke all on function public.save_daily_reflection(date, text, integer, integer, text, text) from public;
grant execute on function public.save_daily_reflection(date, text, integer, integer, text, text) to authenticated;
