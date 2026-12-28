# Phase 6 — Web Application Product Specification

**Product:** The Ultimate Master Planner — temporary working title  
**Status:** Approved direction, ready for UX wireframes and architecture review  
**Version:** 1.0  
**Date:** 3 October 2026  
**Primary delivery:** Responsive web application and installable progressive web app (PWA)

## CAPABILITY

The product gives a single user a responsive, engaging personal operating system that works across phones, tablets, laptops, and desktop computers. The user can capture thoughts quickly, identify what matters now, plan work and life, maintain the approved eight hubs, recover after an absence, and receive optional supportive reminders. The web application preserves the validated spreadsheet logic while adding progressive detail, graphics, animation, automation, and device-appropriate interaction.

## 1. Product intent

The user-visible promise is:

> Capture what is on your mind, see what matters now, and keep work and life moving without maintaining a complicated planning system.

The application is designed for busy adults and explicitly includes people with ADHD or other attention and executive-function challenges. It is an organizational product, not a medical treatment, diagnostic tool, or source of clinical advice.

## 2. Evidence carried forward from Phase 5

The spreadsheet beta validated the core workflow and eight-hub structure. Qualitative testing was mostly positive. Two recurring improvement themes now shape the web application:

1. Some users want more detail.
2. Some users want a more presentable and engaging experience.

These findings produce two fixed product decisions:

- More detail will be available through progressive disclosure, drill-down screens, expandable cards, filters, and contextual drawers. It will not be placed on every default screen.
- Presentation and engagement will be improved primarily in the web and app interfaces through responsive layouts, graphics, motion, and feedback. The spreadsheet will remain the functional prototype and optional lightweight edition.

The current feedback is qualitative. It does not yet establish retention, willingness to pay, or the relative importance of individual hubs.

## 3. Fixed constraints and invariants

### 3.1 Product architecture

- The approved eight-hub architecture remains the top-level content model.
- Home, Capture, Inbox, Today, Week, Focus, and Review remain global workflow surfaces rather than additional hubs.
- Every record has one canonical source of truth. Summary cards and dashboards read from canonical records.
- Hiding a hub never deletes its records.
- The default daily path remains small: `Today → Capture → Focus → Review`.
- The user may access deeper records without being required to see them during daily planning.

### 3.2 Neurodivergent-supportive behavior

- Daily priorities are limited to three by default.
- The system provides a low-energy view and minimum-version actions.
- Missing days do not create failure labels, broken-streak punishment, or mandatory backlog processing.
- The user can choose `Start fresh from now`; deferred backlog remains available for review.
- Alerts are consolidated into one attention panel.
- Reminders are opt-in, pausable, and governed by quiet hours.
- Motion is restrained and a reduced-motion preference is honored.
- Important meaning is never communicated by color alone.

### 3.3 Platform strategy

- Build one responsive web codebase first.
- Deliver installable PWA behavior before considering separate native iOS and Android applications.
- Support current major browsers on iOS, iPadOS, Android, Windows, and macOS.
- Native applications remain a later decision based on usage and platform limitations.
- The application must remain fully usable without notification permission.

### 3.4 Data and migration

- The Phase 2 canonical schemas are the starting domain model.
- Every user-owned record is scoped to one account.
- Stable IDs replace display-text relationships in the web application.
- Import from the spreadsheet must be possible through a controlled migration process.
- Two-way live synchronization with Google Sheets is not required for the first web release.
- Users can export their data in a documented, portable format.

## 4. Actors and surfaces

### 4.1 Primary actor

A single account owner organizing personal work and life. Team collaboration, managers, shared projects, and public profiles are outside the first release.

### 4.2 User surfaces

- Public landing and sign-in pages
- Guided onboarding
- Home / Command Center
- Universal Quick Capture
- Inbox clarification
- Today
- Week
- Focus
- Review
- Eight module hubs
- Record detail drawer and full detail page
- Notifications center
- Search
- Settings, privacy, export, and account controls

### 4.3 System surfaces

- Authenticated application API
- Relational database
- Background job and scheduling service
- Email delivery service
- Web Push service
- Import and export workers
- Privacy-safe product analytics
- Error and automation-health monitoring

## 5. Navigation and responsive information architecture

### 5.1 Phone

Persistent bottom navigation contains:

1. Today
2. Inbox
3. Capture — visually dominant center action
4. Focus
5. More

`More` opens Home, Week, Review, the eight hubs, Search, and Settings. A user can pin one hub into the bottom navigation, replacing Inbox or Focus, but Capture and Today remain fixed.

### 5.2 Tablet

- Compact navigation rail on the left.
- Main working area in the center.
- Optional detail drawer on the right.
- Split views may show a list and selected record simultaneously.

### 5.3 Desktop and laptop

- Collapsible left sidebar for global views and hubs.
- Main content column for the active workflow.
- Context panel for record detail, filters, or attention items.
- Quick Capture remains available from every authenticated screen.

### 5.4 Navigation invariant

The primary action and current location must remain visually obvious. Deep links and browser navigation must return the user to the same record or filtered view.

## 6. Progressive-detail contract

Every major record follows the same four-level pattern:

1. **Signal:** small card, count, or status on Home or Today.
2. **List:** filtered records with only the fields needed to choose an item.
3. **Drawer:** essential details and common actions without leaving the list.
4. **Full detail:** relationships, history, notes, metrics, and advanced fields.

Rules:

- Quick Capture asks for content, type, and optional date only.
- Advanced classification is deferred to Inbox or the record detail view.
- Each screen has one dominant action.
- Secondary actions are grouped in a menu or detail drawer.
- Empty states explain one useful next action rather than showing a blank dashboard.
- Expanded detail must never be required to perform the common daily action.

## 7. Screen contracts

### 7.1 Public landing page

**Outcome:** A visitor understands the promise, sees the cross-device interface, and can start or join the beta.

**Required content:**

- Clear value proposition
- Short explanation of the daily loop
- Visual demonstration of Today, Capture, and Review
- Eight-hub overview kept secondary
- Neurodivergent-supportive benefits without medical claims
- Privacy and data-ownership summary
- Sign-in or beta-access action

### 7.2 Authentication

**Required states:** signed out, signing in, authenticated, session expired, account recovery requested, account scheduled for deletion.

**MVP recommendation:** email magic link plus Google sign-in. Password authentication may be added only if operationally required.

### 7.3 Onboarding

**Target:** a useful Today view within 10 minutes.

**Steps:**

1. Choose Essential, Student, Professional, or Complete preset.
2. Confirm locale, timezone, week start, time format, and currency.
3. Choose visible hubs.
4. Add current commitments through one simplified input flow.
5. Choose up to three priorities.
6. Configure available planning time.
7. Decide whether to enable reminders. Default is off.

The user can skip optional steps, save progress, and return later. Presets affect visibility and defaults only.

### 7.4 Home / Command Center

**Primary question:** What deserves attention across my life?

**Default cards:**

- Top three priorities
- Next event
- Due today and overdue
- Inbox count
- Weekly review status
- Workload capacity
- Up to three exception cards from enabled hubs

Hub summaries appear below the daily information. The user may reorder or hide cards. Home must not become the main task list.

### 7.5 Quick Capture

**Target:** capture an unstructured thought in under 10 seconds.

**Default inputs:**

- What is it?
- Type: inferred where possible, editable by the user
- When does it matter? — optional

**Actions:** Save, Save and add another, Expand details.

Keyboard shortcut, floating action button, and mobile share-target support are desirable. Voice input may use the device keyboard; custom speech processing is not required initially.

### 7.6 Inbox

**Primary question:** What is this, and where should it go?

The interface processes one item at a time by default and provides batch processing as an advanced view. Required outcomes are Clarified, Deferred, Archived, or Deleted with confirmation.

### 7.7 Today

**Primary question:** What should I do now?

**Opening view:**

- Three priorities
- Current or next event
- Capacity indicator
- Attention count
- Low-energy option
- Start-focus action

**Expandable sections:** scheduled work, due today, overdue, habits, quick notes, and shutdown review.

**Restart state:** `Start fresh from now` retains all records, hides noncritical backlog from Today, and places deferred review items in the next weekly review.

### 7.8 Week

**Primary question:** Is the week realistic?

The screen combines events, deadlines, scheduled work, available capacity, and unscheduled priorities. On phones it uses a day-by-day agenda. On larger screens it may use a seven-column calendar with a companion backlog.

### 7.9 Focus

**Primary question:** What is the one action I am doing now?

**Required elements:**

- Selected task and definition of done
- Optional countdown or count-up timer
- Pause, complete, and defer actions
- Small distraction parking lot
- Full-screen mode

Progress feedback should feel rewarding but remain brief. The screen excludes dashboards, hub counts, and noncritical alerts.

### 7.10 Review

Daily and weekly reviews use guided steps with visible progress, Save and resume, and a short completion summary.

The weekly review covers Inbox, incomplete work, active projects, goals, calendar, selected hub alerts, wins, lessons, and next priorities. Advanced hub checks appear only for enabled hubs.

### 7.11 Search

Global search covers titles, tags, projects, goals, areas, and notes. Journal bodies, health details, and financial descriptions may be searchable for the account owner but must not be sent to third-party search or analytics services by default.

## 8. Eight-hub contracts

| Hub | Opening summary | Primary detail views | Dominant action |
|---|---|---|---|
| Plan | Tasks, events, deadlines, workload | Task list, calendar, scheduled, waiting | Plan work |
| Outcomes | Active projects, goals, missing next actions | Projects, goals, milestones | Define next action |
| Routines | Today’s routines and rolling consistency | Habit list, completion history, minimum versions | Log routine |
| Learning & Knowledge | Upcoming study work and active learning | Study, reading, notes, resources | Continue learning |
| Reflection | Latest check-in and review prompts | Journal, mood and energy history | Add reflection |
| Money | Current-period summary and upcoming renewals | Transactions, budgets, subscriptions | Add transaction |
| Health & Performance | Recent workouts and selected metrics | Workouts, metric history | Log activity |
| Lifestyle | Current lists and saved items | Shopping, recipes, watching | Add item |

All eight hubs are included in the release architecture. They may be implemented in vertical slices, but the first public release is not complete until each hub can create, view, edit, archive, search, and export its canonical records.

## 9. Visual and engagement system

### 9.1 Direction

- Refined, modern, calm, and capable.
- Violet or indigo may remain the core brand color while each hub receives a restrained accent.
- Surfaces use generous spacing, clear typography, and strong hierarchy.
- Graphics explain progress, balance, time, or relationships. They are not decorative filler.
- Light and dark modes share the same semantic color system.

### 9.2 Recommended visual components

- Progress rings for bounded goals and review completion
- Workload bars for planned versus available time
- Seven-day consistency strips instead of punitive streak counters
- Timeline or agenda for Week
- Project and goal relationship maps on detail screens
- Simple trend charts for user-selected financial or performance metrics
- Friendly empty-state illustrations used sparingly

### 9.3 Motion contract

- Most transitions: 120–240 ms.
- Completion feedback: short check, fill, or progress motion under 500 ms.
- No autoplaying background animation.
- No motion required to understand status.
- Reduced-motion mode replaces movement with immediate state changes or fades.
- Celebrations are reserved for meaningful milestones and can be disabled.

## 10. Notification and automation contract

### 10.1 Channels

- In-app notification center
- Email digest
- Browser or PWA push notification

SMS, WhatsApp, and native mobile push are outside the initial release.

### 10.2 Policy

- All external notifications are off until the user opts in.
- The user selects categories, channel, frequency, digest time, quiet hours, and quiet days.
- Digest is recommended over multiple individual reminders.
- A missed input does not immediately generate a notification.
- Repeated reminders consolidate into one actionable message.
- Every external notification provides a route to manage reminders.
- Sensitive journal, health, and financial details are excluded from notification subjects and lock-screen text.
- The user can pause all reminders for a chosen period.

### 10.3 Initial notification types

- Daily planning digest
- Weekly review reminder
- Due or overdue priority reminder
- Upcoming event preparation reminder
- Subscription renewal reminder
- Optional habit prompt
- Automation failure or permission warning

### 10.4 Lifecycle

```text
Eligible record
→ user preference and permission check
→ quiet-time and duplication check
→ notification queued
→ channel delivery attempted
→ sent, failed, or suppressed recorded
→ user opens, snoozes, completes, or dismisses
→ next eligibility calculated
```

Notification jobs must be idempotent. A retry cannot create a duplicate delivery for the same user, record, rule, channel, and delivery window.

## 11. Core states and transitions

### 11.1 Account

```text
Invited → Active → Paused → Deletion scheduled → Deleted
```

### 11.2 Onboarding

```text
Not started → In progress → Useful minimum reached → Completed
```

The user can enter the application after `Useful minimum reached` even if optional setup remains incomplete.

### 11.3 Module

```text
Available → Enabled → Configured → Active → Hidden → Re-enabled
```

### 11.4 Record

```text
Captured → Clarified → Active or Scheduled → Completed or Cancelled → Archived
```

Deletion is separate from archive and requires confirmation. Related records must not be silently deleted.

### 11.5 Review

```text
Not started → In progress → Saved → Completed
```

### 11.6 Reminder

```text
Disabled → Enabled → Scheduled → Queued → Sent, Suppressed, or Failed → Snoozed or Resolved
```

## 12. Interface contract

### 12.1 Required application actions

- Create, read, update, archive, restore, and export records.
- Soft-delete where recovery is appropriate; permanently delete only through explicit account or record controls.
- Relate tasks, events, notes, study items, projects, goals, and areas by stable IDs.
- Create filtered views without duplicating canonical records.
- Save partial onboarding and reviews.
- Schedule, suppress, retry, and audit notifications.
- Import supported spreadsheet records with a preview and error report.

### 12.2 Interaction behavior

- Use optimistic updates for low-risk actions such as checking a task or habit.
- Show a reversible Undo action after completion, archive, or defer.
- Prevent duplicate submissions with client and server idempotency keys.
- Preserve unsaved long-form text locally until the server confirms the save.
- Explain failures in plain language and retain the user’s input.

### 12.3 Offline and unreliable connections

- The application shell and most recent Today view should open when temporarily offline after prior use.
- Quick Capture should queue locally and synchronize after reconnection.
- Offline records must show a visible pending state.
- Conflicting edits must not be silently overwritten. The server should use record versions or update timestamps and request a choice when both edits are material.

## 13. Data implications

### 13.1 Recommended ownership model

Every user-owned table includes:

- `id`
- `account_id`
- `created_at`
- `updated_at`
- `archived_at` where applicable
- `deleted_at` for recoverable deletion where applicable
- `version` for conflict detection

Display names are not foreign keys. Relationships use IDs, with the display label resolved by the application.

### 13.2 Core entities

- Accounts and profiles
- Preferences and enabled hubs
- Areas
- Inbox items
- Tasks and task occurrences
- Events
- Projects and milestones
- Goals and measurements
- Habits and habit logs
- Study items
- Learning items and notes
- Journal entries
- Transactions, budgets, and subscriptions
- Workouts and metrics
- Shopping items, recipes, and watching items
- Reviews
- Notification rules, queue records, delivery attempts, and user actions
- Import jobs and row-level import results

### 13.3 Spreadsheet migration

The importer must:

1. Accept a supported workbook or exported archive.
2. Identify known canonical sheets or mapped CSV files.
3. Preview record counts and validation errors.
4. Map display relationships to stable IDs.
5. Import in dependency order.
6. Produce a row-level result report.
7. Allow a safe retry without duplicating prior successful rows.

The source workbook remains untouched. Unsupported columns are reported rather than silently discarded.

## 14. Recommended technical architecture

This is an architecture preference, not an irreversible product policy.

### 14.1 Application

- TypeScript web application using a responsive React framework such as Next.js.
- Component-based design system with accessible primitives.
- PWA manifest, service worker, and install guidance.
- Server-rendered or hybrid public pages; authenticated application views may use client-side transitions.

### 14.2 Backend

- PostgreSQL as the relational source of truth.
- Managed authentication with Google and email magic-link support.
- Row-level authorization so every query is account-scoped.
- Server functions for imports, exports, notifications, and scheduled automation.
- Object storage only for explicitly supported attachments or generated exports.

A managed platform such as Supabase can accelerate the first release, provided data export and portability are preserved.

### 14.3 Delivery services

- Transactional email provider for magic links and digests.
- Standards-based Web Push for supported browsers.
- Scheduled worker or job queue for reminder eligibility and delivery.
- Error monitoring and structured logs with sensitive-field redaction.

## 15. Security, privacy, and policy

- Enforce authenticated, account-scoped access at the database and API layers.
- Encrypt network traffic and use managed encryption at rest.
- Never include private record bodies in analytics or error logs.
- Treat journal, finance, health, and free-text notes as sensitive content.
- Provide data export and account deletion controls.
- Account deletion includes a clearly stated recovery window before permanent deletion.
- Notification permission is separate from account creation.
- Avoid medical, financial, or psychological recommendations generated from tracked data.
- Do not train models on user content without separate, explicit consent.
- Any future AI feature requires its own data-use and consent specification.

## 16. Accessibility requirements

- Target WCAG 2.2 AA for the customer-facing application.
- Full keyboard operation for desktop workflows.
- Visible focus indicators and logical focus order.
- Semantic headings, landmarks, forms, tables, and dialogs.
- Text labels for icons and chart summaries for nonvisual use.
- Minimum 44 × 44 CSS-pixel touch targets for primary mobile controls.
- No essential action depends on drag and drop.
- Support 200% browser zoom and dynamic text without loss of function.
- Respect reduced motion, light/dark preference, and high-contrast needs.
- Errors identify the field, explain the problem, and preserve entered data.

## 17. Performance and reliability targets

- Today becomes interactive within 2.5 seconds at the 75th percentile on a typical mobile connection after authentication.
- Quick Capture acknowledges a saved or safely queued record within 500 ms under normal conditions.
- Navigation between previously loaded core views feels immediate and targets under 300 ms.
- Scheduled notifications have a documented delivery window rather than an exact-time guarantee.
- Critical background jobs retry with bounded backoff and record each attempt.
- A failure in notifications never blocks access to planning data.

These are initial engineering targets and must be validated against the selected hosting architecture.

## 18. Observability and learning

### 18.1 Privacy-safe product events

- `onboarding_started`
- `onboarding_useful_minimum_reached`
- `onboarding_completed`
- `capture_created`
- `inbox_item_clarified`
- `daily_priorities_selected`
- `focus_started`
- `focus_completed`
- `restart_from_now_used`
- `review_started`
- `review_completed`
- `hub_enabled` and `hub_hidden`
- `notification_enabled`, `sent`, `opened`, `snoozed`, and `disabled`
- `import_started`, `completed`, and `failed`

Event properties may include record type, screen, device class, duration band, and success state. They must not include task titles, journal text, financial descriptions, health values, note bodies, or other private content.

### 18.2 Initial success signals

- Time to useful Today view
- Capture completion rate and median capture time
- Percentage of active users who choose daily priorities
- Week-two return rate
- Weekly review completion rate
- Restart-flow use followed by a completed action
- Notification opt-in, open, snooze, and disable rates
- Hub adoption by cohort

The Phase 1 targets remain hypotheses until measured in the web beta.

## 19. Release slices

All eight hubs remain in the product contract. Slices control build order, not permanent scope.

### Slice A — Foundation and daily loop

- Design system and responsive shell
- Authentication and account preferences
- Onboarding
- Areas, Inbox, Tasks, Events, Projects, and Goals
- Home, Capture, Today, Week, Focus, and Review
- Basic import and export
- Privacy-safe analytics

### Slice B — Complete eight-hub coverage

- Routines
- Learning & Knowledge
- Reflection
- Money
- Health & Performance
- Lifestyle
- Hub summaries and cross-record relationships

### Slice C — Engagement and automation

- Email digests
- Web Push
- Notification center, quiet hours, pause, snooze, and automation health
- PWA installation and offline capture
- Refined charts, motion, completion feedback, and dark mode

### Slice D — Web beta hardening

- Spreadsheet migration trials
- Accessibility audit
- Performance and recovery tests
- Cross-device QA
- Privacy and account-deletion verification
- Guided beta and prioritized revision cycle

## 20. Acceptance criteria

### Core journey

- A new user reaches a useful Today view within 10 minutes without coaching.
- A user captures an item in under 10 seconds using the default flow.
- A user selects three priorities in under 2 minutes.
- A phone user completes the daily flow without horizontal scrolling.
- A returning user can use Start fresh from now without deleting or manually processing the backlog.
- A user can complete and resume a weekly review.

### Detail and presentation

- Default daily screens remain understandable without opening advanced detail.
- Every headline card links to a traceable underlying list or record.
- Every hub has a meaningful summary, list, record view, and create action.
- Graphics have accessible text equivalents and remain correct when source data changes.
- Reduced-motion mode removes nonessential movement.

### Notifications

- No email or push notification is sent before explicit opt-in.
- Quiet hours and paused reminders suppress delivery.
- A retry does not create a duplicate notification.
- The user can disable each channel and pause all reminders.
- Sensitive record content does not appear in notification subjects or default lock-screen copy.

### Data and trust

- Account-scoped authorization prevents access to another user’s records.
- Export includes every supported canonical record type.
- Spreadsheet import provides preview, validation errors, and idempotent retry.
- Archive, restore, deletion, and account deletion behave as documented.

## 21. Non-goals for the first web release

- Team or enterprise project management
- Public social profiles or community feeds
- Native iOS and Android codebases
- AI-generated life, medical, financial, or psychological advice
- Automatic bank, wearable, or healthcare integrations
- Real-time two-way Google Sheets synchronization
- SMS or WhatsApp reminders
- Unlimited user-designed database schemas
- Gamification based on guilt, competition, or irreversible streak loss
- A marketplace for templates or plugins

## 22. Open decisions

These decisions remain explicit rather than being invented during implementation.

### Blocking before production build

1. Final product name and domain.
2. Authentication provider and hosting/data region.
3. Commercial model: free beta, paid beta, subscription, or one-time purchase.
4. Whether the first beta imports real spreadsheet data or starts with clean accounts.
5. Data deletion recovery window and backup-retention policy.

### Required before notification launch

6. Transactional email provider and sender identity.
7. Default digest recommendation and maximum proactive notification frequency.
8. Supported browser matrix for Web Push, especially iOS installation requirements.

### Nonblocking for wireframes

9. Final logo, typography, illustrations, and hub accent palette.
10. Whether users can pin a different hub into phone navigation.
11. Whether the Focus timer launches in the current tab or a dedicated full-screen window.
12. Whether native apps are reconsidered after the first web retention study.

## 23. HANDOFF

**Ready for direct implementation?** Not yet. The capability contract is complete, but implementation should not begin with production code before the responsive wireframes and five blocking platform decisions are reviewed.  
**Needs architecture review?** Yes. Confirm auth, hosting, data region, job scheduling, offline behavior, import strategy, and deletion lifecycle.  
**Needs product clarification?** Only for the blocking decisions in Section 22. The interaction model and eight-hub scope are defined.  
**Next execution lane:** UX wireframes and clickable prototype, followed by technical architecture and a vertical-slice implementation plan.

## 24. Phase 6 decision

Proceed with the responsive web application and PWA as the primary product experience. Preserve the spreadsheet as a validated functional prototype, optional lightweight edition, and migration source. Use the website and application—not the spreadsheet—to deliver progressive detail, graphics, animation, notifications, and the polished cross-device experience requested in testing.
