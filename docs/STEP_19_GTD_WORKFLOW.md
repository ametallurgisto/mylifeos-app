# Step 19: GTD Workflow

The GTD workspace turns Inbox captures into records already used by LIFE OS. It does not create a parallel task system.

## Connected lists

- **Next Actions** are actionable tasks and remain eligible for Today, Week, Smart Prioritize, Time Blocks, and Focus.
- **Waiting For** tasks record who or what has the item and may carry a follow-up date. They are excluded from active planning surfaces.
- **Someday/Maybe** tasks may carry a review date and are excluded from active planning surfaces.
- **Projects** reuse `projects` and always begin with a linked next action when created through GTD processing.
- **Reference** reuses `notes` with `note_kind = 'reference'`.

Next Actions use the seven workbook contexts: Office, Home, Computer, Phone, Errands, Meetings, and Anywhere. A Next Action or newly created Project must include a concrete visible step.

## Security and concurrency

Migration 019 makes Inbox and task mutations RPC-only. `capture_inbox_item` prevents clients from forging lifecycle fields. `process_inbox_gtd` locks the capture, checks its expected version, validates every destination-specific field, and creates the destination record and resolution in one transaction. `set_task_gtd_list` also uses optimistic versions and requires a concrete step when an incubated item becomes a Next Action. Account identity and active invitation state are resolved inside security-definer helpers; all record identifiers are checked against that account.

The legacy `process_inbox_to_task` execute grant and direct Inbox/task mutation grants are revoked. Quick Capture, Today creation, task completion, rescheduling, and GTD placement use validated account-bound functions. Shared task-row locks serialize GTD transitions with Focus and Time Block linking.

## Weekly review and export

`complete_weekly_review_v2` stores the five GTD trust checks as one validated checklist record alongside the existing review. Account export format 6 includes the added task, Inbox, and note fields through the existing account-scoped table export.
