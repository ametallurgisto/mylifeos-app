-- LIFE OS Daily Journal. Forward-only and backward-compatible with Reflection.
alter table public.journal_entries
  add column if not exists mode text not null default 'guided' check (mode in ('quick', 'guided', 'free')),
  add column if not exists lesson text,
  add column if not exists tomorrow text,
  add column if not exists gratitude text,
  add column if not exists tags text[] not null default '{}';

alter table public.journal_entries
  add constraint journal_lesson_length check (char_length(coalesce(lesson, '')) <= 1500),
  add constraint journal_tomorrow_length check (char_length(coalesce(tomorrow, '')) <= 1500),
  add constraint journal_gratitude_length check (char_length(coalesce(gratitude, '')) <= 1500),
  add constraint journal_tags_count check (cardinality(tags) <= 12);

create or replace function public.save_daily_journal(
  p_entry_date date,
  p_mode text default 'quick',
  p_body text default '',
  p_mood_rating integer default null,
  p_energy_rating integer default null,
  p_win text default '',
  p_challenge text default '',
  p_lesson text default '',
  p_tomorrow text default '',
  p_gratitude text default '',
  p_tags text[] default '{}',
  p_expected_version bigint default 0
)
returns table(entry_id uuid, entry_version bigint, entry_updated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare target_account_id uuid; current_record public.journal_entries%rowtype; normalized_tags text[];
begin
  select profiles.account_id into target_account_id from public.profiles
  where profiles.user_id = auth.uid() and private.is_account_member(profiles.account_id);
  if target_account_id is null then raise exception 'Journal is unavailable'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_account_id::text || ':' || p_entry_date::text,20020));
  if p_entry_date is null or p_entry_date > current_date + 1 or p_entry_date < current_date - 3660 then raise exception 'Journal entry is invalid'; end if;
  if p_mode not in ('quick','guided','free') then raise exception 'Journal entry is invalid'; end if;
  if p_mood_rating is not null and p_mood_rating not between 1 and 5 then raise exception 'Journal entry is invalid'; end if;
  if p_energy_rating is not null and p_energy_rating not between 1 and 5 then raise exception 'Journal entry is invalid'; end if;
  if char_length(coalesce(p_body,'')) > 10000 or char_length(coalesce(p_win,'')) > 1000 or char_length(coalesce(p_challenge,'')) > 1000
    or char_length(coalesce(p_lesson,'')) > 1500 or char_length(coalesce(p_tomorrow,'')) > 1500 or char_length(coalesce(p_gratitude,'')) > 1500
  then raise exception 'Journal entry is invalid'; end if;
  select coalesce(array_agg(tag order by tag), '{}') into normalized_tags
  from (select distinct lower(btrim(value)) tag from unnest(coalesce(p_tags,'{}')) value where btrim(value) <> '' and char_length(btrim(value)) <= 40 limit 12) cleaned;

  select * into current_record from public.journal_entries
  where account_id = target_account_id and entry_date = p_entry_date for update;
  if found and current_record.deleted_at is null and current_record.version <> p_expected_version then
    raise exception 'Journal entry changed in another session';
  end if;
  if found then
    update public.journal_entries set mode=p_mode, body=btrim(coalesce(p_body,'')), mood_rating=p_mood_rating, energy_rating=p_energy_rating,
      win=nullif(btrim(coalesce(p_win,'')),''), challenge=nullif(btrim(coalesce(p_challenge,'')),''), lesson=nullif(btrim(coalesce(p_lesson,'')),''),
      tomorrow=nullif(btrim(coalesce(p_tomorrow,'')),''), gratitude=nullif(btrim(coalesce(p_gratitude,'')),''), tags=normalized_tags,
      deleted_at=null, updated_at=timezone('utc',now()), version=current_record.version+1
    where id=current_record.id returning id,version,updated_at into entry_id,entry_version,entry_updated_at;
  else
    if p_expected_version <> 0 then raise exception 'Journal entry changed in another session'; end if;
    insert into public.journal_entries(account_id,entry_date,mode,body,mood_rating,energy_rating,win,challenge,lesson,tomorrow,gratitude,tags)
    values(target_account_id,p_entry_date,p_mode,btrim(coalesce(p_body,'')),p_mood_rating,p_energy_rating,nullif(btrim(coalesce(p_win,'')),''),nullif(btrim(coalesce(p_challenge,'')),''),nullif(btrim(coalesce(p_lesson,'')),''),nullif(btrim(coalesce(p_tomorrow,'')),''),nullif(btrim(coalesce(p_gratitude,'')),''),normalized_tags)
    returning id,version,updated_at into entry_id,entry_version,entry_updated_at;
  end if;
  return next;
end; $$;

create or replace function public.delete_daily_journal(p_entry_date date, p_expected_version bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare target_account_id uuid;
begin
  select profiles.account_id into target_account_id from public.profiles
  where profiles.user_id=auth.uid() and private.is_account_member(profiles.account_id);
  if target_account_id is null then raise exception 'Journal is unavailable'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_account_id::text || ':' || p_entry_date::text,20020));
  delete from public.journal_entries
  where account_id=target_account_id and entry_date=p_entry_date and deleted_at is null and version=p_expected_version;
  if not found then raise exception 'Journal entry changed in another session'; end if;
end; $$;

-- Keep the original Reflection RPC working while routing writes through the hardened contract.
create or replace function public.save_daily_reflection(p_entry_date date,p_body text default '',p_mood_rating integer default null,p_energy_rating integer default null,p_win text default '',p_challenge text default '')
returns uuid language plpgsql security definer set search_path='' as $$
declare current_version bigint; saved_id uuid;
begin
  select coalesce(journal_entries.version,0) into current_version from public.journal_entries join public.profiles on profiles.account_id=journal_entries.account_id
  where profiles.user_id=auth.uid() and journal_entries.entry_date=p_entry_date and journal_entries.deleted_at is null;
  select entry_id into saved_id from public.save_daily_journal(p_entry_date,'guided',p_body,p_mood_rating,p_energy_rating,p_win,p_challenge,'','','','{}',coalesce(current_version,0));
  return saved_id;
end; $$;

revoke all on table public.journal_entries from anon, authenticated;
grant select on table public.journal_entries to authenticated;
revoke all on function public.save_daily_journal(date,text,text,integer,integer,text,text,text,text,text,text[],bigint) from public,anon;
revoke all on function public.delete_daily_journal(date,bigint) from public,anon;
revoke all on function public.save_daily_reflection(date,text,integer,integer,text,text) from public,anon;
grant execute on function public.save_daily_journal(date,text,text,integer,integer,text,text,text,text,text,text[],bigint) to authenticated;
grant execute on function public.delete_daily_journal(date,bigint) to authenticated;
grant execute on function public.save_daily_reflection(date,text,integer,integer,text,text) to authenticated;
