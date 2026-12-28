import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  buildAdminInvitationOptions,
  invitationDirectoryRefreshPath,
  invitationErrorMessage,
} from "../src/domain/invitation.ts";

test("admin invitations use the trusted invite endpoint and return to LIFE OS", () => {
  assert.deepEqual(buildAdminInvitationOptions("https://mylifeosplanner.com/"), {
    redirectTo: "https://mylifeosplanner.com/auth/callback?next=/app",
  });
});

test("admin invitation failures explain configuration and rate limits", () => {
  assert.equal(
    invitationErrorMessage({ code: "unexpected_failure", message: "Supabase secret key is not configured" }),
    "Invitation delivery is not configured. Contact the LIFE OS owner.",
  );
  assert.equal(
    invitationErrorMessage({ code: "over_email_send_rate_limit", message: "rate limit" }),
    "Email sending is temporarily limited. Wait a few minutes, then resend.",
  );
});

test("admin invitation failures remain safe and actionable", () => {
  assert.equal(
    invitationErrorMessage({ code: "email_exists", message: "A user with this email already exists" }),
    "This email already has an account. Restore or resume its access instead.",
  );
  assert.equal(
    invitationErrorMessage({ code: "smtp_error", message: "private provider details" }),
    "The invitation email could not be delivered. Check the email service and try again.",
  );
});

test("only a new invitation refreshes the access directory", () => {
  assert.equal(invitationDirectoryRefreshPath("invite"), "/admin/access");
  assert.equal(invitationDirectoryRefreshPath("resend"), null);
});

test("invitation actions apply the refresh policy to invite and resend", async () => {
  const [actions, control, page] = await Promise.all([
    readFile(new URL("../src/app/admin/access/actions.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/app/admin/access/resend-invitation-control.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/app/admin/access/page.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(actions, /prepareAndSend\(formData\.get\("email"\), \(previousState\.attempt \?\? 0\) \+ 1, "invite"\)/);
  assert.match(actions, /prepareAndSend\(formData\.get\("email"\), \(previousState\.attempt \?\? 0\) \+ 1, "resend"\)/);
  assert.match(actions, /const refreshPath = invitationDirectoryRefreshPath\(operation\)/);
  assert.match(actions, /if \(refreshPath\) revalidatePath\(refreshPath\)/);
  assert.match(control, /operation === "invite" \? inviteUser : resendInvitation/);
  assert.match(page, /label="Invite again" operation="invite"/);
});

test("invitation delivery audit remains durable", async () => {
  const actions = await readFile(new URL("../src/app/admin/access/actions.ts", import.meta.url), "utf8");
  assert.doesNotMatch(actions, /import \{ after \} from "next\/server"/);
  assert.match(actions, /const \{ error: auditError \} = await supabase\.rpc\("admin_record_invitation_delivery"/);
  assert.match(actions, /if \(auditError\)[\s\S]*invitation email was sent, but LIFE OS could not record delivery/);
});

test("admin authorization uses one database-backed access decision", async () => {
  const accessControl = await readFile(new URL("../src/lib/access-control.ts", import.meta.url), "utf8");
  const requireAdmin = accessControl.slice(accessControl.indexOf("export async function requireAdmin"));
  assert.doesNotMatch(requireAdmin, /getClaims\(/);
  assert.match(requireAdmin, /rpc\("get_my_access_context"\)/);
  assert.match(requireAdmin, /context\?\.status === "signed_out"/);
});

test("admin redirects remain outside recoverable mutation errors", async () => {
  const actions = await readFile(new URL("../src/app/admin/access/actions.ts", import.meta.url), "utf8");
  const prepare = actions.slice(actions.indexOf("async function prepareAndSend"), actions.indexOf("export async function inviteUser"));
  assert.ok(prepare.indexOf("const { supabase } = await requireAdmin()") < prepare.indexOf("try {"));
  const statusChange = actions.slice(actions.indexOf("export async function changeAccessStatus"));
  assert.ok(statusChange.indexOf("const { supabase } = await requireAdmin()") < statusChange.indexOf("try {"));
});
