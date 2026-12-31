import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationDirectory = join(projectRoot, "supabase", "migrations");
const migrationFiles = [
  "202610040001_initial_schema.sql",
  "202610040002_security_and_bootstrap.sql",
  "202610040003_onboarding_and_inbox_workflows.sql",
  "202610040004_week_planning.sql",
  "202610040005_weekly_review.sql",
  "202610040006_outcomes_hub.sql",
  "202610040007_routines_hub.sql",
  "202610040008_learning_hub.sql",
  "202610040009_reflection_hub.sql",
  "202610040010_money_hub.sql",
  "202610040011_health_hub.sql",
  "202610040012_lifestyle_hub.sql",
  "202610040013_preferences.sql",
  "202610040014_privacy_and_account_controls.sql",
  "202610040015_owner_access_control.sql",
  "202610040016_smart_prioritize.sql",
  "202610040017_focus_sessions.sql",
  "202610040018_time_blocking.sql",
  "202610040019_gtd_workflow.sql",
  "202610040020_daily_journal.sql",
  "202610040021_public_beta_access.sql",
  "202610040022_capture_api.sql",
  "202610040023_ai_core_v2.sql",
  "202610040024_ios_foundation.sql",
];

const accountScopedTables = [
  "profiles", "preferences", "enabled_hubs", "areas", "inbox_items", "projects",
  "goals", "tasks", "task_occurrences", "calendar_events", "project_milestones",
  "goal_measurements", "habits", "habit_logs", "study_items", "learning_items",
  "notes", "journal_entries", "budgets", "transactions", "subscriptions", "workouts",
  "health_metrics", "health_metric_entries", "shopping_items", "recipes", "watch_items",
  "weekly_reviews", "review_items", "notification_rules", "notification_queue",
  "delivery_attempts", "import_jobs", "import_row_results",
  "support_requests",
  "task_decision_profiles",
  "focus_sessions",
];

const USER_A = "10000000-0000-0000-0000-000000000001";
const USER_B = "20000000-0000-0000-0000-000000000002";
const USER_C = "30000000-0000-0000-0000-000000000003";
const USER_D = "40000000-0000-0000-0000-000000000004";
const privateRestrictedTables = ["capture_tokens", "capture_account_quotas", "capture_receipts", "ai_write_receipts", "ai_activity_log", "mobile_capture_receipts"];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function scalar(db, sql, params = []) {
  const result = await db.query(sql, params);
  return Object.values(result.rows[0] ?? {})[0];
}

async function assertRejected(operation, message) {
  let rejected = false;
  try {
    await operation();
  } catch {
    rejected = true;
  }
  assert(rejected, message);
}

const db = new PGlite();

async function assertSqlState(operation, expectedCode, expectedMessagePart, description) {
  try {
    await operation();
  } catch (error) {
    assert(error.code === expectedCode && error.message.includes(expectedMessagePart),
      `${description}: expected ${expectedCode} ${expectedMessagePart}, received ${error.code}`);
    return error;
  }
  throw new Error(`${description}: operation succeeded unexpectedly`);
}

async function asOwner(userId) {
  await db.exec("reset role; set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
}

async function asService() {
  await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role");
  assert((await scalar(db, "select auth.uid()")) === null, "Service inherited the previous user");
}

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function createToken(label) {
  return (await db.query("select * from public.create_capture_token($1, $2, $3)",
    [label, `los_cap_${hash(label).slice(0, 8)}`, hash(label)])).rows[0];
}

function capture(label, body, key = null) {
  return scalar(db, "select public.capture_inbox_item_for_token($1, $2, $3, $4)",
    [hash(label), body, hash(body.trim()), key === null ? null : hash(key)]);
}

async function verifyCapturePrivileges() {
  for (const table of privateRestrictedTables) {
    const qualified = `private.${table}`;
    assert(await scalar(db, "select relrowsecurity from pg_class where oid = $1::regclass", [qualified]), `No RLS on ${qualified}`);
    assert(await scalar(db, "select not exists (select from pg_policies where schemaname = 'private' and tablename = $1)", [table]),
      `Unexpected policy on ${qualified}`);
    assert(await scalar(db, `select not exists (select from pg_class c, lateral aclexplode(c.relacl) a
      where c.oid = $1::regclass and a.grantee = 0)`, [qualified]), `PUBLIC retains privileges on ${qualified}`);
    for (const role of ["anon", "authenticated"]) {
      assert(!(await scalar(db, "select has_table_privilege($1, $2, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')",
        [role, qualified])), `${role} retains privileges on ${qualified}`);
    }
  }
  const canExecute = (role, signature) => scalar(db, "select has_function_privilege($1, $2, 'EXECUTE')", [role, signature]);
  const serviceRpc = "public.capture_inbox_item_for_token(text,text,text,text)";
  for (const role of ["anon", "authenticated"]) {
    assert(!(await canExecute(role, serviceRpc)), `${role} can call service capture`);
    assert(!(await canExecute(role, "private.capture_owner_account_id()")), `${role} can call owner helper`);
  }
  assert(await canExecute("service_role", serviceRpc), "Service cannot call capture");
  for (const signature of ["capture_inbox_item_v2(text,text,text,text)", "set_routine_reminder_time(uuid,time)",
    "get_mobile_today_snapshot()", "delete_own_account()", "create_capture_token(text,text,text)", "list_capture_tokens()", "revoke_capture_token(uuid)",
    "promote_inbox_item_to_scheduled_task(uuid,bigint,text,text,integer,text,uuid,uuid,date)"]) {
    assert(!(await canExecute("anon", `public.${signature}`)), `anon can execute ${signature}`);
    assert(await canExecute("authenticated", `public.${signature}`), `Owners cannot execute ${signature}`);
  }
  assert(await scalar(db, `select not exists (select from information_schema.columns where table_schema = 'public'
    and table_name = 'inbox_items' and column_name in ('token_hash','dedupe_key','dedupe_key_hash','body_hash'))`),
  "Inbox exposes private capture metadata");
  console.log("PASS private capture tables deny client access and capture RPC grants match their roles");
}

async function verifyCaptureTokens(accountB) {
  await asOwner(USER_A);
  await assertSqlState(() => createToken("  "), "22023", "invalid_token", "Empty token label");
  const tokenA = await createToken("Phone A");
  assert(tokenA.label === "Phone A" && !("token_hash" in tokenA), "Token creation leaked or omitted metadata");
  const revoked = await createToken("Old token");
  for (let i = 0; i < 8; i++) await createToken(`Device ${i}`);
  await assertSqlState(() => createToken("Overflow"), "54000", "token_limit_reached", "Eleventh active token");
  await db.query("select public.revoke_capture_token($1)", [revoked.id]);
  await createToken("Replacement");
  const listed = (await db.query("select * from public.list_capture_tokens()")).rows;
  assert(listed.length === 11 && listed.at(-1).id === revoked.id && listed.at(-1).revoked_at &&
    listed.every((row) => !("token_hash" in row)), "Token list did not isolate revoked credentials");

  await asOwner(USER_B);
  const tokenB = await createToken("Phone B");
  const listedB = (await db.query("select * from public.list_capture_tokens()")).rows;
  assert(listedB.length === 1 && listedB[0].id === tokenB.id,
    "User B can see another owner's tokens");
  await assertSqlState(() => db.query("select public.revoke_capture_token($1)", [tokenA.id]),
    "22023", "token_not_found", "Cross-account revocation");
  await db.exec("reset role");
  await db.query("update public.accounts set status = 'suspended' where id = $1", [accountB]);
  await asOwner(USER_B);
  await assertSqlState(() => createToken("Suspended"), "42501", "account_inactive", "Suspended token creation");
  await assertSqlState(() => db.query("select * from public.list_capture_tokens()"), "42501", "account_inactive", "Suspended listing");
  await assertSqlState(() => db.query("select public.revoke_capture_token($1)", [tokenB.id]), "42501", "account_inactive", "Suspended revocation");
  await asService();
  await assertSqlState(() => capture("Phone B", "Blocked"), "42501", "account_inactive", "Suspended capture");
  await db.exec("reset role");
  await db.query("update public.accounts set status = 'active' where id = $1", [accountB]);
  assert(await scalar(db, "select window_started_at is null and window_count = 0 from private.capture_tokens where id = $1", [tokenB.id]),
    "An unsuccessful capture started a quota window");
  console.log("PASS owner token creation, cap, listing, revocation, isolation and suspended account checks");
}

async function verifyCaptures(accountA, accountB) {
  await asService();
  for (const label of ["Unknown", "Old token"]) {
    await assertSqlState(() => capture(label, "Denied"), "28000", "invalid_token", "Unknown or revoked token");
  }
  await assertSqlState(() => capture("Unknown", "  "), "22023", "invalid_body", "Blank input before lookup");
  await assertSqlState(() => capture("Phone A", "a".repeat(10001)), "22023", "invalid_body", "Oversized body");
  await assertSqlState(() => db.query("select public.capture_inbox_item_for_token($1,'body',$2,'bad')", [hash("Phone A"), hash("body")]),
    "22023", "invalid_dedupe_key", "Malformed key hash");
  const first = await capture("Phone A", "  Private thought  ", "shared-key");
  assert(!first.duplicate && first.status === "in_inbox" && first.item.body === "Private thought" &&
    first.item.source === "api" && first.item.sourceLabel === "Phone A" && first.item.kind === "capture" &&
    first.rateLimit.remaining === 59 && first.rateLimit.dailyRemaining === 499 && first.timezone === "Africa/Cairo",
  "Incorrect service capture metadata");
  const replay = () => capture("Phone A", "Private thought", "shared-key");
  const duplicate = await replay();
  assert(duplicate.duplicate && duplicate.item.id === first.item.id && duplicate.rateLimit.remaining === 59 &&
    duplicate.rateLimit.dailyRemaining === 499, "Replay charged quota or inserted a second item");
  await assertSqlState(() => capture("Phone A", "Different", "shared-key"), "23505", "idempotency_conflict", "Conflicting replay");
  const second = await capture("Phone B", "Other thought", "shared-key");
  assert(!second.duplicate && second.item.id !== first.item.id && second.item.body === "Other thought" &&
    second.item.sourceLabel === "Phone B" && second.currency === "USD" && second.rateLimit.remaining === 59,
  "Another token reused User A's receipt or quota");
  const toRelease = await capture("Phone B", "Release this", "release-key");

  const promote = (id, version, date) => scalar(db,
    "select id from public.promote_inbox_item_to_scheduled_task($1,$2,'  Plan  ','  Start  ',25,'medium',null,null,$3)",
    [id, version, date]);
  await asOwner(USER_A);
  await assertSqlState(() => promote(second.item.id, second.item.version, null), "P0001", "no longer available", "Foreign inbox promotion");
  await asOwner(USER_B);
  for (const version of [null, second.item.version + 1]) {
    await assertSqlState(() => promote(second.item.id, version, null), "P0001", "changed", "Invalid inbox version");
  }
  const tomorrow = await scalar(db, "select ((clock_timestamp() at time zone 'UTC')::date + 1)::text");
  const web = (await db.query("select * from public.capture_inbox_item('Web thought')")).rows[0];
  for (const [item, date] of [[second.item, null], [web, tomorrow]]) {
    const task = await promote(item.id, item.version, date);
    assert(await scalar(db, `select scheduled_for = coalesce($2::date, (clock_timestamp() at time zone 'UTC')::date)
      and priority_rank = 1 and title = 'Plan' and next_action = 'Start' and gtd_list = 'next_action'
      and status = 'open' and clarified_at is not null from public.tasks where id = $1`, [task, date]), "Wrong scheduled task or rank");
    assert(await scalar(db, `select processed_at is not null and resolution = 'next_action' and resolved_record_id = $2
      and processing_started_at is null and processing_user_id is null from public.inbox_items where id = $1`, [item.id, task]),
    "Promotion did not resolve the inbox item");
  }
  await db.query("select public.process_inbox_gtd($1,$2,'release')", [toRelease.item.id, toRelease.item.version]);
  await asService();
  for (const [original, key, status] of [[second, "shared-key", "processed"], [toRelease, "release-key", "released"]]) {
    const again = await capture("Phone B", original.item.body, key);
    assert(again.duplicate && again.item.id === original.item.id && again.status === status &&
      again.rateLimit.remaining === 58 && again.rateLimit.dailyRemaining === 498, "Replay recreated a resolved item or lost its status");
  }
  console.log("PASS service capture, per-token replay, conflict, Inbox scheduling, processed and released status");

  await db.exec("reset role");
  await db.query("update public.profiles set timezone = 'Invalid/Zone' where user_id = $1", [USER_B]);
  await db.query(`insert into public.subscriptions (account_id, name, amount, currency, cadence, next_renewal_on)
    values ($1,'Subscription',5,'GBP','monthly',current_date + 1)`, [accountB]);
  await asService();
  const fallback = await capture("Phone B", "Check timezone");
  assert(fallback.timezone === "UTC" && fallback.currency === "GBP", "Invalid timezone or subscription fallback failed");
  await db.exec("reset role");
  await db.query("update public.profiles set timezone = 'UTC' where user_id = $1", [USER_B]);
  await db.query(`insert into public.transactions (account_id, occurred_on, direction, amount, currency)
    values ($1,(now() at time zone 'UTC')::date,'expense',5,'EUR')`, [accountB]);
  await asService();
  assert((await capture("Phone B", "Transaction")).currency === "EUR", "Transaction did not take precedence");
  await db.exec("reset role");
  await db.query(`insert into public.budgets (account_id, name, category, amount, currency, period_start, period_end)
    values ($1,'Monthly','General',25,'EGP',current_date - 2,current_date + 2)`, [accountB]);
  await asService();
  assert((await capture("Phone B", "Budget")).currency === "EGP", "Active budget did not take precedence");
  console.log("PASS invalid timezone fallback and planner currency precedence");

  for (let i = 2; i <= 60; i++) {
    const accepted = await capture("Phone A", "Minute quota");
    assert(accepted.rateLimit.remaining === 60 - i, "Unexpected minute quota");
  }
  const minuteError = await assertSqlState(() => capture("Phone A", "Overflow"), "54000", "rate_limited", "61st token write");
  assert(/^[1-9]\d*$/.test(minuteError.detail) && Number(minuteError.detail) <= 60, "Minute retry detail missing");
  assert((await replay()).rateLimit.remaining === 0, "Minute limit prevented replay");
  await db.exec("reset role");
  await db.query("update private.capture_account_quotas set window_count = 499 where account_id = $1", [accountA]);
  await asService();
  const last = await capture("Replacement", "Final write", "final-key");
  assert(last.rateLimit.dailyRemaining === 0, "500th account write failed");
  const dailyError = await assertSqlState(() => capture("Replacement", "Overflow"), "54000", "daily_limit_exceeded", "501st account write");
  assert(/^[1-9]\d*$/.test(dailyError.detail) && Number(dailyError.detail) <= 86400, "Daily retry detail missing");
  const finalReplay = await capture("Replacement", "Final write", "final-key");
  assert(finalReplay.duplicate && finalReplay.rateLimit.remaining === 59 && (await replay()).rateLimit.dailyRemaining === 0,
    "Daily quota failure charged minute quota or did not apply across tokens");
  await db.exec("reset role");
  await db.query("update private.capture_tokens set window_started_at = now() - interval '2 minutes' where token_hash = $1", [hash("Phone A")]);
  await db.query("update private.capture_account_quotas set window_started_at = now() - interval '25 hours' where account_id = $1", [accountA]);
  await asService();
  const expiredReplay = await replay();
  assert(expiredReplay.rateLimit.remaining === 60 && expiredReplay.rateLimit.dailyRemaining === 500, "Stale counters returned on replay");
  const fresh = await capture("Phone A", "New windows");
  assert(fresh.rateLimit.remaining === 59 && fresh.rateLimit.dailyRemaining === 499, "Quota windows failed to reset");
  await db.exec("reset role");
  console.log("PASS minute and account quotas, retry details, rollback, unrestricted replay and window resets");
}

try {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (
      id uuid primary key,
      email text,
      raw_user_meta_data jsonb not null default '{}'::jsonb,
      raw_app_meta_data jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    );
    create or replace function auth.uid()
    returns uuid
    language sql
    stable
    as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
  `);

  for (const migrationFile of migrationFiles) {
    const sql = await readFile(join(migrationDirectory, migrationFile), "utf8");
    await db.exec(sql);
    console.log(`PASS migration executes: ${migrationFile}`);
  }

  await db.query(
    `insert into public.access_grants (email, status)
     values ('one@example.test', 'invited'), ('blocked@example.test', 'revoked')`,
  );

  await assertRejected(
    () => db.query(
      `insert into auth.users (id, email, raw_user_meta_data)
       values ($1, 'blocked@example.test', '{"full_name":"Blocked user"}')`,
      [USER_D],
    ),
    "Public signup reactivated a revoked email",
  );
  assert(Number(await scalar(db, "select count(*) from auth.users where id = $1", [USER_D])) === 0, "Blocked signup retained an auth identity");

  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data, created_at)
     values ($1, 'one@example.test', '{"display_name":"One","timezone":"Africa/Cairo","locale":"en"}', '2026-01-01T00:00:00Z'),
            ($2, 'two@example.test', '{"full_name":"Two Google User","timezone":"UTC","locale":"en"}', '2026-01-02T00:00:00Z')`,
    [USER_A, USER_B],
  );

  assert((await scalar(db, "select status from public.access_grants where user_id = $1", [USER_A])) === "invited", "Pre-approved invitation was marked accepted before sign-in");
  assert((await scalar(db, "select status from public.access_grants where user_id = $1", [USER_B])) === "active", "Public signup did not receive active access");
  assert(Boolean(await scalar(db, "select accepted_at is not null from public.access_grants where user_id = $1", [USER_B])), "Public signup did not record acceptance");
  assert((await scalar(db, "select action from private.access_audit_log where target_user_id = $1", [USER_B])) === "public_signup", "Public signup was not audited");

  await db.query("update public.access_grants set status = 'active', accepted_at = now() where user_id in ($1, $2)", [USER_A, USER_B]);
  await db.query("insert into private.app_admins (user_id, created_by) values ($1, $1)", [USER_A]);

  assert(Number(await scalar(db, "select count(*) from public.accounts")) === 2, "User bootstrap did not create two accounts");
  assert(Number(await scalar(db, "select count(*) from public.enabled_hubs")) === 16, "User bootstrap did not enable eight hubs per account");
  console.log("PASS account bootstrap creates profile, preferences, and eight hubs");
  assert(Number(await scalar(db, "select count(*) from public.access_grants where user_id in ($1, $2) and status = 'active'" , [USER_A, USER_B])) === 2, "Public identities were not given active access grants");
  assert((await scalar(db, "select display_name from public.profiles where user_id = $1", [USER_B])) === "Two Google User", "Google full_name metadata was not used for the profile");
  console.log("PASS invited and public identities receive active isolated access while revoked emails stay blocked");

  const accountA = await scalar(db, "select account_id from public.profiles where user_id = $1", [USER_A]);
  const accountB = await scalar(db, "select account_id from public.profiles where user_id = $1", [USER_B]);
  await db.query(
    "update public.profiles set created_at = case when user_id = $1 then '2026-01-01T00:00:00Z'::timestamptz else '2026-01-02T00:00:00Z'::timestamptz end",
    [USER_A],
  );

  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USER_A]);
  await db.query(
    "select public.complete_onboarding('One', 'Africa/Cairo', 300::integer, 1::smallint, true, false)",
  );
  assert(Boolean(await scalar(db, "select onboarding_completed_at is not null from public.profiles where user_id = $1", [USER_A])), "Onboarding workflow did not complete the profile");
  await db.exec("reset role");
  console.log("PASS onboarding workflow updates profile and preferences transactionally");

  await db.query(
    `select public.save_preferences(
      'Ahmed',
      'Africa/Cairo',
      420::integer,
      0::smallint,
      false,
      true,
      true,
      'weekly',
      '09:30'::time,
      '20:00'::time,
      '08:00'::time
    )`,
  );
  assert((await scalar(db, "select display_name from public.profiles where user_id = $1", [USER_A])) === "Ahmed", "Preferences workflow did not save the display name");
  assert((await scalar(db, "select timezone from public.profiles where user_id = $1", [USER_A])) === "Africa/Cairo", "Preferences workflow did not save the timezone");
  assert(Number(await scalar(db, "select daily_capacity_minutes from public.preferences where account_id = $1", [accountA])) === 420, "Preferences workflow did not save daily capacity");
  assert(Number(await scalar(db, "select week_starts_on from public.preferences where account_id = $1", [accountA])) === 0, "Preferences workflow did not save the week start");
  assert(!(await scalar(db, "select guided_mode from public.preferences where account_id = $1", [accountA])), "Preferences workflow did not save guided mode");
  assert(Boolean(await scalar(db, "select reduced_motion from public.preferences where account_id = $1", [accountA])), "Preferences workflow did not save reduced motion");
  assert((await scalar(db, "select quiet_hours_start::text from public.preferences where account_id = $1", [accountA])) === "20:00:00", "Preferences workflow did not save quiet-hours start");
  assert((await scalar(db, "select quiet_hours_end::text from public.preferences where account_id = $1", [accountA])) === "08:00:00", "Preferences workflow did not save quiet-hours end");
  assert(Boolean(await scalar(db, "select enabled from public.notification_rules where account_id = $1 and channel = 'email' and event_type = 'attention_digest'", [accountA])), "Preferences workflow did not enable the email attention digest");
  assert(Boolean(await scalar(db, "select consented_at is not null and archived_at is null from public.notification_rules where account_id = $1 and channel = 'email' and event_type = 'attention_digest'", [accountA])), "Email opt-in did not record active consent");
  assert((await scalar(db, "select schedule ->> 'frequency' from public.notification_rules where account_id = $1 and channel = 'email' and event_type = 'attention_digest'", [accountA])) === "weekly", "Email digest frequency was not saved");
  assert((await scalar(db, "select schedule ->> 'send_time' from public.notification_rules where account_id = $1 and channel = 'email' and event_type = 'attention_digest'", [accountA])) === "09:30", "Email digest send time was not saved");
  assert((await scalar(db, "select schedule ->> 'content_mode' from public.notification_rules where account_id = $1 and channel = 'email' and event_type = 'attention_digest'", [accountA])) === "privacy_safe_summary", "Email digest was not restricted to privacy-safe content");
  console.log("PASS preferences workflow saves profile, planner settings, quiet hours, and explicit email consent atomically");

  const originalConsent = await scalar(db, "select consented_at from public.notification_rules where account_id = $1 and channel = 'email' and event_type = 'attention_digest'", [accountA]);
  await db.query(
    "select public.save_preferences('Ahmed', 'Africa/Cairo', 420::integer, 0::smallint, false, true, false, 'weekly', '09:30'::time, null::time, null::time)",
  );
  assert(!(await scalar(db, "select enabled from public.notification_rules where account_id = $1 and channel = 'email' and event_type = 'attention_digest'", [accountA])), "Email opt-out did not disable the attention digest");
  assert(Boolean(await scalar(db, "select archived_at is not null from public.notification_rules where account_id = $1 and channel = 'email' and event_type = 'attention_digest'", [accountA])), "Email opt-out did not record revocation");
  assert(String(await scalar(db, "select consented_at from public.notification_rules where account_id = $1 and channel = 'email' and event_type = 'attention_digest'", [accountA])) === String(originalConsent), "Email opt-out erased the prior consent audit timestamp");

  await db.exec("reset role");
  await db.query(
    "update public.notification_rules set consented_at = '2020-01-01T00:00:00Z', archived_at = '2020-01-02T00:00:00Z' where account_id = $1 and channel = 'email' and event_type = 'attention_digest'",
    [accountA],
  );
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USER_A]);
  await db.query(
    "select public.save_preferences('Ahmed', 'Africa/Cairo', 420::integer, 0::smallint, false, true, true, 'daily', '09:00'::time, null::time, null::time)",
  );
  assert(Boolean(await scalar(db, "select consented_at > '2020-01-01T00:00:00Z'::timestamptz and archived_at is null from public.notification_rules where account_id = $1 and channel = 'email' and event_type = 'attention_digest'", [accountA])), "Email re-opt-in did not record fresh consent");
  console.log("PASS email attention digest preserves consent history, records revocation, and requires fresh consent after re-enable");

  const profileBeforeInvalidSave = await db.query("select display_name, timezone from public.profiles where user_id = $1", [USER_A]);
  const preferencesBeforeInvalidSave = await db.query("select daily_capacity_minutes, quiet_hours_start, quiet_hours_end from public.preferences where account_id = $1", [accountA]);
  const consentBeforeInvalidSave = await db.query("select enabled, schedule, consented_at, archived_at from public.notification_rules where account_id = $1 and channel = 'email' and event_type = 'attention_digest'", [accountA]);
  let invalidPreferencesBlocked = false;
  try {
    await db.query(
      "select public.save_preferences('Should roll back', 'Africa/Cairo', 900::integer, 1::smallint, true, false, true, 'monthly', '09:00'::time, '20:00'::time, null::time)",
    );
  } catch {
    invalidPreferencesBlocked = true;
  }
  assert(invalidPreferencesBlocked, "Preferences workflow accepted invalid frequency and unmatched quiet hours");
  const profileAfterInvalidSave = await db.query("select display_name, timezone from public.profiles where user_id = $1", [USER_A]);
  const preferencesAfterInvalidSave = await db.query("select daily_capacity_minutes, quiet_hours_start, quiet_hours_end from public.preferences where account_id = $1", [accountA]);
  const consentAfterInvalidSave = await db.query("select enabled, schedule, consented_at, archived_at from public.notification_rules where account_id = $1 and channel = 'email' and event_type = 'attention_digest'", [accountA]);
  assert(JSON.stringify(profileAfterInvalidSave.rows) === JSON.stringify(profileBeforeInvalidSave.rows), "Invalid preferences partially updated the profile");
  assert(JSON.stringify(preferencesAfterInvalidSave.rows) === JSON.stringify(preferencesBeforeInvalidSave.rows), "Invalid preferences partially updated planner settings");
  assert(JSON.stringify(consentAfterInvalidSave.rows) === JSON.stringify(consentBeforeInvalidSave.rows), "Invalid preferences partially updated email consent");

  let unmatchedQuietHoursBlocked = false;
  try {
    await db.query(
      "select public.save_preferences('Should not save', 'Africa/Cairo', 420::integer, 1::smallint, true, false, true, 'daily', '09:00'::time, '20:00'::time, null::time)",
    );
  } catch {
    unmatchedQuietHoursBlocked = true;
  }
  assert(unmatchedQuietHoursBlocked, "Preferences workflow accepted only one quiet-hours boundary");

  let invalidTimezoneBlocked = false;
  try {
    await db.query(
      "select public.save_preferences('Should not save', 'Not/A_Timezone', 420::integer, 1::smallint, true, false, true, 'daily', '09:00'::time, null::time, null::time)",
    );
  } catch {
    invalidTimezoneBlocked = true;
  }
  assert(invalidTimezoneBlocked, "Preferences workflow accepted an unknown timezone");
  console.log("PASS invalid preferences roll back without partial profile, planner, or consent changes");

  let directConsentWriteBlocked = false;
  try {
    await db.query(
      "insert into public.notification_rules (account_id, channel, event_type, enabled) values ($1, 'email', 'bypass_attempt', false)",
      [accountA],
    );
  } catch {
    directConsentWriteBlocked = true;
  }
  assert(directConsentWriteBlocked, "Authenticated clients can bypass the validated email-consent workflow");
  console.log("PASS authenticated clients cannot bypass the validated consent workflow");

  const supportRequestId = await scalar(
    db,
    "select public.submit_support_request('Export question', 'Please help me understand my downloaded archive.')",
  );
  assert(Boolean(supportRequestId), "Support workflow did not create a request");
  assert(
    Number(await scalar(db, "select count(*) from public.support_requests where id = $1 and account_id = $2 and user_id = $3", [supportRequestId, accountA, USER_A])) === 1,
    "Support workflow did not bind the request to the authenticated account and user",
  );
  let directSupportInsertBlocked = false;
  try {
    await db.query(
      "insert into public.support_requests (account_id, user_id, subject, message) values ($1, $2, 'Bypass', 'This direct insert must be rejected.')",
      [accountA, USER_A],
    );
  } catch {
    directSupportInsertBlocked = true;
  }
  assert(directSupportInsertBlocked, "Authenticated clients can bypass the validated support workflow");
  console.log("PASS support requests are validated, account-bound, and write-protected outside the RPC");

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USER_B]);
  await db.query(
    "select public.save_preferences('Second user', 'UTC', 240::integer, 1::smallint, true, false, false, 'daily', '09:00'::time, null::time, null::time)",
  );
  assert(Number(await scalar(db, "select count(*) from public.profiles where user_id = $1", [USER_A])) === 0, "A second user could read the first user's profile after saving preferences");
  assert((await scalar(db, "select display_name from public.profiles where user_id = $1", [USER_B])) === "Second user", "Preferences workflow did not update the authenticated user's own profile");
  assert(Number(await scalar(db, "select daily_capacity_minutes from public.preferences where account_id = $1", [accountB])) === 240, "Preferences workflow did not update the authenticated user's own planner settings");
  await db.exec("reset role");
  assert((await scalar(db, "select display_name from public.profiles where user_id = $1", [USER_A])) === "Ahmed", "A second user changed the first user's profile through preferences");
  assert(Number(await scalar(db, "select daily_capacity_minutes from public.preferences where account_id = $1", [accountA])) === 420, "A second user changed the first user's planner settings");
  console.log("PASS preferences RPC is isolated to the authenticated account");

  const seedSql = await readFile(join(projectRoot, "supabase", "seed.sql"), "utf8");
  await db.exec(seedSql);
  assert(Number(await scalar(db, "select count(*) from public.tasks where account_id = $1", [accountA])) === 3, "Demo seed did not create three priorities");
  assert(Number(await scalar(db, "select count(*) from public.task_decision_profiles where account_id = $1", [accountA])) === 3, "Demo seed did not create Smart Prioritize cues");
  assert(Number(await scalar(db, "select count(*) from public.focus_sessions where account_id = $1", [accountA])) === 1, "Demo seed did not create Focus Session history");
  assert(Number(await scalar(db, "select count(*) from public.calendar_events where account_id = $1 and source='time_block'", [accountA])) === 2, "Demo seed did not create multiple Time Blocks with nullable external IDs");
  assert(Number(await scalar(db, "select count(*) from public.habits where account_id = $1", [accountA])) === 1, "Demo seed did not cover Routines");
  assert(Number(await scalar(db, "select count(*) from public.journal_entries where account_id = $1", [accountA])) === 1, "Demo seed did not cover Reflection");
  console.log("PASS optional seed covers the daily loop, Focus history, and all hub families");

  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USER_A]);
  await db.query("select public.create_today_task('User A task','Take the first step',25,'medium',null,null)");
  const inboxId = await scalar(db, "select (public.capture_inbox_item('Turn me into a task')).id");
  const inboxVersion = Number(await scalar(db,"select version from public.inbox_items where id=$1",[inboxId]));
  const processedTaskId = await scalar(db,
    "select public.process_inbox_gtd($1,$2,'next_action','Processed task','Start it','computer',20,'low',null,'','','',null,null,'')",
    [inboxId,inboxVersion]);
  assert(Boolean(processedTaskId), "Inbox workflow did not create a task");
  assert(Boolean(await scalar(db, "select processed_at is not null from public.inbox_items where id = $1", [inboxId])), "Inbox workflow did not resolve the source item");
  assert((await scalar(db,"select gtd_list from public.tasks where id=$1",[processedTaskId]))==="next_action","GTD processing did not create a next action");
  await assertRejected(()=>db.query("update public.tasks set gtd_list='someday',scheduled_for=null,priority_rank=null where id=$1",[processedTaskId]),"Authenticated clients can bypass the versioned GTD task workflow");
  const lockingFocus=await scalar(db,"select public.start_focus_session($1,300,'GTD lock check')",[processedTaskId]);
  const lockedTaskVersion=Number(await scalar(db,"select version from public.tasks where id=$1",[processedTaskId]));
  await assertRejected(()=>db.query("select public.set_task_gtd_list($1,$2,'someday',null,'',null,current_date+30,'')",[processedTaskId,lockedTaskVersion]),"GTD moved a task while Focus was active");
  await db.query("select public.finish_focus_session($1,$2)",[lockingFocus.id,Number(lockingFocus.version)]);
  const invalidActionInbox = await scalar(db,"select (public.capture_inbox_item('Needs a visible action')).id");
  const invalidActionVersion = Number(await scalar(db,"select version from public.inbox_items where id=$1",[invalidActionInbox]));
  await assertRejected(()=>db.query("select public.process_inbox_gtd($1,$2,'next_action','Vague action','','office',20,'low',null,'','','',null,null,'')",[invalidActionInbox,invalidActionVersion]),"GTD accepted a Next Action without a visible next step");
  await assertRejected(()=>db.query("select public.process_inbox_gtd($1,$2,'release','','',null,null,null,null,'','','',null,null,'')",[inboxId,inboxVersion]),"GTD processing accepted a stale or already processed capture");
  const waitingInbox=await scalar(db,"select (public.capture_inbox_item('Wait for reply')).id");
  const waitingVersion=Number(await scalar(db,"select version from public.inbox_items where id=$1",[waitingInbox]));
  const waitingTask=await scalar(db,"select public.process_inbox_gtd($1,$2,'waiting_for','Reply from Sam','',null,5,'low',null,'','','Sam',current_date+2,null,'')",[waitingInbox,waitingVersion]);
  assert((await scalar(db,"select gtd_list from public.tasks where id=$1",[waitingTask]))==="waiting_for","GTD did not create Waiting For work");
  await assertRejected(()=>db.query("select public.start_focus_session($1,300,'Blocked waiting focus')",[waitingTask]),"Waiting For work could start Focus");
  await assertRejected(()=>db.query("select public.create_time_block($1,'Blocked waiting block','',date_trunc('minute',now() at time zone 'Africa/Cairo'),25,'focus','Africa/Cairo',true)",[waitingTask]),"Waiting For work could be time blocked");
  const referenceInbox=await scalar(db,"select (public.capture_inbox_item('Useful note')).id");
  const referenceVersion=Number(await scalar(db,"select version from public.inbox_items where id=$1",[referenceInbox]));
  const referenceId=await scalar(db,"select public.process_inbox_gtd($1,$2,'reference','Useful note','',null,null,null,null,'','','',null,null,'Keep this')",[referenceInbox,referenceVersion]);
  assert((await scalar(db,"select note_kind from public.notes where id=$1",[referenceId]))==="reference","GTD reference did not use Notes");
  const directInbox=await scalar(db,"select (public.capture_inbox_item('Cannot bypass workflow')).id");
  await assertRejected(()=>db.query("insert into public.inbox_items(account_id,body,processed_at,resolution) values($1,'Forged lifecycle',now(),'released')",[accountA]),"Authenticated clients can forge Inbox lifecycle state at insert");
  await assertRejected(()=>db.query("update public.inbox_items set processed_at=now() where id=$1",[directInbox]),"Authenticated clients can directly resolve Inbox items");
  const projectId=await scalar(db,"select public.create_project_next_action('GTD verified project','A visible result','Begin the verified project','Open the plan','meetings',15,'medium')");
  assert(Number(await scalar(db,"select count(*) from public.tasks where project_id=$1 and gtd_list='next_action'",[projectId]))===1,"GTD project was created without its first next action");
  const processedVersion=Number(await scalar(db,"select version from public.tasks where id=$1",[processedTaskId]));
  await db.query("select public.set_task_gtd_list($1,$2,'someday',null,'',null,current_date+30,'')",[processedTaskId,processedVersion]);
  assert((await scalar(db,"select gtd_list from public.tasks where id=$1",[processedTaskId]))==="someday","Task did not move to Someday/Maybe");
  await assertRejected(()=>db.query("select public.set_task_gtd_list($1,$2,'next_action','computer','',null,null,'Start it')",[processedTaskId,processedVersion]),"GTD list move accepted a stale task version");
  const somedayVersion=Number(await scalar(db,"select version from public.tasks where id=$1",[processedTaskId]));
  await db.query("select public.set_task_gtd_list($1,$2,'next_action','computer','',null,null,'Start it')",[processedTaskId,somedayVersion]);
  console.log("PASS GTD inbox processing creates next actions, Waiting For items, and Reference notes atomically");
  await db.query(
    "select public.reschedule_task($1, (current_date + 1)::date)",
    [processedTaskId],
  );
  assert(
    Boolean(await scalar(db, "select scheduled_for = current_date + 1 from public.tasks where id = $1", [processedTaskId])),
    "Week planning workflow did not reschedule the task",
  );
  console.log("PASS week planning reschedules tasks within the authenticated account");
  const reviewTaskId = await scalar(db, "select id from public.tasks where title = 'User A task'");
  await db.query(
    "insert into public.task_decision_profiles (account_id, task_id, urgent, important, impact, effort) values ($1, $2, true, true, 9, 2)",
    [accountA, reviewTaskId],
  );
  assert(Number(await scalar(db, "select impact from public.task_decision_profiles where task_id = $1", [reviewTaskId])) === 9, "Smart Prioritize did not save a decision profile");
  await assertRejected(
    () => db.query("update public.task_decision_profiles set impact = 11 where task_id = $1", [reviewTaskId]),
    "Smart Prioritize accepted a rating outside the 1 to 10 boundary",
  );
  console.log("PASS Smart Prioritize saves optional, validated decision inputs");
  const concurrentStarts = await Promise.allSettled([
    db.query("select public.start_focus_session($1, 300, 'Just start')", [reviewTaskId]),
    db.query("select public.start_focus_session($1, 1500, 'Classic focus')", [reviewTaskId]),
  ]);
  assert(concurrentStarts.filter((result) => result.status === "fulfilled").length === 1, "Concurrent Focus starts did not produce exactly one current session");
  const focusSession = (await db.query("select id,version,status from public.focus_sessions where account_id=$1 and status in ('running','paused')", [accountA])).rows[0];
  assert(focusSession?.status === "running", "Focus workflow did not start with the server clock");
  await assertRejected(
    () => db.query("insert into public.focus_sessions (account_id,task_id,task_title,label,planned_seconds,remaining_seconds,focused_seconds,status,end_reason,completed_at) values ($1,$2,'User A task','Bypass',300,0,300,'completed','timer_elapsed',now())", [accountA, reviewTaskId]),
    "Authenticated clients can bypass Focus Session RPCs with direct DML",
  );
  assert(!Boolean(await scalar(db, "select has_table_privilege('authenticated','public.focus_sessions','INSERT,UPDATE,DELETE')")), "Authenticated role retained direct Focus write privileges");
  const pausedFocus = await scalar(db, "select public.pause_focus_session($1,$2)", [focusSession.id, focusSession.version]);
  assert(pausedFocus?.status === "paused", "Focus workflow did not pause");
  await assertRejected(
    () => db.query("select public.resume_focus_session($1,$2)", [focusSession.id, focusSession.version]),
    "A stale cross-tab resume mutated a newer Focus session version",
  );
  const resumedFocus = await scalar(db, "select public.resume_focus_session($1,$2)", [pausedFocus.id, pausedFocus.version]);
  assert(resumedFocus?.status === "running", "Focus workflow did not resume from remaining time");
  const finishedFocus = await scalar(db, "select public.finish_focus_session($1,$2)", [resumedFocus.id, resumedFocus.version]);
  assert(finishedFocus?.status === "completed", "Focus workflow did not finish");
  const repeatedFinish = await scalar(db, "select public.finish_focus_session($1,$2)", [resumedFocus.id, resumedFocus.version]);
  assert(repeatedFinish?.id === finishedFocus.id && repeatedFinish?.version === finishedFocus.version, "Repeated terminal Focus finish was not idempotent");
  assert((await scalar(db, "select status from public.tasks where id = $1", [reviewTaskId])) === "open", "Finishing focus auto-completed its task");
  const stopSession = await scalar(db, "select public.start_focus_session($1,60,'Stop check')", [reviewTaskId]);
  const stoppedFocus = await scalar(db, "select public.interrupt_focus_session($1,$2,'Unexpected call')", [stopSession.id, stopSession.version]);
  assert(stoppedFocus?.status === "interrupted" && stoppedFocus?.end_reason === "interrupted" && Number(stoppedFocus?.interruption_count) === 1, "Stop for now did not create one terminal interruption");
  const repeatedStop = await scalar(db, "select public.interrupt_focus_session($1,$2,'Duplicate click')", [stopSession.id, stopSession.version]);
  assert(Number(repeatedStop?.interruption_count) === 1, "Repeated interruption inflated the interruption count");
  const expiryFocus = await scalar(db, "select public.start_focus_session($1,60,'Expiry check')", [reviewTaskId]);
  await db.exec("reset role");
  await db.query("update public.focus_sessions set ends_at=clock_timestamp()-interval '1 second' where id=$1", [expiryFocus.id]);
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USER_A]);
  const expiredFocus = await scalar(db, "select public.reconcile_focus_session($1,$2)", [expiryFocus.id, Number(expiryFocus.version)+1]);
  assert(expiredFocus?.end_reason === "timer_elapsed" && Number(expiredFocus?.focused_seconds) === 60, "Focus lazy expiry did not preserve actual focused duration");
  assert(Number(await scalar(db, "select count(*) from public.focus_sessions where account_id = $1 and status in ('running','paused')", [accountA])) === 0, "Focus lazy expiry retained a current session");
  console.log("PASS Focus Sessions enforce concurrent start safety, exact versioned mutations, idempotent terminals, actual time, lazy expiry, and separate task completion");
  assert(!Boolean(await scalar(db, "select has_table_privilege('authenticated','public.calendar_events','INSERT,UPDATE,DELETE')")), "Authenticated role retained direct calendar write privileges");
  const timeBlock = await scalar(db, "select public.create_time_block($1,'User A task','Start with one paragraph',current_date::timestamp + time '08:00',25,'focus','Africa/Cairo',false)", [reviewTaskId]);
  assert(timeBlock?.block_status === "planned" && timeBlock?.task_id === reviewTaskId, "Time Blocking did not create a linked block");
  await assertRejected(
    () => db.query("select public.create_time_block(null,'Overlap','',current_date::timestamp + time '08:10',15,'admin','Africa/Cairo',false)"),
    "Time Blocking accepted an unconfirmed overlap",
  );
  const overlappingBlock = await scalar(db, "select public.create_time_block(null,'Intentional overlap','',current_date::timestamp + time '08:10',15,'admin','Africa/Cairo',true)");
  assert(Boolean(overlappingBlock?.id), "Time Blocking did not preserve an explicitly confirmed overlap");
  const movedBlock = await scalar(db, "select public.update_time_block($1,$2,$3,'User A task','Moved gently',current_date::timestamp + time '09:00',50,'focus','Africa/Cairo',false)", [timeBlock.id,timeBlock.version,reviewTaskId]);
  assert(movedBlock?.block_status === "moved" && Number(movedBlock?.version) === Number(timeBlock.version)+1, "Time Blocking did not move with optimistic concurrency");
  await assertRejected(
    () => db.query("select public.set_time_block_status($1,$2,'completed')", [movedBlock.id,timeBlock.version]),
    "A stale Time Blocking mutation changed a newer version",
  );
  const completedBlock = await scalar(db, "select public.set_time_block_status($1,$2,'completed')", [movedBlock.id,movedBlock.version]);
  assert(completedBlock?.block_status === "completed", "Time Blocking did not complete the block");
  assert((await scalar(db, "select status from public.tasks where id=$1", [reviewTaskId])) === "open", "Completing a Time Block auto-completed its task");
  const releasedBlock = await scalar(db, "select public.release_time_block($1,$2)", [completedBlock.id,completedBlock.version]);
  assert(releasedBlock?.block_status === "released" && Boolean(releasedBlock?.released_at), "Time Blocking did not retain released history");
  await assertRejected(
    () => db.query("select public.create_time_block($1,'Wrong timezone','',current_date::timestamp + time '10:00',25,'focus','UTC',false)", [reviewTaskId]),
    "Time Blocking accepted a stale profile timezone",
  );
  const nullTimeBlockChecks = [
    () => db.query("select public.create_time_block(null,'Null duration','',current_date::timestamp+time '10:00',null,'focus','Africa/Cairo',false)"),
    () => db.query("select public.create_time_block(null,'Null type','',current_date::timestamp+time '10:00',25,null,'Africa/Cairo',false)"),
    () => db.query("select public.create_time_block(null,'Null timezone','',current_date::timestamp+time '10:00',25,'focus',null,false)"),
    () => db.query("select public.create_time_block(null,'Null start','',null::timestamp,25,'focus','Africa/Cairo',false)"),
    () => db.query("select public.create_time_block(null,'Null overlap','',current_date::timestamp+time '10:00',25,'focus','Africa/Cairo',null)"),
    () => db.query("select public.update_time_block($1,null,null,'Null version','',current_date::timestamp+time '10:00',25,'focus','Africa/Cairo',false)",[overlappingBlock.id]),
    () => db.query("select public.set_time_block_status($1,null,'completed')",[overlappingBlock.id]),
    () => db.query("select public.set_time_block_status($1,$2,null)",[overlappingBlock.id,overlappingBlock.version]),
  ];
  for (const operation of nullTimeBlockChecks) await assertRejected(operation,"Time Blocking accepted a null required RPC argument");
  await assertRejected(
    () => db.query("select public.create_time_block(null,'Outside loaded week','',(current_date+8)::timestamp+time '10:00',25,'focus','Africa/Cairo',false)"),
    "Time Blocking accepted a date outside the loaded week",
  );
  const concurrentTimeBlocks = await Promise.allSettled([
    db.query("select public.create_time_block(null,'Concurrent A','',current_date::timestamp+time '14:00',25,'focus','Africa/Cairo',false)"),
    db.query("select public.create_time_block(null,'Concurrent B','',current_date::timestamp+time '14:00',25,'focus','Africa/Cairo',false)"),
  ]);
  assert(concurrentTimeBlocks.filter((result)=>result.status==="fulfilled").length===1,"Concurrent Time Block writes bypassed account serialization and overlap validation");
  await db.exec("reset role");
  await assertRejected(
    () => db.query("insert into public.calendar_events(account_id,title,starts_at,ends_at,source) values($1,'Malformed',now(),now()+interval '25 minutes','time_block')",[accountA]),
    "Time Block shape constraint accepted missing lifecycle metadata",
  );
  await assertRejected(
    () => db.query("select private.time_block_start('2026-03-08 02:30'::timestamp,'America/New_York')"),
    "Time Blocking accepted a nonexistent DST wall time",
  );
  await assertRejected(
    () => db.query("select private.time_block_start('2026-11-01 01:30'::timestamp,'America/New_York')"),
    "Time Blocking accepted an ambiguous DST wall time",
  );
  await db.query("insert into public.calendar_events(account_id,title,starts_at,ends_at,source,external_id,deleted_at) values($1,'Deleted external',now(),now()+interval '10 minutes','google','duplicate-after-delete',now())",[accountA]);
  await db.query("insert into public.calendar_events(account_id,title,starts_at,ends_at,source,external_id) values($1,'Active external',now(),now()+interval '10 minutes','google','duplicate-after-delete')",[accountA]);
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)",[USER_A]);
  console.log("PASS Time Blocking enforces serialized RPC-only writes, strict inputs and shape, loaded-week bounds, overlap confirmation, timezone binding, versions, soft release, and separate task completion");
  const reviewId = await scalar(
    db,
    `select public.complete_weekly_review_v2(
      date_trunc('week', current_date)::date,
      'A meaningful win',
      'Keep the next step small',
      array['Protect one important outcome']::text[],
      'Leave room to adjust',
      jsonb_build_array(jsonb_build_object(
        'taskId', $1::text,
        'targetDate', (date_trunc('week', current_date)::date + 7)::text
      )),
      jsonb_build_object('inbox_clarified',true,'waiting_followed_up',true,'someday_reviewed',false,'projects_have_actions',true,'calendar_reviewed',true)
    )`,
    [reviewTaskId],
  );
  assert(Boolean(reviewId), "Weekly review workflow did not create a review");
  assert(Number(await scalar(db, "select count(*) from public.review_items where review_id = $1", [reviewId])) === 5, "Weekly review did not save all guided responses and the GTD trust check");
  const savedGtdChecklist = await scalar(db, "select response::jsonb from public.review_items where review_id = $1 and step_number = 5", [reviewId]);
  assert(savedGtdChecklist?.inbox_clarified === true && savedGtdChecklist?.waiting_followed_up === true && savedGtdChecklist?.someday_reviewed === false && savedGtdChecklist?.projects_have_actions === true && savedGtdChecklist?.calendar_reviewed === true, "Weekly review did not preserve the five GTD trust checks");
  await assertRejected(
    () => db.query(`select public.complete_weekly_review_v2(date_trunc('week', current_date)::date,'','','{}'::text[],'','[]'::jsonb,'{"inbox_clarified":true}'::jsonb)`),
    "Weekly review accepted an incomplete GTD checklist",
  );
  assert(Boolean(await scalar(db, "select scheduled_for = date_trunc('week', current_date)::date + 7 from public.tasks where id = $1", [reviewTaskId])), "Weekly review did not apply the task decision");
  console.log("PASS weekly review v2 saves responses, GTD trust checks, and task decisions atomically");
  const outcomeResult = await db.query(
    `select public.create_outcome(
      'Ship a useful planner beta',
      10::numeric,
      'testers',
      (current_date + 30)::date,
      'Validate the Outcomes hub',
      'Three testers create a linked next action',
      'First guided flow works',
      (current_date + 7)::date
    ) as result`,
  );
  const outcome = outcomeResult.rows[0].result;
  assert(Boolean(outcome?.goalId && outcome?.projectId && outcome?.milestoneId), "Outcome workflow did not create the linked records");
  assert(Boolean(await scalar(db, "select goal_id is not null from public.projects where id = $1", [outcome.projectId])), "Outcome project was not linked to its goal");
  await db.query("select public.set_milestone_completion($1, true)", [outcome.milestoneId]);
  assert(Boolean(await scalar(db, "select completed_at is not null from public.project_milestones where id = $1", [outcome.milestoneId])), "Milestone workflow did not record completion");
  console.log("PASS Outcomes creation links goal, project, and milestone atomically");
  const routineId = await scalar(
    db,
    "select public.create_routine('Morning movement', 'Stretch for two minutes', 'flexible', 3::integer)",
  );
  assert(Boolean(routineId), "Routine workflow did not create a routine");
  await db.query(
    "select public.log_routine($1, current_date, 'minimum', 'Low energy still counts')",
    [routineId],
  );
  assert(
    (await scalar(db, "select outcome from public.habit_logs where habit_id = $1 and logged_on = current_date", [routineId])) === "minimum",
    "Routine workflow did not save the minimum version",
  );
  await db.query(
    "select public.log_routine($1, current_date, 'complete', '')",
    [routineId],
  );
  assert(
    (await scalar(db, "select outcome from public.habit_logs where habit_id = $1 and logged_on = current_date", [routineId])) === "complete",
    "Routine workflow did not update today's check-in idempotently",
  );
  console.log("PASS Routines workflow creates flexible habits and upserts daily check-ins");
  const learningId = await scalar(
    db,
    "select public.create_learning_item('Systems thinking', 'book', 'Test author', 'https://example.com/book', 200::numeric)",
  );
  assert(Boolean(learningId), "Learning workflow did not create a library item");
  await db.query("select public.update_learning_progress($1, 24::numeric, 'active')", [learningId]);
  assert(Number(await scalar(db, "select progress_value from public.learning_items where id = $1", [learningId])) === 24, "Learning workflow did not save progress");
  const learningNoteId = await scalar(db, "select public.add_learning_note($1, 'Make the system easier to resume.')", [learningId]);
  assert(Boolean(learningNoteId), "Learning workflow did not save a takeaway");
  await db.query("select public.update_learning_progress($1, 24::numeric, 'completed')", [learningId]);
  assert(Number(await scalar(db, "select progress_value from public.learning_items where id = $1", [learningId])) === 200, "Learning completion did not close progress at the total");
  console.log("PASS Learning workflow saves resources, progress, completion, and linked takeaways");

  const reflectionId = await scalar(
    db,
    "select public.save_daily_reflection(current_date, 'First note', 3, 2, 'Made progress', 'Too many interruptions')",
  );
  assert(Boolean(reflectionId), "Reflection workflow did not create a daily entry");
  const updatedReflectionId = await scalar(
    db,
    "select public.save_daily_reflection(current_date, 'Updated note', 4, 3, 'Protected focus', 'Late start')",
  );
  assert(updatedReflectionId === reflectionId, "Reflection workflow created a duplicate entry for the same day");
  assert(Number(await scalar(db, "select count(*) from public.journal_entries where entry_date = current_date")) === 1, "Reflection workflow did not preserve one entry per day");
  assert(Number(await scalar(db, "select mood_rating from public.journal_entries where id = $1", [reflectionId])) === 4, "Reflection workflow did not update ratings");
  assert((await scalar(db, "select win from public.journal_entries where id = $1", [reflectionId])) === "Protected focus", "Reflection workflow did not update prompts");
  console.log("PASS Reflection workflow creates and updates one daily check-in");

  const reflectionVersion = Number(await scalar(db, "select version from public.journal_entries where id = $1", [reflectionId]));
  const journalSave = await db.query(
    "select * from public.save_daily_journal(current_date, 'guided', 'A longer note', 4, 3, 'Protected focus', 'Late start', 'Start smaller', 'Prepare the desk', 'Quiet time', array['focus','calm'], $1)",
    [reflectionVersion],
  );
  assert(Number(journalSave.rows[0]?.entry_version) === reflectionVersion + 1, "Daily Journal did not return its next optimistic version");
  assert((await scalar(db, "select lesson from public.journal_entries where id = $1", [reflectionId])) === "Start smaller", "Daily Journal did not save guided prompts");
  assertRejected(
    () => db.query("select * from public.save_daily_journal(current_date, 'quick', 'Stale overwrite', null, null, '', '', '', '', '', '{}', $1)", [reflectionVersion]),
    "Daily Journal accepted a stale optimistic version",
  );
  assert((await scalar(db, "select body from public.journal_entries where id = $1", [reflectionId])) === "A longer note", "A stale Daily Journal save changed the entry");
  await db.query("select public.delete_daily_journal(current_date, $1)", [reflectionVersion + 1]);
  assert(Number(await scalar(db, "select count(*) from public.journal_entries where id = $1", [reflectionId])) === 0, "Daily Journal deletion left an exportable row behind");
  console.log("PASS Daily Journal saves guided fields, rejects stale overwrites, and permanently deletes the versioned entry");

  const budgetId = await scalar(db, "select public.create_money_budget('Food', 'Food', 600::numeric, 'USD', date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date)");
  assert(Boolean(budgetId), "Money workflow did not create a budget guardrail");
  const expenseId = await scalar(db, "select public.create_money_transaction(current_date, 'expense', 84::numeric, 'USD', 'Food', 'Groceries', '', $1)", [budgetId]);
  assert(Boolean(expenseId), "Money workflow did not create an expense");
  const incomeId = await scalar(db, "select public.create_money_transaction(current_date, 'income', 4200::numeric, 'USD', 'Income', 'Monthly income', '', null)");
  assert(Boolean(incomeId), "Money workflow did not create income");
  const subscriptionId = await scalar(db, "select public.create_money_subscription('Cloud storage', 12::numeric, 'USD', 'monthly', current_date + 5)");
  assert(Boolean(subscriptionId), "Money workflow did not create a recurring commitment");
  assert(Number(await scalar(db, "select sum(amount) from public.transactions where direction = 'expense'")) === 84, "Money workflow did not preserve expense totals");
  console.log("PASS Money workflow saves guardrails, transactions, and recurring commitments");

  const healthMetricId = await scalar(db, "select public.create_health_metric('Sleep', 'hours', 'number')");
  assert(Boolean(healthMetricId), "Health workflow did not create a signal");
  const healthEntryId = await scalar(db, "select public.log_health_metric($1, now(), 7.25::numeric, null, null, 'Rested')", [healthMetricId]);
  assert(Boolean(healthEntryId), "Health workflow did not log a numeric signal");
  const booleanMetricId = await scalar(db, "select public.create_health_metric('Headache', '', 'boolean')");
  await db.query("select public.log_health_metric($1, now(), null, null, false, '')", [booleanMetricId]);
  const workoutId = await scalar(db, "select public.log_workout(now(), 'Walk', 30, 3, 'Easy pace')");
  assert(Boolean(workoutId), "Health workflow did not log movement");
  assert(Number(await scalar(db, "select numeric_value from public.health_metric_entries where id = $1", [healthEntryId])) === 7.25, "Health workflow did not preserve the signal value");
  console.log("PASS Health workflow saves signals, typed values, and movement activity");

  const shoppingId = await scalar(db, "select public.create_shopping_item('Rolled oats', '1 pack', 'Pantry')");
  assert(Boolean(shoppingId), "Lifestyle workflow did not create a shopping item");
  await db.query("select public.set_shopping_purchased($1, true)", [shoppingId]);
  assert(Boolean(await scalar(db, "select purchased from public.shopping_items where id = $1", [shoppingId])), "Lifestyle workflow did not update shopping completion");
  const recipeId = await scalar(db, `select public.create_recipe('Quick bowl', '["greens","chickpeas"]'::jsonb, 'Mix and serve.', 'https://example.com/recipe')`);
  assert(Boolean(recipeId), "Lifestyle workflow did not save a recipe");
  const watchId = await scalar(db, "select public.create_watch_item('Perfect Days', 'film', 'For a quiet evening')");
  await db.query("select public.update_watch_status($1, 'watching', 'Started')", [watchId]);
  assert((await scalar(db, "select status from public.watch_items where id = $1", [watchId])) === "watching", "Lifestyle workflow did not update watch status");
  console.log("PASS Lifestyle workflow saves shopping, recipes, and watchlist progress");
  assert(Number(await scalar(db, "select count(*) from public.tasks")) === 7, "User A cannot read their own tasks");

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USER_B]);
  assert(Number(await scalar(db, "select count(*) from public.tasks")) === 0, "RLS exposed another account's task");

  for (const tableName of accountScopedTables) {
    const foreignRows = Number(
      await scalar(db, `select count(*) from public.${tableName} where account_id <> $1`, [accountB]),
    );
    assert(foreignRows === 0, `RLS exposed another account through public.${tableName}`);
  }
  assert(Number(await scalar(db, "select count(*) from public.accounts where id <> $1", [accountB])) === 0, "RLS exposed another account row");
  assert(Number(await scalar(db, "select count(*) from public.account_members where user_id <> $1", [USER_B])) === 0, "RLS exposed another account membership");
  console.log(`PASS second user cannot read foreign rows through any of ${accountScopedTables.length + 2} protected tables`);

  const crossAccountRpcChecks = [
    [
      "process_inbox_gtd",
      () => db.query("select public.process_inbox_gtd($1,$2,'release','','',null,null,null,null,'','','',null,null,'')", [inboxId,inboxVersion]),
    ],
    ["reschedule_task", () => db.query("select public.reschedule_task($1, current_date + 2)", [processedTaskId])],
    ["set_milestone_completion", () => db.query("select public.set_milestone_completion($1, false)", [outcome.milestoneId])],
    ["log_routine", () => db.query("select public.log_routine($1, current_date, 'complete', '')", [routineId])],
    ["update_learning_progress", () => db.query("select public.update_learning_progress($1, 1, 'active')", [learningId])],
    ["add_learning_note", () => db.query("select public.add_learning_note($1, 'Blocked note')", [learningId])],
    [
      "create_money_transaction",
      () => db.query("select public.create_money_transaction(current_date, 'expense', 1, 'USD', '', '', '', $1)", [budgetId]),
    ],
    ["log_health_metric", () => db.query("select public.log_health_metric($1, now(), 1, null, null, '')", [healthMetricId])],
    ["set_shopping_purchased", () => db.query("select public.set_shopping_purchased($1, false)", [shoppingId])],
    ["update_watch_status", () => db.query("select public.update_watch_status($1, 'completed', '')", [watchId])],
    ["start_focus_session", () => db.query("select public.start_focus_session($1, 300, 'Blocked focus')", [reviewTaskId])],
    ["create_time_block", () => db.query("select public.create_time_block($1,'Blocked time','',current_date::timestamp + time '11:00',25,'focus','UTC',false)", [reviewTaskId])],
  ];
  for (const [functionName, operation] of crossAccountRpcChecks) {
    await assertRejected(operation, `${functionName} accepted another account's record identifier`);
  }
  console.log(`PASS all ${crossAccountRpcChecks.length} record-targeting workflows reject cross-account identifiers`);

  let crossAccountWriteBlocked = false;
  try {
    await db.query("insert into public.tasks (account_id, title) values ($1, 'Blocked task')", [accountA]);
  } catch {
    crossAccountWriteBlocked = true;
  }
  assert(crossAccountWriteBlocked, "RLS allowed a cross-account write");
  await assertRejected(
    () => db.query("insert into public.task_decision_profiles (account_id, task_id, urgent) values ($1, $2, true)", [accountA, processedTaskId]),
    "Smart Prioritize allowed a cross-account write",
  );
  console.log("PASS RLS isolates reads and writes between accounts");

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USER_A]);
  await db.query("update public.accounts set name = 'One planner' where id = $1", [accountA]);
  let hardDeleteBlocked = false;
  try {
    await db.query("delete from public.accounts where id = $1", [accountA]);
  } catch {
    hardDeleteBlocked = true;
  }
  assert(hardDeleteBlocked, "Authenticated clients can hard-delete an account");
  console.log("PASS client grants allow profile settings but block hard account deletion");

  await db.exec("reset role");
  const projectB = await scalar(
    db,
    "insert into public.projects (account_id, title) values ($1, 'User B project') returning id",
    [accountB],
  );
  let crossAccountLinkBlocked = false;
  try {
    await db.query(
      "insert into public.tasks (account_id, project_id, title) values ($1, $2, 'Invalid relationship')",
      [accountA, projectB],
    );
  } catch {
    crossAccountLinkBlocked = true;
  }
  assert(crossAccountLinkBlocked, "Composite foreign keys allowed a cross-account relationship");
  console.log("PASS composite foreign keys block cross-account relationships");

  await assertRejected(
    () => db.query(
      "insert into public.task_decision_profiles (account_id, task_id, urgent) values ($1, $2, true)",
      [accountB, processedTaskId],
    ),
    "Privileged access bypassed the Smart Prioritize account-task composite foreign key",
  );
  const cascadeTaskId = await scalar(db, "insert into public.tasks (account_id, title) values ($1, 'Decision cascade check') returning id", [accountA]);
  const cascadeDecisionId = await scalar(
    db,
    "insert into public.task_decision_profiles (account_id, task_id, impact, effort) values ($1, $2, 6, 4) returning id",
    [accountA, cascadeTaskId],
  );
  await db.query("delete from public.tasks where id = $1", [cascadeTaskId]);
  assert(Number(await scalar(db, "select count(*) from public.task_decision_profiles where id = $1", [cascadeDecisionId])) === 0, "Deleting a task retained its Smart Prioritize profile");
  console.log("PASS Smart Prioritize composite ownership survives RLS bypass and task deletion cascades directly");

  await assertRejected(
    () => db.query(
      "insert into public.focus_sessions (account_id,task_id,task_title,label,planned_seconds,remaining_seconds,focused_seconds,status,end_reason,completed_at) values ($1,$2,'Wrong account','History check',300,0,300,'completed','timer_elapsed',now())",
      [accountB, processedTaskId],
    ),
    "Privileged access bypassed the Focus account-task composite foreign key",
  );
  const focusHistoryTaskId = await scalar(db, "insert into public.tasks (account_id, title) values ($1, 'Focus history task') returning id", [accountA]);
  const focusHistoryId = await scalar(
    db,
    "insert into public.focus_sessions (account_id,task_id,task_title,label,planned_seconds,remaining_seconds,focused_seconds,status,end_reason,completed_at) values ($1,$2,'Focus history task','Just start',300,0,300,'completed','timer_elapsed',now()) returning id",
    [accountA, focusHistoryTaskId],
  );
  await db.query("delete from public.tasks where id = $1", [focusHistoryTaskId]);
  assert(Boolean(await scalar(db, "select task_id is null and task_title = 'Focus history task' from public.focus_sessions where id = $1", [focusHistoryId])), "Deleting a task removed or detached its Focus history title");
  console.log("PASS Focus composite ownership survives RLS bypass while task deletion preserves session history");

  const versionBefore = Number(await scalar(db, "select version from public.tasks where account_id = $1", [accountA]));
  await db.query("update public.tasks set title = 'Updated task' where account_id = $1", [accountA]);
  const versionAfter = Number(await scalar(db, "select version from public.tasks where account_id = $1", [accountA]));
  assert(versionAfter === versionBefore + 1, "Optimistic concurrency version did not increment");
  console.log("PASS update trigger increments record version");

  const rlsRows = await db.query(
    `select relname
     from pg_class
     join pg_namespace on pg_namespace.oid = pg_class.relnamespace
     where pg_namespace.nspname = 'public' and pg_class.relrowsecurity`,
  );
  const protectedTables = new Set(rlsRows.rows.map((row) => row.relname));
  for (const tableName of ["accounts", "account_members", ...accountScopedTables]) {
    assert(protectedTables.has(tableName), `RLS is not enabled on public.${tableName}`);
  }
  console.log(`PASS RLS enabled on all ${protectedTables.size} public tables`);

  const policyRows = await db.query(
    `select tablename, cmd, roles::text, coalesce(qual, '') as qual, coalesce(with_check, '') as with_check
     from pg_policies
     where schemaname = 'public'`,
  );
  const policiesByTable = new Map();
  for (const row of policyRows.rows) {
    const rows = policiesByTable.get(row.tablename) ?? [];
    rows.push(row);
    policiesByTable.set(row.tablename, rows);
  }
  for (const tableName of accountScopedTables) {
    const policies = policiesByTable.get(tableName) ?? [];
    assert(policies.length > 0, `No RLS policy exists for public.${tableName}`);
    assert(policies.every((policy) => policy.roles.includes("authenticated")), `public.${tableName} has a policy exposed to an unexpected role`);
    assert(
      policies.some((policy) => {
        const predicate = `${policy.qual} ${policy.with_check}`;
        return predicate.includes("is_account_member") && predicate.includes("account_id");
      }),
      `public.${tableName} does not enforce the account-membership predicate`,
    );
  }

  const operationalTables = ["notification_queue", "delivery_attempts", "import_jobs", "import_row_results"];
  for (const tableName of operationalTables) {
    const policies = policiesByTable.get(tableName) ?? [];
    assert(policies.length === 1 && policies[0].cmd === "SELECT", `public.${tableName} is not read-only through RLS`);
  }

  for (const tableName of ["accounts", "account_members", ...accountScopedTables]) {
    for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
      const allowed = await scalar(
        db,
        "select has_table_privilege('anon', $1, $2)",
        [`public.${tableName}`, privilege],
      );
      assert(!allowed, `anon retains ${privilege} on public.${tableName}`);
    }
  }
  assert(!(await scalar(db, "select has_schema_privilege('authenticated', 'private', 'USAGE')")), "Authenticated users can access the private schema");
  console.log("PASS policy predicates, operational read-only rules, anonymous grants, and private-schema isolation are complete");

  await verifyCapturePrivileges();
  await verifyAiPrivileges();
  await verifyCaptureTokens(accountB);
  await verifyCaptures(accountA, accountB);
  const grantB = await scalar(db, "select id from public.access_grants where user_id = $1", [USER_B]);
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USER_B]);
  const taskB = await scalar(db, "select (public.create_today_task('Pause decision check','Review the decision',25,'medium',null,null)).id");
  const unprofiledTaskB = await scalar(db, "select (public.create_today_task('Paused insert check','Try a blocked action',25,'medium',null,null)).id");
  await db.query("insert into public.task_decision_profiles (account_id, task_id, urgent, important, impact, effort) values ($1, $2, false, true, 7, 5)", [accountB, taskB]);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USER_A]);
  await db.query("select public.admin_set_access_status($1, 'paused')", [grantB]);
  await asService();
  await assertSqlState(() => capture("Phone B", "Paused"), "42501", "account_inactive", "Paused service capture");
  await asOwner(USER_B);
  assert(Number(await scalar(db, "select count(*) from public.profiles where user_id = $1", [USER_B])) === 0, "Paused account retained planner read access");
  assert(Number(await scalar(db, "select count(*) from public.task_decision_profiles where task_id = $1", [taskB])) === 0, "Paused account retained Smart Prioritize read access");
  await assertRejected(
    () => db.query("insert into public.task_decision_profiles (account_id, task_id, impact, effort) values ($1, $2, 8, 4)", [accountB, unprofiledTaskB]),
    "Paused account retained Smart Prioritize write access",
  );
  await assertRejected(
    () => db.query("select public.start_focus_session($1, 300, 'Blocked while paused')", [unprofiledTaskB]),
    "Paused account retained Focus Session workflow access",
  );
  await assertRejected(
    () => db.query("select public.save_preferences('Blocked', 'UTC', 360::integer, 1::smallint, true, false, false, 'daily', '09:00'::time, null::time, null::time)"),
    "Paused account retained security-definer write access",
  );
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USER_A]);
  await db.query("select public.admin_set_access_status($1, 'active')", [grantB]);
  await asService();
  assert((await capture("Phone B", "Resumed")).status === "in_inbox", "Resumed capture failed");
  await asOwner(USER_B);
  assert(Number(await scalar(db, "select count(*) from public.profiles where user_id = $1", [USER_B])) === 1, "Resumed account did not regain planner access");
  console.log("PASS owner pause blocks active sessions at RLS and write-trigger layers, and resume restores access");

  await db.exec("reset role");
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data)
     values ($1, 'delete-me@example.test', '{"display_name":"Delete me","timezone":"UTC","locale":"en"}')`,
    [USER_C],
  );
  const accountC = await scalar(db, "select account_id from public.profiles where user_id = $1", [USER_C]);
  const taskC = await scalar(db, "insert into public.tasks (account_id, title) values ($1, 'Cascading deletion check') returning id", [accountC]);
  const decisionC = await scalar(db, "insert into public.task_decision_profiles (account_id, task_id, urgent, important, impact, effort) values ($1, $2, true, true, 9, 2) returning id", [accountC, taskC]);
  const focusC = await scalar(db, "insert into public.focus_sessions (account_id,task_id,task_title,label,planned_seconds,remaining_seconds,focused_seconds,status,end_reason,completed_at) values ($1,$2,'Cascading deletion check','Just start',300,0,300,'completed','timer_elapsed',now()) returning id", [accountC, taskC]);
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USER_C]);
  await createToken("Phone C");
  await asService();
  await capture("Phone C", "Remove this", "delete-key");
  await verifyAiCore(accountC, taskB);
  await asOwner(USER_C);
  await db.query("select public.capture_inbox_item_v2('Remove me','ios','delete-key')");
  await db.exec("reset role");
  const captureCounts = new Map();
  for (const table of privateRestrictedTables) {
    assert(await scalar(db, `select exists(select from private.${table} where account_id = $1)`, [accountC]), `Missing ${table} fixture`);
    captureCounts.set(table, await scalar(db, `select count(*) from private.${table} where account_id in ($1,$2)`, [accountA, accountB]));
  }
  const signupAudit = await scalar(db, "select id from private.access_audit_log where target_user_id=$1 and action='public_signup'", [USER_C]);
  await asOwner(USER_C);
  assert(Boolean(await scalar(db, "select public.delete_own_account()")), "Self-service deletion did not report success");
  await db.exec("reset role");
  for (const table of privateRestrictedTables) {
    assert(!(await scalar(db, `select exists(select from private.${table} where account_id = $1)`, [accountC])), `Deletion retained ${table}`);
    assert((await scalar(db, `select count(*) from private.${table} where account_id in ($1,$2)`, [accountA, accountB])) === captureCounts.get(table),
      `Deletion affected another owner's ${table}`);
  }
  assert(Number(await scalar(db, "select count(*) from auth.users where id = $1", [USER_C])) === 0, "Self-service deletion retained the auth identity");
  assert(Number(await scalar(db, "select count(*) from public.accounts where id = $1", [accountC])) === 0, "Self-service deletion retained the account");
  assert(Number(await scalar(db, "select count(*) from public.tasks where account_id = $1", [accountC])) === 0, "Self-service deletion retained planner records");
  assert(Number(await scalar(db, "select count(*) from public.task_decision_profiles where id = $1", [decisionC])) === 0, "Self-service deletion retained Smart Prioritize decision data");
  assert(Number(await scalar(db, "select count(*) from public.focus_sessions where id = $1", [focusC])) === 0, "Self-service deletion retained Focus Session data");
  assert(Number(await scalar(db, "select count(*) from auth.users where id in ($1, $2)", [USER_A, USER_B])) === 2, "Self-service deletion affected another identity");
  console.log("PASS self-service deletion removes only the authenticated identity and cascades its planner data");

  assert(await scalar(db, "select not exists(select from public.access_grants where email='delete-me@example.test')"),
    "Deletion retained an active grant");
  assert(await scalar(db, "select target_email='deleted@redacted.invalid' from private.access_audit_log where id=$1", [signupAudit]),
    "Deletion did not redact the signup audit");
  await db.exec("select set_config('request.jwt.claim.sub','',false)");
  await db.query("insert into auth.users(id,email) values ($1,'delete-me@example.test')", [USER_D]);
  const accountD = await scalar(db, "select account_id from public.profiles where user_id=$1", [USER_D]);
  assert(accountD && accountD !== accountC && await scalar(db,
    "select status='active' from public.access_grants where user_id=$1", [USER_D]), "Fresh signup did not get a new active account");
  await verifyMobileFoundation(accountD);
  console.log("Database foundation verification complete.");
} finally {
  await db.close();
}

async function verifyAiPrivileges() {
  const { rows } = await db.query(`select proname,
    has_function_privilege('anon',p.oid,'EXECUTE') as guest,
    has_function_privilege('authenticated',p.oid,'EXECUTE') as owner,
    has_function_privilege('service_role',p.oid,'EXECUTE') as service
    from pg_proc p where pronamespace = 'public'::regnamespace and (proname ~ '^ai_' or
      proname in ('create_ai_token','list_ai_tokens','list_ai_activity','capture_inbox_item_for_token'))`);
  assert(rows.length === 16, "Missing AI RPC or unexpected overload");
  for (const row of rows) {
    const owner = ["create_ai_token", "list_ai_tokens", "list_ai_activity"].includes(row.proname);
    assert(!row.guest && row.owner === owner && row.service !== owner, "Incorrect grants on " + row.proname);
  }
  assert(await scalar(db, `select not exists(select from pg_proc p where pronamespace = 'private'::regnamespace
    and (proname like '%ai_%' or proname in ('safe_owner_timezone','lowest_available_priority_rank'))
    and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE')))`),
  "Client can execute private AI helper");
  for (const scopes of [null, [], [null], ["bogus"], ["plan:read", "plan:read"], [["plan:read"]]]) {
    assert(!(await scalar(db, "select private.valid_ai_scopes($1::text[])", [scopes])), "Accepted malformed scopes");
  }
  console.log("PASS AI service, owner and helper permissions and scope validation");
}

async function verifyAiCore(account, foreignTask) {
  const all = ["inbox:write", "plan:read", "gtd:read", "gtd:write", "schedule:write", "reflect:read", "reflect:write"];
  const create = (label, scopes) => scalar(db, "select id from public.create_ai_token($1,$2,$3,$4)",
    [label, "los_ai_" + hash(label).slice(0, 9), hash(label), scopes]);
  const sql = (query, args = []) => scalar(db, query, args);
  const run = (action, key, params, args = [], token = "Full") =>
    sql(`select public.ai_${action}($1,$2,$3,${params})`, [hash(token), hash(key), hash(JSON.stringify([params, args])), ...args]);
  const get = (action, label = "Full") => sql(`select public.ai_${action}($1)`, [hash(label)]);
  const write = (key, destination, title, scheduledFor = null, token) =>
    run("add_gtd_item", key, "$4,$5,p_scheduled_for=>$6", [destination, title, scheduledFor], token);

  await db.exec("reset role");
  await assertRejected(() => db.query("update private.capture_tokens set scopes = array['plan:read'] where account_id = $1", [account]),
    "V1 token acquired new scopes");
  await db.query("update public.preferences set week_starts_on=0 where account_id=$1", [account]);
  await asOwner(USER_C);
  await assertSqlState(() => create("Invalid", ["bad"]), "22023", "invalid_token_parameters", "Unknown scope");
  const full = await create("Full", all);
  await create("GTD only", ["gtd:write"]);
  await create("Journal only", ["reflect:write"]);
  await assertSqlState(() => sql("select id from public.create_ai_token('Invalid','los_cap_abcdefgh',$1,array['plan:read'])", [hash("Denied")]),
    "22023", "invalid_token_parameters", "V1 prefix escalation");
  await sql("select id from public.create_ai_token('Legacy','los_cap_abcdefgh',$1,array['inbox:write'])", [hash("Legacy")]);
  for (let n = 0; n < 5; n++) await create("Extra" + n, ["plan:read"]);
  await assertSqlState(() => create("Too many", all), "54000", "token_limit_reached", "Mixed cap V2");
  await assertSqlState(() => createToken("Too many V1"), "54000", "token_limit_reached", "Mixed cap V1");
  const list = (await db.query("select * from public.list_ai_tokens()")).rows;
  assert(list.length === 10 && list.every((r) => !("token_hash" in r) && r.token_prefix.length === 16) &&
    list.some((r) => r.label === "Phone C" && r.scopes.join() === "inbox:write"), "Unsafe or incomplete owner list");

  await asService();
  const meta = await get("describe_token");
  assert(meta.scopes.join() === all.join() && meta.timezone === "UTC" && new Date(meta.bookableFrom).getUTCDay() === 0,
    "Wrong token scopes or week");
  await assertSqlState(() => get("get_today_briefing", "Phone C"), "42501", "insufficient_scope", "V1 planner read");
  await assertSqlState(() => get("get_reflections", "Journal only"), "42501", "insufficient_scope", "Write-only journal read");
  await assertSqlState(() => capture("GTD only", "Denied"), "42501", "insufficient_scope", "Missing Inbox write");
  const denied = await assertSqlState(() => write("date", "next_action", "Blocked", meta.today, "GTD only"),
    "42501", "insufficient_scope", "GTD schedule bypass");
  assert(denied.detail === "schedule:write", "Missing scope detail lost");
  await assertSqlState(() => run("complete_task", "foreign", "$4,1,true", [foreignTask]), "P0002", "task_not_found", "Foreign task");
  const first = await write("one", "next_action", "First", null, "GTD only");
  assert(first.scheduledFor === null && !first.inTopThree && !first.title, "GTD implicitly scheduled or leaked title");
  await assertSqlState(() => write("one", "next_action", "Changed", null, "GTD only"),
    "23505", "idempotency_conflict", "Altered replay");
  const schedule = () => run("schedule_task", "schedule", "$4,$5,$6", [first.id, first.version, meta.today]);
  const scheduled = await schedule();
  assert(scheduled.inTopThree && (await schedule()).duplicate, "Schedule replay failed after version change");
  await assertSqlState(() => run("schedule_task", "stale", "$4,$5,$6", [first.id, first.version, meta.today]),
    "40001", "version_conflict", "Stale schedule");
  const second = await write("two", "next_action", "Second", meta.today);
  await write("three", "next_action", "Third", meta.today);
  await run("schedule_task", "remove", "$4,$5", [second.id, second.version]);
  const fourth = await write("four", "next_action", "Fourth", meta.today);
  await write("later", "someday", "One day");
  await run("add_gtd_item", "carried", "'next_action','Carried',p_scheduled_for=>$4::date-1", [meta.today]);
  await run("add_gtd_item", "waiting", "'waiting_for','Reply',p_delegated_to=>'Dentist',p_follow_up_on=>$4", [meta.today]);
  await run("add_gtd_item", "note", "'reference','Note',p_reference_body=>repeat('x',1500)");
  const captured = await capture("Full", "Untrusted external data", "capture-1");
  await capture("Full", "Untrusted external data", "capture-1");
  const inbox = await sql("select public.ai_list_gtd($1,'inbox')", [hash("Full")]);
  assert(inbox.items.some((i) => i.id === captured.item.id && i.source === "api" && i.sourceLabel === "Full"),
    "Missing Inbox attribution");
  const clarify = (destination) => run("clarify_inbox_item", "resolve", "$4,$5,$6,p_project_title=>'Project'",
    [captured.item.id, captured.item.version, destination]);
  await assertSqlState(() => clarify("release"), "22023", "invalid_destination", "Release bypass");
  const resolved = await clarify("project");
  assert(resolved.resolvedId && !resolved.scheduledFor && (await clarify("project")).duplicate, "Clarification replay failed");
  const page = await sql("select public.ai_list_gtd($1,'all',2)", [hash("Full")]);
  assert(page.items.length === 2 && page.nextCursor && page.counts.projects === 1, "Missing GTD page or counts");
  const next = await sql("select public.ai_list_gtd($1,'all',100,$2)", [hash("Full"), page.nextCursor]);
  assert(!next.nextCursor && next.items.every((i) => i.version && !page.items.some((j) => j.id === i.id)), "GTD pagination repeated items");
  const refs = await sql("select public.ai_list_gtd($1,'reference')", [hash("Full")]);
  assert(refs.items[0].preview.length === 1000 && !refs.items[0].body, "Unbounded reference preview");
  console.log("PASS shared token limits, isolation, scope checks, idempotent GTD and keyset pagination");

  const start = meta.bookableFrom + "T23:45:00";
  const block = await run("create_time_block", "create", "$4,p_local_start=>$5", [first.id, start]);
  await assertSqlState(() => run("create_time_block", "overlap", "p_title=>'Overlap',p_local_start=>$4", [start]),
    "P0001", "overlaps", "Block overlap");
  const out = await assertSqlState(() => run("create_time_block", "outside", "p_title=>'Outside',p_local_start=>$4::date+7", [meta.bookableFrom]),
    "22023", "outside_bookable_week", "Block bounds");
  assert(out.detail === meta.bookableFrom + ".." + meta.bookableTo, "Week detail lost");
  const week = await get("get_schedule");
  assert(week.days.length === 7 && week.days.slice(0, 2).every((d) => d.events.some((e) => e.id === block.id)),
    "Cross-midnight block missing");
  const complete = () => run("complete_task", "done", "$4,$5,true", [first.id, scheduled.version]);
  await assertSqlState(complete, "P0001", "active block", "Active block guard");
  const move = () => run("update_time_block", "move", "$4,$5,'move',$6", [block.id, block.version, meta.today + "T10:00:00"]);
  const moved = await move();
  assert(moved.status === "moved" && (await move()).duplicate, "Block move failed");
  await run("update_time_block", "finish", "$4,$5,'set_status',p_status=>'completed'", [moved.id, moved.version]);
  assert((await complete()).status === "completed" && (await complete()).duplicate, "Completion replay failed");

  await db.exec("reset role");
  assert(await sql("select priority_rank from public.tasks where id=$1", [fourth.id]) === 2, "Priority gap was skipped");
  await db.query(`insert into public.focus_sessions(account_id, task_title, label, planned_seconds, remaining_seconds,
    ends_at, last_resumed_at) values($1,'Expired','Timer',300,0,now()-interval '1 minute',now()-interval '6 minutes')`, [account]);
  await asService();
  const today = await get("get_today_briefing");
  assert(today.focus.status === "completed" && today.focus.minutesLeft === 0 && today.carriedOver.length === 1 &&
    today.followUpsDue.length === 1 && today.inboxCount === 1 && !JSON.stringify(today).includes("Untrusted"),
  "Unsafe or incorrect briefing");
  await db.exec("reset role");
  assert(await sql("select exists(select from public.focus_sessions where account_id=$1 and status='running')", [account]),
    "Briefing changed focus state");
  await asService();
  console.log("PASS gap-safe rank, block overlap, local week, active block guard and read-only focus expiry");

  const append = (key, fields, args = []) => run("append_reflection", key, fields, args, "Journal only");
  const initial = await append("initial", "p_body=>'Private text',p_mood_rating=>2,p_tags=>array[' Existing ']");
  const more = () => append("guided", "p_body=>'More',p_win=>'Private win',p_mood_rating=>5,p_energy_rating=>4,p_tags=>array['existing','New']");
  const receipt = await more();
  assert(receipt.id === initial.id && receipt.version > initial.version && receipt.mode === "guided" &&
    !("body" in receipt) && !("tags" in receipt) && !("moodRating" in receipt) && (await more()).duplicate,
  "Unsafe or incorrect reflection receipt");
  const reflection = (await get("get_reflections")).entries[0];
  assert(reflection.body === "Private text\n\nMore" && reflection.moodRating === 2 && reflection.energyRating === 4 &&
    reflection.tags.join() === "existing,new", "Journal merge lost existing content");
  const overflow = await assertSqlState(() => append("overflow", "p_win=>repeat('x',1000)"), "22023", "reflection_overflow", "Append overflow");
  assert(overflow.detail === "win:987", "Remaining character count is wrong");
  await assertSqlState(() => append("tags", "p_tags=>$4", [Array.from({ length: 11 }, (_, i) => "tag" + i)]),
    "22023", "too_many_tags", "Merged tag overflow");
  await db.exec("reset role");
  await db.query("update public.journal_entries set deleted_at=now() where id=$1", [receipt.id]);
  await asService();
  await assertSqlState(() => append("deleted", "p_win=>'No'"), "23505", "reflection_deleted", "Journal resurrection");
  assert((await more()).duplicate && !(await get("get_reflections")).entries.length, "Deleted reflection replay or read failed");
  await db.exec("reset role");
  assert(await sql(`select count(*)=1 from private.ai_activity_log where token_id=$1 and action='capture_inbox_item'`, [full]),
    "Capture replay duplicated activity");
  assert(await sql(`select not exists(select from private.ai_write_receipts where account_id=$1 and response_json::text like '%Private%')`, [account]),
    "Receipt retained journal text");
  await db.query("update private.capture_account_quotas set window_count=500 where account_id=$1", [account]);
  await asService();
  assert((await get("get_today_briefing")).rateLimit.dailyRemaining === 0, "Daily quota blocked reads");
  await assertSqlState(() => write("quota", "someday", "Denied"), "54000", "daily_limit_exceeded", "Daily write quota");
  await db.exec("reset role");
  await db.query("update private.capture_tokens set window_started_at=now(),window_count=60 where id=$1", [full]);
  await asService();
  await assertSqlState(() => get("list_gtd"), "54000", "rate_limited", "Read minute quota");
  assert((await get("describe_token")).label === "Full" && (await complete()).duplicate, "Quota blocked description or replay");
  await asOwner(USER_C);
  const activity = await sql("select public.list_ai_activity(100)");
  assert(activity.changes.length && activity.readSummary.some((r) => r.action === "get_today_briefing" && r.count === 2)
    && !JSON.stringify(activity).includes("Private"), "Activity log leaked journal text or lost reads");
  await db.query("select public.revoke_capture_token($1)", [full]);
  await asService();
  await assertSqlState(complete, "28000", "invalid_token", "Revoked replay");
  await asOwner(USER_B);
  assert(!JSON.stringify(await sql("select public.list_ai_activity()")).includes('"Full"'), "Foreign activity leaked");
  console.log("PASS append-only journal, safe receipts, activity grouping, exhausted quotas and revoked replays");
}

async function verifyMobileFoundation(account) {
  const snapshot = () => scalar(db, "select public.get_mobile_today_snapshot()");
  const mobile = (body, source = "ios", key = "capture-01", label = null) =>
    scalar(db, "select public.capture_inbox_item_v2($1,$2,$3,$4)", [body, source, key, label]);
  await db.exec("set role authenticated");
  await assertSqlState(snapshot, "28000", "Authentication required", "Missing mobile identity");
  await asOwner(USER_D);
  const empty = await snapshot();
  assert(empty.inboxCount === 0 && empty.focus === null && empty.todayReflection === null && !empty.priorities.length,
    "New identity inherited deleted planner data");
  const original = await mobile("  Grocery list  ", "ios", " capture-01 ");
  const replay = await mobile("Grocery list");
  assert(!original.duplicate && original.item.source === "ios" && original.item.sourceLabel === "iPhone" &&
    replay.duplicate && replay.item.id === original.item.id && replay.item.body === "Grocery list" &&
    replay.item.processedAt === null && replay.item.deletedAt === null, "Mobile replay or default label failed");
  await assertSqlState(() => mobile("Changed"), "23505", "idempotency_conflict", "Changed mobile capture");
  assert((await mobile("Ask Siri", "ios", null, " Siri ")).item.sourceLabel === "Siri", "Custom label failed");
  assert((await mobile("Android", "android")).item.sourceLabel === "Android", "Cross-source key leaked");
  assert((await scalar(db, "select public.capture_inbox_item_v2('Web')")).item.sourceLabel === null, "Web label failed");
  await assertSqlState(() => mobile("No", "api"), "22023", "invalid_source", "Mobile source");
  await assertSqlState(() => mobile("   "), "22023", "invalid_body", "Blank body");
  await assertSqlState(() => mobile("No", "ios", "bad\nkey1"), "22023", "invalid_idempotency_key", "Control key");
  await assertSqlState(() => mobile("No", "ios", null, "a".repeat(81)), "22023", "invalid_source_label", "Long label");
  // PostgreSQL rejects the NUL during UTF-8 conversion, before a text RPC can store it.
  await assertSqlState(() => db.query("select public.capture_inbox_item_v2(convert_from(decode('610062','hex'),'UTF8'),'ios')"),
    "22021", "invalid byte sequence", "NUL in mobile body");
  const habit = await scalar(db, "select public.create_routine('Walk','One minute','daily',7)");
  const remind = (time) => scalar(db, "select (public.set_routine_reminder_time($1,$2)).reminder_time::text", [habit, time]);
  assert(await remind("08:30") === "08:30:00" && await remind(null) === null, "Reminder set or clear failed");
  await asOwner(USER_B);
  const other = await mobile("Other account");
  assert(!other.duplicate && other.item.id !== original.item.id, "Mobile key crossed accounts");
  await assertSqlState(() => remind("09:00"), "P0001", "Routine not found", "Foreign reminder");
  await db.exec("reset role");
  assert(await scalar(db, `select idempotency_key_hash=$2 and body_hash=$3 from private.mobile_capture_receipts
    where inbox_item_id=$1`, [original.item.id, hash("capture-01"), hash("Grocery list")]), "Untrimmed or unhashed receipt");
  console.log("PASS mobile validation, scoped replay, hashed receipts and routine reminders");

  await db.query("update public.preferences set week_starts_on=6, daily_capacity_minutes=180 where account_id=$1", [account]);
  await db.query("insert into public.goals(account_id,title) values ($1,'Goal')", [account]);
  await db.query("insert into public.projects(account_id,title) values ($1,'Project')", [account]);
  await db.query("insert into public.inbox_items(account_id,body) select $1, 'Capture '||n from generate_series(1,8) n", [account]);
  const priority = await scalar(db, `insert into public.tasks(account_id,title,scheduled_for,priority_rank,estimate_minutes)
    values ($1,'Linked',current_date,1,55) returning id`, [account]);
  await db.query(`insert into public.tasks(account_id,title,scheduled_for,status) values
    ($1,'Done',current_date,'completed'), ($1,'Open',current_date,'open'), ($1,'Carry',current_date-1,'in_progress')`, [account]);
  await db.query(`insert into public.tasks(account_id,title,gtd_list,delegated_to,waiting_since,follow_up_on)
    values ($1,'Ask','waiting_for','Sam',current_date-1,current_date)`, [account]);
  await db.query(`insert into public.calendar_events(account_id,task_id,title,source,starts_at,ends_at,block_type,block_status,timezone)
    values ($1,$2,'Work','time_block',current_date + time '09:00',current_date + time '09:30','focus','planned','UTC'),
      ($1,null,'Skipped','time_block',current_date + time '10:00',current_date + time '11:00','focus','skipped','UTC')`, [account, priority]);
  await db.query(`insert into public.focus_sessions(account_id,task_id,task_title,label,planned_seconds,remaining_seconds,
    started_at,last_resumed_at,ends_at) values ($1,$2,'Linked','Focus',300,300,now()-interval '6 min',now()-interval '6 min',now()-interval '1 min')`,
  [account, priority]);
  await asOwner(USER_D);
  await remind("07:45");
  await db.query("select public.log_routine($1,current_date,'minimum',null)", [habit]);
  await db.query(`select public.save_daily_reflection(current_date,'secret body',4,3,'secret win','secret challenge')`);
  const data = await snapshot();
  assert(data.priorities.length === 3 && data.priorities[0].id === priority &&
    data.priorities.some((t) => t.status === "completed") && data.carriedOver[0]?.title === "Carry" &&
    data.followUpsDue[0]?.title === "Ask", "Mobile task projection failed");
  assert(data.todayBlocks.length === 1 && data.todayBlocks[0].taskId === priority &&
    data.capacity.planned === 55 && data.capacity.remaining === 125, "Blocks counted skipped or duplicate work");
  assert(data.focus.status === "completed" && data.focus.minutesLeft === 0 &&
    await scalar(db, "select status='running' from public.focus_sessions where id=$1", [data.focus.id]), "Mobile focus mutated or stale");
  assert(data.routinesToday[0]?.todayOutcome === "minimum" && data.routinesToday[0].reminderTime === "07:45:00",
    "Missing mobile routine information");
  assert(data.todayReflection.hasContent && data.todayReflection.energyRating === 3 && data.todayReflection.moodRating === 4 &&
    Object.keys(data.todayReflection).sort().join() === "energyRating,entryDate,hasContent,id,mode,moodRating,updatedAt,version" &&
    !JSON.stringify(data).includes("secret"), "Journal text leaked or metadata lost");
  const signals = data.livingSignals;
  assert(signals.routinesTotal === 1 && signals.routinesDone === 1 && signals.activeGoalsCount === 1 &&
    signals.activeProjectsCount === 1 && signals.waitingCount === 1 && signals.inboxCount === 12 &&
    data.inboxCount === 12 && data.recentInbox.length === 10, "Mobile counts or inbox limit failed");
  assert(data.sources.join() === "life_os" && data.timezone === "UTC" && data.preferences.weekStartsOn === 6 &&
    new Date(data.bookableFrom).getUTCDay() === 6 && data.bookableFrom <= data.today && data.today <= data.bookableTo &&
    Date.parse(data.bookableTo) - Date.parse(data.bookableFrom) === 6 * 86400000, "Mobile local week failed");
  console.log("PASS compact Today, deduplicated capacity, read-only focus expiry, signals and journal privacy");

  await db.exec("reset role");
  await db.query("insert into public.account_members(account_id,user_id,role) values ($1,$2,'member')", [account, USER_B]);
  await asOwner(USER_D);
  await assertSqlState(() => db.query("select public.delete_own_account()"), "P0001",
    "Shared accounts require support-assisted deletion", "Shared planner deletion");
  await db.exec("reset role");
  await db.query("delete from public.account_members where account_id=$1 and user_id=$2", [account, USER_B]);
  for (const status of ["paused", "revoked"]) {
    await db.exec("reset role");
    await db.query("update public.access_grants set status=$1 where user_id=$2", [status, USER_D]);
    await asOwner(USER_D);
    await assertSqlState(snapshot, "42501", "Account access is not active", status + " Today");
    await assertSqlState(() => mobile("Grocery list"), "P0001", "Active authentication", status + " replay");
  }
  assert(await scalar(db, "select public.delete_own_account()"), "Revoked owner could not delete");
  await db.exec("reset role; select set_config('request.jwt.claim.sub','',false)");
  assert(await scalar(db, `select not exists(select from auth.users where id=$1) and not exists(select from public.accounts where id=$2)
    and not exists(select from public.tasks where account_id=$2) and not exists(select from public.habits where account_id=$2)
    and exists(select from public.access_grants where email='delete-me@example.test' and status='revoked' and user_id is null)`,
  [USER_D, account]), "Revoked deletion retained data or removed the ban");
  await assertSqlState(() => db.query("insert into auth.users(id,email) values ($1,'delete-me@example.test')", [USER_C]),
    "P0001", "Account access is not active", "Banned signup after deletion");
  await db.query("insert into auth.users(id,email) values ($1,'paused-delete@example.test')", [USER_C]);
  await db.query("update public.access_grants set status='paused' where user_id=$1", [USER_C]);
  await asOwner(USER_C);
  assert(await scalar(db, "select public.delete_own_account()"), "Paused owner could not delete");
  await db.exec("reset role");
  assert(await scalar(db, "select not exists(select from public.access_grants where email='paused-delete@example.test')"),
    "Paused account deletion retained its grant");
  console.log("PASS shared account guard, active re-registration, paused deletion and revoked ban preservation");
}
