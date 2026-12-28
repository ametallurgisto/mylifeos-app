create or replace function public.create_shopping_item(p_name text, p_quantity text default '', p_category text default 'Other')
returns uuid language plpgsql security invoker set search_path = '' as $$
declare target_account_id uuid; item_id uuid;
begin
  select profiles.account_id into target_account_id from public.profiles where profiles.user_id = auth.uid();
  if target_account_id is null then raise exception 'Planner profile not found'; end if;
  if length(btrim(coalesce(p_name, ''))) not between 1 and 180 or length(coalesce(p_quantity, '')) > 80 or length(coalesce(p_category, '')) > 80 then raise exception 'Invalid shopping item'; end if;
  insert into public.shopping_items (account_id, name, quantity, category)
  values (target_account_id, btrim(p_name), nullif(btrim(coalesce(p_quantity, '')), ''), coalesce(nullif(btrim(coalesce(p_category, '')), ''), 'Other'))
  returning id into item_id;
  return item_id;
end; $$;

create or replace function public.set_shopping_purchased(p_item_id uuid, p_purchased boolean)
returns void language plpgsql security invoker set search_path = '' as $$
declare target_account_id uuid;
begin
  select profiles.account_id into target_account_id from public.profiles where profiles.user_id = auth.uid();
  if target_account_id is null then raise exception 'Planner profile not found'; end if;
  update public.shopping_items set purchased = p_purchased, purchased_at = case when p_purchased then timezone('utc'::text, now()) else null end, updated_at = timezone('utc'::text, now()), version = version + 1
  where account_id = target_account_id and id = p_item_id and deleted_at is null;
  if not found then raise exception 'Shopping item not found'; end if;
end; $$;

create or replace function public.create_recipe(p_title text, p_ingredients jsonb default '[]'::jsonb, p_method text default '', p_source_url text default '')
returns uuid language plpgsql security invoker set search_path = '' as $$
declare target_account_id uuid; recipe_id uuid;
begin
  select profiles.account_id into target_account_id from public.profiles where profiles.user_id = auth.uid();
  if target_account_id is null then raise exception 'Planner profile not found'; end if;
  if length(btrim(coalesce(p_title, ''))) not between 1 and 180 or length(coalesce(p_method, '')) > 10000 or length(coalesce(p_source_url, '')) > 2000 then raise exception 'Invalid recipe'; end if;
  if jsonb_typeof(coalesce(p_ingredients, '[]'::jsonb)) <> 'array' or exists (select 1 from jsonb_array_elements(coalesce(p_ingredients, '[]'::jsonb)) element where jsonb_typeof(element) <> 'string') then raise exception 'Ingredients must be a list of text values'; end if;
  insert into public.recipes (account_id, title, ingredients, method, source_url)
  values (target_account_id, btrim(p_title), coalesce(p_ingredients, '[]'::jsonb), nullif(btrim(coalesce(p_method, '')), ''), nullif(btrim(coalesce(p_source_url, '')), ''))
  returning id into recipe_id;
  return recipe_id;
end; $$;

create or replace function public.create_watch_item(p_title text, p_media_type text default 'film', p_progress_note text default '')
returns uuid language plpgsql security invoker set search_path = '' as $$
declare target_account_id uuid; item_id uuid;
begin
  select profiles.account_id into target_account_id from public.profiles where profiles.user_id = auth.uid();
  if target_account_id is null then raise exception 'Planner profile not found'; end if;
  if length(btrim(coalesce(p_title, ''))) not between 1 and 180 or length(coalesce(p_progress_note, '')) > 500 then raise exception 'Invalid watch item'; end if;
  if p_media_type not in ('film', 'series', 'documentary', 'video', 'other') then raise exception 'Invalid media type'; end if;
  insert into public.watch_items (account_id, title, media_type, status, progress_note)
  values (target_account_id, btrim(p_title), p_media_type, 'saved', nullif(btrim(coalesce(p_progress_note, '')), ''))
  returning id into item_id;
  return item_id;
end; $$;

create or replace function public.update_watch_status(p_item_id uuid, p_status text, p_progress_note text default '')
returns void language plpgsql security invoker set search_path = '' as $$
declare target_account_id uuid;
begin
  select profiles.account_id into target_account_id from public.profiles where profiles.user_id = auth.uid();
  if target_account_id is null then raise exception 'Planner profile not found'; end if;
  if p_status not in ('saved', 'watching', 'completed', 'released') or length(coalesce(p_progress_note, '')) > 500 then raise exception 'Invalid watch update'; end if;
  update public.watch_items set status = p_status, progress_note = nullif(btrim(coalesce(p_progress_note, '')), ''), completed_on = case when p_status = 'completed' then current_date else null end, updated_at = timezone('utc'::text, now()), version = version + 1
  where account_id = target_account_id and id = p_item_id and deleted_at is null;
  if not found then raise exception 'Watch item not found'; end if;
end; $$;

revoke all on function public.create_shopping_item(text, text, text) from public;
revoke all on function public.set_shopping_purchased(uuid, boolean) from public;
revoke all on function public.create_recipe(text, jsonb, text, text) from public;
revoke all on function public.create_watch_item(text, text, text) from public;
revoke all on function public.update_watch_status(uuid, text, text) from public;
grant execute on function public.create_shopping_item(text, text, text) to authenticated;
grant execute on function public.set_shopping_purchased(uuid, boolean) to authenticated;
grant execute on function public.create_recipe(text, jsonb, text, text) to authenticated;
grant execute on function public.create_watch_item(text, text, text) to authenticated;
grant execute on function public.update_watch_status(uuid, text, text) to authenticated;
