create or replace function public.create_learning_item(
  p_title text,
  p_item_type text,
  p_creator text default '',
  p_url text default '',
  p_progress_total numeric default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_id uuid;
begin
  select profile.account_id into v_account_id from public.profiles profile where profile.user_id = (select auth.uid());
  if v_account_id is null then raise exception 'Planner profile not found'; end if;
  if nullif(btrim(p_title), '') is null or char_length(btrim(p_title)) > 180 then raise exception 'Invalid title'; end if;
  if p_item_type not in ('book', 'course', 'podcast', 'article', 'video', 'other') then raise exception 'Invalid item type'; end if;
  if char_length(coalesce(p_creator, '')) > 180 or char_length(coalesce(p_url, '')) > 2000 then raise exception 'Learning item details are too long'; end if;
  if p_progress_total is not null and p_progress_total <= 0 then raise exception 'Progress total must be positive'; end if;

  insert into public.learning_items (account_id, title, item_type, creator, url, progress_value, progress_total, status)
  values (v_account_id, btrim(p_title), p_item_type, nullif(btrim(coalesce(p_creator, '')), ''), nullif(btrim(coalesce(p_url, '')), ''), 0, p_progress_total, 'saved')
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.update_learning_progress(
  p_learning_item_id uuid,
  p_progress_value numeric,
  p_status text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_total numeric;
begin
  select profile.account_id into v_account_id from public.profiles profile where profile.user_id = (select auth.uid());
  if v_account_id is null then raise exception 'Planner profile not found'; end if;
  if p_status not in ('saved', 'active', 'completed', 'paused') then raise exception 'Invalid learning status'; end if;
  if p_progress_value < 0 then raise exception 'Progress cannot be negative'; end if;

  select progress_total into v_total
  from public.learning_items
  where account_id = v_account_id and id = p_learning_item_id and deleted_at is null
  for update;
  if not found then raise exception 'Learning item not found'; end if;
  if v_total is not null and p_progress_value > v_total then raise exception 'Progress exceeds total'; end if;

  update public.learning_items
  set progress_value = case when p_status = 'completed' and v_total is not null then v_total else p_progress_value end,
      status = p_status,
      started_on = case when p_status in ('active', 'completed') then coalesce(started_on, current_date) else started_on end,
      completed_on = case when p_status = 'completed' then current_date else null end
  where account_id = v_account_id and id = p_learning_item_id;
end;
$$;

create or replace function public.add_learning_note(
  p_learning_item_id uuid,
  p_body text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_item_title text;
  v_id uuid;
begin
  select profile.account_id into v_account_id from public.profiles profile where profile.user_id = (select auth.uid());
  if v_account_id is null then raise exception 'Planner profile not found'; end if;
  if nullif(btrim(p_body), '') is null or char_length(btrim(p_body)) > 5000 then raise exception 'Invalid note'; end if;

  select title into v_item_title
  from public.learning_items
  where account_id = v_account_id and id = p_learning_item_id and deleted_at is null;
  if not found then raise exception 'Learning item not found'; end if;

  insert into public.notes (account_id, learning_item_id, title, body)
  values (v_account_id, p_learning_item_id, left('Takeaway · ' || v_item_title, 180), btrim(p_body))
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.create_learning_item(text, text, text, text, numeric) from public;
revoke all on function public.update_learning_progress(uuid, numeric, text) from public;
revoke all on function public.add_learning_note(uuid, text) from public;
grant execute on function public.create_learning_item(text, text, text, text, numeric) to authenticated;
grant execute on function public.update_learning_progress(uuid, numeric, text) to authenticated;
grant execute on function public.add_learning_note(uuid, text) to authenticated;

