-- LIFE OS privacy controls: account-bound support and self-service deletion.
-- Forward-only migration. Depends on the account bootstrap and RLS foundation.

create table public.support_requests (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (char_length(subject) between 3 and 120),
  message text not null check (char_length(message) between 10 and 5000),
  status text not null default 'new' check (status in ('new', 'in_progress', 'resolved', 'closed')),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, id),
  foreign key (account_id, user_id) references public.account_members(account_id, user_id) on delete cascade
);

create trigger trg_support_requests_touch
before update on public.support_requests
for each row execute function private.touch_record();

alter table public.support_requests enable row level security;

create policy support_requests_self_read
on public.support_requests
for select
to authenticated
using (
  user_id = (select auth.uid())
  and (select private.is_account_member(account_id))
);

revoke all on table public.support_requests from public, anon, authenticated;
grant select on table public.support_requests to authenticated;

create or replace function public.submit_support_request(
  p_subject text,
  p_message text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  current_account_id uuid;
  request_id uuid;
  clean_subject text := trim(coalesce(p_subject, ''));
  clean_message text := trim(coalesce(p_message, ''));
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  if char_length(clean_subject) < 3 or char_length(clean_subject) > 120 then
    raise exception 'Support subject must be between 3 and 120 characters';
  end if;

  if char_length(clean_message) < 10 or char_length(clean_message) > 5000 then
    raise exception 'Support message must be between 10 and 5000 characters';
  end if;

  select profiles.account_id
    into current_account_id
  from public.profiles
  where profiles.user_id = current_user_id;

  if current_account_id is null then
    raise exception 'Planner account not found';
  end if;

  insert into public.support_requests (account_id, user_id, subject, message)
  values (current_account_id, current_user_id, clean_subject, clean_message)
  returning id into request_id;

  return request_id;
end;
$$;

revoke all on function public.submit_support_request(text, text) from public, anon;
grant execute on function public.submit_support_request(text, text) to authenticated;

create or replace function public.delete_own_account()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  owned_account_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  select accounts.id
    into owned_account_id
  from public.accounts
  where accounts.owner_user_id = current_user_id;

  if owned_account_id is null then
    raise exception 'Owned planner account not found';
  end if;

  if exists (
    select 1
    from public.account_members
    where account_members.account_id = owned_account_id
      and account_members.user_id <> current_user_id
  ) then
    raise exception 'Shared accounts require support-assisted deletion';
  end if;

  delete from auth.users
  where auth.users.id = current_user_id;

  if not found then
    raise exception 'Account deletion did not complete';
  end if;

  return true;
end;
$$;

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;
