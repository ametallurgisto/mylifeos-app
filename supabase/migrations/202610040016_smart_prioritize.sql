-- LIFE OS Smart Prioritize decision profiles.
-- Forward-only migration. Derived recommendations stay in application code.

create table public.task_decision_profiles (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  task_id uuid not null,
  urgent boolean,
  important boolean,
  impact smallint check (impact between 1 and 10),
  effort smallint check (effort between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1,
  unique (account_id, task_id),
  unique (account_id, id),
  foreign key (account_id, task_id) references public.tasks(account_id, id) on delete cascade
);

create trigger trg_task_decision_profiles_touch
before update on public.task_decision_profiles
for each row execute function private.touch_record();

create trigger trg_task_decision_profiles_active_access
before insert or update or delete on public.task_decision_profiles
for each row execute function private.enforce_active_user_write();

alter table public.task_decision_profiles enable row level security;

create policy task_decision_profiles_account_access
on public.task_decision_profiles
for all to authenticated
using ((select private.is_account_member(account_id)))
with check ((select private.is_account_member(account_id)));

revoke all on table public.task_decision_profiles from public, anon, authenticated;
grant select, insert, update, delete on table public.task_decision_profiles to authenticated;
