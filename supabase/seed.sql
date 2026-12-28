-- Optional local demo seed. It never creates an auth user and safely no-ops until one exists.
do $$
declare
  target_account uuid;
begin
  select account_id into target_account
  from public.profiles
  order by created_at
  limit 1;

  if target_account is null then
    raise notice 'No profile exists; create a local auth user before running the demo seed.';
    return;
  end if;

  insert into public.areas (id, account_id, name, color, sort_order)
  values
    ('a0000000-0000-0000-0000-000000000001', target_account, 'Work', '#4e5cb8', 1),
    ('a0000000-0000-0000-0000-000000000002', target_account, 'Personal', '#2d7b72', 2)
  on conflict (id) do nothing;

  insert into public.projects (id, account_id, area_id, title, desired_outcome, status)
  values (
    'b0000000-0000-0000-0000-000000000001', target_account,
    'a0000000-0000-0000-0000-000000000001', 'Launch planner beta',
    'A small group can use the daily loop without coaching', 'active'
  ) on conflict (id) do nothing;

  insert into public.goals (id, account_id, area_id, title, current_value, target_value, unit)
  values (
    'c0000000-0000-0000-0000-000000000001', target_account,
    'a0000000-0000-0000-0000-000000000001', 'Complete beta interviews', 3, 8, 'interviews'
  ) on conflict (id) do nothing;

  insert into public.tasks (id, account_id, area_id, project_id, goal_id, title, next_action, energy_level, estimate_minutes, scheduled_for, priority_rank)
  values
    ('d0000000-0000-0000-0000-000000000001', target_account, 'a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'Send revised proposal', 'Revise the first unresolved section', 'medium', 25, current_date, 1),
    ('d0000000-0000-0000-0000-000000000002', target_account, 'a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', null, 'Outline onboarding walkthrough', 'Draft the five essential screens', 'high', 40, current_date, 2),
    ('d0000000-0000-0000-0000-000000000003', target_account, 'a0000000-0000-0000-0000-000000000002', null, null, 'Buy vegetables and oats', 'Use the saved shopping list', 'low', 15, current_date, 3)
  on conflict (id) do nothing;

  insert into public.task_decision_profiles (id, account_id, task_id, urgent, important, impact, effort)
  values
    ('d1000000-0000-0000-0000-000000000001', target_account, 'd0000000-0000-0000-0000-000000000001', true, true, 9, 3),
    ('d1000000-0000-0000-0000-000000000002', target_account, 'd0000000-0000-0000-0000-000000000002', false, true, 8, 7),
    ('d1000000-0000-0000-0000-000000000003', target_account, 'd0000000-0000-0000-0000-000000000003', false, false, 4, 2)
  on conflict (id) do nothing;

  insert into public.focus_sessions (id, account_id, task_id, task_title, label, planned_seconds, remaining_seconds, focused_seconds, status, end_reason, started_at, completed_at)
  values ('d2000000-0000-0000-0000-000000000001', target_account, 'd0000000-0000-0000-0000-000000000001', 'Send revised proposal', 'Classic focus', 1500, 0, 1500, 'completed', 'timer_elapsed', now() - interval '30 minutes', now() - interval '5 minutes')
  on conflict (id) do nothing;

  insert into public.calendar_events (id,account_id,task_id,title,description,starts_at,ends_at,source,block_type,block_status,timezone)
  values
    ('d3000000-0000-0000-0000-000000000001',target_account,'d0000000-0000-0000-0000-000000000001','Send revised proposal','Open the unresolved section first.',(current_date::timestamp+time '11:00') at time zone (select timezone from public.profiles where account_id=target_account limit 1),(current_date::timestamp+time '11:25') at time zone (select timezone from public.profiles where account_id=target_account limit 1),'time_block','focus','planned',(select timezone from public.profiles where account_id=target_account limit 1)),
    ('d3000000-0000-0000-0000-000000000002',target_account,null,'Transition buffer','Water and a short reset.',(current_date::timestamp+time '11:25') at time zone (select timezone from public.profiles where account_id=target_account limit 1),(current_date::timestamp+time '11:40') at time zone (select timezone from public.profiles where account_id=target_account limit 1),'time_block','buffer','planned',(select timezone from public.profiles where account_id=target_account limit 1))
  on conflict (id) do nothing;

  insert into public.inbox_items (id, account_id, body, kind)
  values
    ('e0000000-0000-0000-0000-000000000001', target_account, 'Ask Kareem about the workshop dates', 'task'),
    ('e0000000-0000-0000-0000-000000000002', target_account, 'Save the article about attention residue', 'note')
  on conflict (id) do nothing;

  insert into public.habits (id, account_id, area_id, title, minimum_version)
  values ('f0000000-0000-0000-0000-000000000001', target_account, 'a0000000-0000-0000-0000-000000000002', 'Morning reset', 'Open Today and choose one clear next step')
  on conflict (id) do nothing;

  insert into public.learning_items (id, account_id, title, item_type, status, progress_value, progress_total)
  values ('11000000-0000-0000-0000-000000000001', target_account, 'Attention and focus course', 'course', 'active', 2, 8)
  on conflict (id) do nothing;

  insert into public.journal_entries (id, account_id, entry_date, body, mood_rating, energy_rating, win)
  values ('12000000-0000-0000-0000-000000000001', target_account, current_date, 'A short daily reflection.', 4, 3, 'Made the next action obvious')
  on conflict (id) do nothing;

  insert into public.budgets (id, account_id, name, category, period_start, period_end, amount, currency)
  values ('13000000-0000-0000-0000-000000000001', target_account, 'Monthly essentials', 'Essentials', date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date, 1200, 'USD')
  on conflict (id) do nothing;

  insert into public.workouts (id, account_id, activity, duration_minutes, effort)
  values ('14000000-0000-0000-0000-000000000001', target_account, 'Walk', 20, 4)
  on conflict (id) do nothing;

  insert into public.shopping_items (id, account_id, name, quantity)
  values ('15000000-0000-0000-0000-000000000001', target_account, 'Vegetables', '1 weekly bundle')
  on conflict (id) do nothing;
end;
$$;
