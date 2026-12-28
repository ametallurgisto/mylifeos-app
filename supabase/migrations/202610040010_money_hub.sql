create or replace function public.create_money_transaction(
  p_occurred_on date,
  p_direction text,
  p_amount numeric,
  p_currency text default 'USD',
  p_category text default '',
  p_merchant text default '',
  p_note text default '',
  p_budget_id uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_account_id uuid;
  transaction_id uuid;
begin
  select profiles.account_id into target_account_id from public.profiles where profiles.user_id = auth.uid();
  if target_account_id is null then raise exception 'Planner profile not found'; end if;
  if p_occurred_on is null or p_occurred_on > current_date + 1 or p_occurred_on < current_date - 3660 then raise exception 'Transaction date is outside the allowed range'; end if;
  if p_direction not in ('income', 'expense') then raise exception 'Invalid transaction direction'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 999999999999.99 then raise exception 'Invalid transaction amount'; end if;
  if p_currency !~ '^[A-Z]{3}$' then raise exception 'Currency must use a three-letter code'; end if;
  if length(coalesce(p_category, '')) > 80 or length(coalesce(p_merchant, '')) > 180 or length(coalesce(p_note, '')) > 1000 then raise exception 'Transaction text is too long'; end if;
  if p_budget_id is not null and not exists (select 1 from public.budgets where account_id = target_account_id and id = p_budget_id and deleted_at is null) then raise exception 'Budget not found'; end if;

  insert into public.transactions (account_id, budget_id, occurred_on, direction, amount, currency, category, merchant, note)
  values (target_account_id, p_budget_id, p_occurred_on, p_direction, p_amount, p_currency, nullif(btrim(coalesce(p_category, '')), ''), nullif(btrim(coalesce(p_merchant, '')), ''), nullif(btrim(coalesce(p_note, '')), ''))
  returning id into transaction_id;
  return transaction_id;
end;
$$;

create or replace function public.create_money_budget(
  p_name text,
  p_category text,
  p_amount numeric,
  p_currency text,
  p_period_start date,
  p_period_end date
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_account_id uuid;
  budget_id uuid;
begin
  select profiles.account_id into target_account_id from public.profiles where profiles.user_id = auth.uid();
  if target_account_id is null then raise exception 'Planner profile not found'; end if;
  if length(btrim(coalesce(p_name, ''))) not between 1 and 180 or length(btrim(coalesce(p_category, ''))) not between 1 and 80 then raise exception 'Budget name and category are required'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 999999999999.99 then raise exception 'Invalid budget amount'; end if;
  if p_currency !~ '^[A-Z]{3}$' then raise exception 'Currency must use a three-letter code'; end if;
  if p_period_start is null or p_period_end is null or p_period_end < p_period_start or p_period_end > p_period_start + 366 then raise exception 'Invalid budget period'; end if;

  insert into public.budgets (account_id, name, category, period_start, period_end, amount, currency)
  values (target_account_id, btrim(p_name), btrim(p_category), p_period_start, p_period_end, p_amount, p_currency)
  returning id into budget_id;
  return budget_id;
end;
$$;

create or replace function public.create_money_subscription(
  p_name text,
  p_amount numeric,
  p_currency text,
  p_cadence text,
  p_next_renewal_on date default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_account_id uuid;
  subscription_id uuid;
begin
  select profiles.account_id into target_account_id from public.profiles where profiles.user_id = auth.uid();
  if target_account_id is null then raise exception 'Planner profile not found'; end if;
  if length(btrim(coalesce(p_name, ''))) not between 1 and 180 then raise exception 'Subscription name is required'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 999999999999.99 then raise exception 'Invalid subscription amount'; end if;
  if p_currency !~ '^[A-Z]{3}$' then raise exception 'Currency must use a three-letter code'; end if;
  if p_cadence not in ('weekly', 'monthly', 'quarterly', 'yearly', 'custom') then raise exception 'Invalid subscription cadence'; end if;

  insert into public.subscriptions (account_id, name, amount, currency, cadence, next_renewal_on)
  values (target_account_id, btrim(p_name), p_amount, p_currency, p_cadence, p_next_renewal_on)
  returning id into subscription_id;
  return subscription_id;
end;
$$;

revoke all on function public.create_money_transaction(date, text, numeric, text, text, text, text, uuid) from public;
revoke all on function public.create_money_budget(text, text, numeric, text, date, date) from public;
revoke all on function public.create_money_subscription(text, numeric, text, text, date) from public;
grant execute on function public.create_money_transaction(date, text, numeric, text, text, text, text, uuid) to authenticated;
grant execute on function public.create_money_budget(text, text, numeric, text, date, date) to authenticated;
grant execute on function public.create_money_subscription(text, numeric, text, text, date) to authenticated;
