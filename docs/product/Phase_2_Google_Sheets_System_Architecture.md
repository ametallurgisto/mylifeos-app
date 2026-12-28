# Phase 2 — Google Sheets System Architecture

**Product:** The Ultimate Master Planner — temporary working title  
**Status:** Eight-hub architecture approved  
**Architecture version:** 1.0  
**Initial platform:** Google Sheets  
**Future platform:** Responsive web application / PWA

## CAPABILITY

The product gives a single user one visually engaging, neurodivergent-supportive personal operating system in Google Sheets. The user can rapidly capture information, identify what matters now, plan tasks and events, manage goals and projects, track habits and life records, and complete structured reviews without maintaining multiple disconnected tools. The workbook must remain useful without automation, support optional reminders when automation is enabled, and store data in a structure that can later be migrated to a web application.

## 1. Architecture principles

### 1.1 One source of truth

Every record type has one canonical table. Dashboards and module screens display filtered or summarized information from those tables; they do not create competing copies.

### 1.2 Interface separated from data

The workbook is divided into three layers:

1. **Experience layer:** the screens users visit every day.
2. **Module layer:** detailed views and management screens for each life area.
3. **System layer:** canonical tables, configuration, helper calculations, and automation state.

### 1.3 Progressive disclosure

The default path is intentionally small:

> Home → Capture → Today → Review

All other modules remain accessible but do not compete for attention on the default dashboard.

### 1.4 No-script core

Core tracking, filtering, calculations, and dashboards must function with native Google Sheets capabilities. Apps Script may enhance the product with immutable IDs, timestamps, recurring records, email reminders, and maintenance tools, but a user who does not authorize automation must still have a usable planner.

### 1.5 Migration-ready records

Canonical tables use consistent column names, stable enumerations, explicit dates, and dedicated relationship fields so their data can later be exported to a relational database.

### 1.6 Forgiving use

Missing several days must not damage the system or bury the user under alerts. The interface should help the user restart from “Today” without guilt or mandatory backlog processing.

## 2. Workbook information architecture

Tabs are organized and color-coded by layer. Numeric prefixes preserve navigation order.

### Experience layer — always visible

| Tab | Purpose | Primary actions |
|---|---|---|
| `00_START` | Guided onboarding and setup progress | Configure, load examples, begin |
| `01_HOME` | Command Center | Orient, view alerts, open modules |
| `02_CAPTURE` | Universal rapid-entry surface | Capture task, note, idea, event, expense |
| `03_TODAY` | Distraction-reduced daily workspace | Choose priorities, act, complete, defer |
| `04_WEEK` | Seven-day planning view | Balance workload and appointments |
| `05_REVIEW` | Daily, weekly, monthly, and annual reviews | Reflect, reset, plan |
| `06_FOCUS` | Minimal focus view | Work on one selected item |

### Eight user-facing module hubs

The 16 capabilities in the source concept are useful, but presenting all 16 as equal-level modules would create unnecessary navigation and cognitive load. Our architecture groups them into eight coherent hubs while retaining separate canonical tables underneath.

**Approved product decision:** The eight-hub model is the governing information architecture for both the Google Sheets product and its future responsive web application.

The dashboard, Inbox, Today, Areas, Focus, Reviews, Settings, and Help are global workflow capabilities and are not counted as content hubs.

| # | User-facing hub | Canonical sources | Purpose |
|---:|---|---|---|
| 1 | `10_PLAN` | `DB_TASKS`, `DB_EVENTS` | Tasks, appointments, deadlines, today, tomorrow, and overdue work |
| 2 | `11_OUTCOMES` | `DB_PROJECTS`, `DB_GOALS` | Desired outcomes, milestones, projects, and progress from related tasks |
| 3 | `12_ROUTINES` | `DB_HABITS`, `DB_HABIT_LOG` | Habits, recurring routines, consistency, and minimum viable actions |
| 4 | `13_LEARNING` | `DB_STUDY`, `DB_READING`, `DB_NOTES` | Study, assignments, exams, books, courses, podcasts, and connected knowledge |
| 5 | `14_REFLECTION` | `DB_JOURNAL` | Journal entries, mood, energy, gratitude, and personal check-ins |
| 6 | `15_MONEY` | `DB_TRANSACTIONS`, `DB_BUDGETS`, `DB_SUBSCRIPTIONS` | Income, expenses, budgets, renewals, and recurring costs |
| 7 | `16_HEALTH` | `DB_WORKOUTS`, `DB_METRICS` | Workouts, completion, weight, and user-defined performance metrics |
| 8 | `17_LIFESTYLE` | `DB_SHOPPING`, `DB_RECIPES`, `DB_WATCHING` | Shopping, recipes, meal ideas, movies, series, and leisure lists |

Each hub opens with a simple summary and then provides focused subviews for its underlying capabilities. A user can hide any hub during onboarding without deleting its tables or data.

### Configuration and help

| Tab | Purpose |
|---|---|
| `90_SETTINGS` | Preferences, enabled modules, locale, reminders, appearance |
| `91_LISTS` | Managed dropdown values and categories |
| `92_HELP` | Instructions, glossary, troubleshooting, privacy information |
| `93_CHANGELOG` | Product version and update history |

### System layer — hidden and protected by default

| Tab | Purpose |
|---|---|
| `DB_INBOX` | Unprocessed universal-capture records |
| `DB_TASKS` | Canonical task records |
| `DB_PROJECTS` | Canonical project records |
| `DB_GOALS` | Canonical goal records |
| `DB_EVENTS` | Canonical calendar records |
| `DB_STUDY` | Subjects, courses, assignments, exams, and academic deadlines |
| `DB_AREAS` | Canonical life-area records |
| `DB_NOTES` | Canonical note and resource records |
| `DB_HABITS` | Habit definitions |
| `DB_HABIT_LOG` | One completion record per habit and date |
| `DB_JOURNAL` | Journal entries and check-ins |
| `DB_READING` | Books, courses, podcasts, and reading or learning progress |
| `DB_WATCHING` | Movies, series, and watch-progress records |
| `DB_TRANSACTIONS` | Income, expense, and transfer records |
| `DB_BUDGETS` | Budget records by period and category |
| `DB_SUBSCRIPTIONS` | Recurring-subscription records |
| `DB_WORKOUTS` | Workout-session records |
| `DB_METRICS` | Timestamped measurement records |
| `DB_SHOPPING` | Shopping-item records |
| `DB_RECIPES` | Recipe records |
| `DB_REVIEWS` | Daily, weekly, monthly, and annual review records |
| `SYS_CALC` | Helper arrays, date logic, and dashboard aggregations |
| `SYS_AUTOMATION` | Reminder queue, trigger state, and automation logs |
| `SYS_ARCHIVE` | Optional snapshots and retired records |

## 3. Shared record contract

Where relevant, canonical tables use the following common fields:

| Field | Type | Rule |
|---|---|---|
| `Record ID` | Text | Optional in no-script mode; immutable when automation is enabled |
| `Title` | Text | Required human-readable name |
| `Status` | Controlled dropdown | Values come from `91_LISTS` |
| `Area` | Controlled dropdown | References an active record in `DB_AREAS` |
| `Project` | Controlled dropdown | References an active project where relevant |
| `Goal` | Controlled dropdown | References an active goal where relevant |
| `Tags` | Text / controlled list | Optional classification |
| `Created At` | Date-time | Script-generated where available |
| `Updated At` | Date-time | Script-generated where available |
| `Archived` | Boolean | Archived records remain exportable but leave active views |
| `Notes` | Long text | Optional context |

Relationship fields initially use controlled display values to preserve no-script compatibility. When enhanced automation is enabled, hidden ID-reference columns can be populated for safer migration.

## 4. Canonical data schemas

### 4.1 `DB_INBOX`

`Record ID`, `Captured At`, `Capture Type`, `Raw Text`, `Suggested Date`, `Destination`, `Processed`, `Processed At`

Allowed capture types: Task, Note, Idea, Event, Expense, Shopping, Journal.

### 4.2 `DB_TASKS`

`Task ID`, `Task`, `Status`, `Priority`, `Energy`, `Context`, `Area`, `Project`, `Goal`, `Start Date`, `Due Date`, `Scheduled Date`, `Estimated Minutes`, `Recurring Rule`, `Completed At`, `Waiting For`, `Next Action`, `Notes`, `Created At`, `Updated At`, `Archived`

Task statuses: Inbox, Next, Scheduled, In Progress, Waiting, Someday, Done, Cancelled.

Priorities: Critical, High, Medium, Low. The interface should encourage no more than three daily priorities.

Energy values: Low, Medium, High. This supports users who select work according to available capacity.

### 4.3 `DB_PROJECTS`

`Project ID`, `Project`, `Status`, `Area`, `Goal`, `Outcome`, `Start Date`, `Target Date`, `Priority`, `Progress %`, `Next Action`, `Review Date`, `Notes`, `Created At`, `Updated At`, `Archived`

Project statuses: Idea, Planned, Active, Paused, Completed, Cancelled.

`Progress %` is calculated from non-cancelled related tasks, with an optional manual override documented for projects that are not task-based.

### 4.4 `DB_GOALS`

`Goal ID`, `Goal`, `Status`, `Area`, `Why`, `Metric`, `Starting Value`, `Current Value`, `Target Value`, `Unit`, `Start Date`, `Target Date`, `Progress %`, `Review Frequency`, `Next Review`, `Notes`, `Created At`, `Updated At`, `Archived`

Goal statuses: Considering, Active, On Hold, Achieved, Abandoned.

### 4.5 `DB_EVENTS`

`Event ID`, `Event`, `Event Type`, `Area`, `Project`, `Start Date`, `Start Time`, `End Date`, `End Time`, `All Day`, `Location`, `Preparation Task`, `Reminder Date-Time`, `Status`, `Notes`, `Created At`, `Updated At`, `Archived`

Event statuses: Tentative, Confirmed, Completed, Cancelled.

### 4.6 `DB_STUDY`

`Study ID`, `Title`, `Item Type`, `Status`, `Subject or Course`, `Area`, `Project`, `Instructor`, `Start Date`, `Due Date`, `Exam Date`, `Estimated Minutes`, `Weight %`, `Score`, `Maximum Score`, `Progress %`, `Submission Link`, `Notes`, `Created At`, `Updated At`, `Archived`

Item types: Subject, Course, Class, Assignment, Exam, Study Session, Academic Project, Other.

Statuses: Not Started, Studying, In Progress, Submitted, Completed, Graded, Missed, Cancelled.

The Study module has its own dashboard for upcoming assignments, examination dates, planned study sessions, submission deadlines, and progress by subject. Tasks and calendar events may reference a Study record, but they do not replace it.

### 4.7 `DB_AREAS`

`Area ID`, `Area`, `Icon`, `Color`, `Status`, `Purpose`, `Standard`, `Review Frequency`, `Next Review`, `Notes`

Suggested examples: Work, Study, Health, Finance, Relationships, Home, Personal Growth, Recreation.

### 4.8 `DB_NOTES`

`Note ID`, `Title`, `Note Type`, `Area`, `Project`, `Goal`, `Source`, `URL`, `Tags`, `Summary`, `Body`, `Created At`, `Updated At`, `Archived`

Note types: Idea, Meeting, Reference, Decision, Resource, General.

### 4.9 `DB_HABITS`

`Habit ID`, `Habit`, `Status`, `Area`, `Why`, `Frequency Type`, `Target Days`, `Target Count`, `Preferred Time`, `Minimum Version`, `Start Date`, `End Date`, `Current Streak`, `Completion %`, `Notes`, `Archived`

`Minimum Version` is the smallest acceptable action, such as “Read one page,” designed to lower task-initiation friction.

### 4.10 `DB_HABIT_LOG`

`Log ID`, `Date`, `Habit ID`, `Habit`, `Completed`, `Count`, `Value`, `Skipped Intentionally`, `Comment`, `Logged At`

A missed day is not written as failure; absence of a completion record is treated as “not logged.” This prevents shame-based data language.

### 4.11 `DB_JOURNAL`

`Entry ID`, `Date`, `Entry Type`, `Mood`, `Energy`, `Stress`, `Sleep Quality`, `Highlight`, `Challenge`, `Gratitude`, `Free Write`, `Tomorrow Focus`, `Created At`

Entry types: Morning, Evening, Free Entry, Weekly Reflection.

### 4.12 `DB_READING`

`Learning ID`, `Title`, `Format`, `Status`, `Area`, `Goal`, `Author or Creator`, `URL`, `Start Date`, `Target Date`, `Current Position`, `Total Length`, `Progress %`, `Rating`, `Key Insight`, `Notes`, `Archived`

Formats: Book, Course, Podcast, Article, Certification, Other.

### 4.13 `DB_WATCHING`

`Media ID`, `Title`, `Format`, `Status`, `Genre`, `Platform`, `Season`, `Episode`, `Progress %`, `Rating`, `Added Date`, `Completed Date`, `Notes`, `Archived`

### 4.14 `DB_TRANSACTIONS`

`Transaction ID`, `Date`, `Type`, `Account`, `Category`, `Description`, `Amount`, `Currency`, `Recurring`, `Subscription ID`, `Cleared`, `Notes`, `Created At`

Types: Income, Expense, Transfer. Transfers must not be counted as either income or expense in summaries.

### 4.15 `DB_BUDGETS`

`Budget ID`, `Period Start`, `Period End`, `Category`, `Planned Amount`, `Actual Amount`, `Remaining`, `Usage %`, `Status`, `Notes`

Budget statuses: Healthy, Watch, Exceeded. Thresholds are configurable.

### 4.16 `DB_SUBSCRIPTIONS`

`Subscription ID`, `Service`, `Category`, `Status`, `Billing Frequency`, `Amount`, `Currency`, `Next Renewal`, `Payment Method`, `Cancellation URL`, `Reminder Days`, `Annualized Cost`, `Notes`, `Archived`

### 4.17 `DB_WORKOUTS`

`Workout ID`, `Date`, `Workout Type`, `Program`, `Status`, `Planned Duration`, `Actual Duration`, `Exercise Summary`, `Effort`, `Performance Note`, `Recovery Note`, `Notes`

This module records user-entered activity and does not give medical or exercise-prescription advice.

### 4.18 `DB_METRICS`

`Metric ID`, `Date`, `Metric`, `Value`, `Unit`, `Context`, `Source`, `Notes`

Metrics are user-defined. The product visualizes entries but does not diagnose or interpret medical conditions.

### 4.19 `DB_SHOPPING`

`Item ID`, `Item`, `List`, `Category`, `Quantity`, `Unit`, `Priority`, `Needed By`, `Purchased`, `Purchased Date`, `Estimated Cost`, `Actual Cost`, `Store`, `Notes`, `Archived`

### 4.20 `DB_RECIPES`

`Recipe ID`, `Recipe`, `Category`, `Cuisine`, `Prep Minutes`, `Cook Minutes`, `Servings`, `Ingredients`, `Method`, `Source URL`, `Favorite`, `Rating`, `Notes`, `Archived`

### 4.21 `DB_REVIEWS`

`Review ID`, `Review Type`, `Period Start`, `Period End`, `Completed At`, `Wins`, `Incomplete Items`, `What Worked`, `What Did Not`, `Lessons`, `Energy Summary`, `Focus Next Period`, `Top Priorities`, `Notes`

Review types: Daily, Weekly, Monthly, Quarterly, Annual.

## 5. Experience-layer specifications

### 5.1 `00_START`

The onboarding checklist should take no more than 15 minutes:

1. Select locale, date format, currency, week start, and time format.
2. Choose active modules.
3. Customize life areas.
4. Add three current goals or projects.
5. Add up to five initial habits.
6. Add upcoming commitments.
7. Choose notification mode.
8. Remove demo content or retain it for guided exploration.

The page includes a visible progress indicator and a “Continue later” path.

To reduce setup decisions, onboarding offers four reversible presets:

- **Essential:** Plan, Outcomes, Routines, and Reflection
- **Student:** Essential plus Learning & Knowledge
- **Professional:** Essential plus Learning & Knowledge and Money
- **Complete Life OS:** All eight hubs

The presets change visibility and recommended views only. They never remove data structures, and users can add or hide any hub later.

### 5.2 `01_HOME`

The Command Center contains:

- Greeting and current date
- Quick Capture link
- Today’s top three priorities
- Overdue and due-soon counts
- Next appointment
- Active-project health
- Goal progress summary
- Habit completion snapshot
- Budget watch alert
- Subscription-renewal alert
- Weekly-review status
- Module navigation cards

The screen should show exceptions and next actions, not every record.

### 5.3 `02_CAPTURE`

Capture must require minimal decisions. The default flow asks only:

- What is it?
- What type is it?
- When does it matter? — optional

Additional classification happens later in the Inbox-processing flow.

### 5.4 `03_TODAY`

Today is the primary daily surface:

- Top three priorities
- Scheduled tasks
- Due today
- Overdue but still active
- Today’s events
- Habit check-in
- Quick notes
- “Low-energy options” filter
- End-of-day shutdown section

It must offer a restart state: “Start fresh from now” hides noncritical backlog while retaining it for later review.

### 5.5 `04_WEEK`

The weekly view shows:

- Events and deadlines by day
- Planned workload by day
- Unscheduled priority tasks
- Habit targets
- Project review dates
- A workload warning when estimated task time exceeds the user’s configurable daily capacity

### 5.6 `05_REVIEW`

The review surface guides the user through:

- Collect loose inputs
- Process Inbox
- Review overdue and waiting tasks
- Review active projects and goals
- Check upcoming calendar
- Review habits, budget, subscriptions, and personal metrics
- Capture wins and lessons
- Select the next period’s priorities

The user may save a partial review and resume later.

### 5.7 `06_FOCUS`

The Focus screen displays one selected task with:

- Task title
- Definition of done / next action
- Estimated duration
- Project and goal context
- Optional countdown timer link or visual block
- Complete, pause, and defer instructions
- A small “parking lot” for distracting thoughts

It intentionally hides performance dashboards and unrelated modules.

## 6. Relationship map

```text
Area
├── Goals
│   ├── Projects
│   │   ├── Tasks
│   │   └── Notes
│   └── Reading items
├── Study items
│   ├── Tasks
│   └── Events
├── Habits
├── Events
├── Journal entries
└── Metrics

Subscription ──> Transaction
Budget category ──> Transactions
Habit ──> Habit Log
Review ──> summarizes tasks, projects, goals, habits, finance, and metrics
Recipe ──> may generate Shopping items in the future web application
```

Google Sheets relationships are logical rather than database-enforced. Dropdown validation, conditional checks, and integrity warnings will identify broken references.

## 7. Core calculation contract

Exact cell references will be defined during workbook construction. Required calculation behaviors are fixed now.

### Tasks

- `Overdue = Due Date < TODAY()` and status is not Done or Cancelled.
- `Due Soon` uses a configurable number of days.
- Completed tasks leave active views but remain in the canonical table.
- Waiting tasks remain excluded from actionable Next lists unless their follow-up date arrives.

### Projects

- Progress uses completed related tasks divided by all non-cancelled related tasks.
- A project with no next action is flagged.
- Active projects past their target date are flagged.

### Goals

- Numeric progress uses `(Current - Starting) / (Target - Starting)` and is bounded between 0% and 100% for display.
- Non-numeric goals may derive progress from related projects.
- Goals missing a scheduled review are flagged.

### Habits

- Completion percentage respects only scheduled target days.
- Intentionally skipped days do not silently count as success.
- Streaks are secondary to rolling consistency so users are not punished psychologically by one missed day.

### Finance

- Expenses are shown as positive user-entered amounts and subtracted in summaries.
- Transfers are excluded from income and expense totals.
- Budget actuals aggregate transactions by category and period.
- Subscription annual cost normalizes weekly, monthly, quarterly, and annual billing frequencies.

### Workload

- Daily planned minutes aggregate estimated time for active tasks scheduled on that date.
- Capacity warnings use user-defined available minutes and do not prevent planning.

## 8. Settings contract

`90_SETTINGS` controls:

- Display name
- Locale
- Date format
- Week starts on
- Time format
- Default currency
- Daily available minutes
- Due-soon window
- Active modules
- Dashboard density
- Color theme
- Reduced-motion preference for the future web app
- Reminder mode
- Reminder email
- Reminder digest time
- Quiet days / quiet hours
- Weekly review day
- Data-retention and archive preferences

No sensitive health, financial, or journal content is required to appear in reminder email subjects.

## 9. Visual and interaction system

### Hierarchy

- One dominant action per screen
- No more than three primary daily priorities
- Consistent location for navigation, capture, alerts, and help
- Inputs use a clearly distinct background from formulas
- Protected calculations are visually muted and normally hidden

### Color semantics

- Neutral: informational
- Blue or violet: planned / in progress
- Green: completed / healthy
- Amber: attention soon
- Red: critical exception only

Color is never the only signal; labels and icons accompany it.

### Neurodivergent-supportive interaction

- Short instructions placed beside the action
- Consistent vocabulary across modules
- Optional compact and guided modes
- Low-energy task filter
- Minimum-version habit field
- Restart-after-absence workflow
- Visible “What should I do next?” prompt
- Limited alerts consolidated into one attention panel
- No guilt-oriented copy or broken-streak punishment

### Sheets-specific accessibility

- Freeze headers and key navigation columns
- Maintain readable contrast
- Avoid merged cells inside data tables
- Use plain-language labels
- Provide text status in addition to conditional formatting
- Keep input columns reachable on smaller screens
- Protect formula ranges without blocking data entry

## 10. Automation contract

### Base mode

No authorization is required. The workbook uses formulas, dropdowns, filters, checkboxes, named ranges, protected ranges, charts, and conditional formatting.

### Enhanced mode

An optional bound Apps Script may provide:

- Immutable record IDs
- Created and updated timestamps
- Inbox routing helpers
- Recurring-task generation
- Daily and weekly email digests
- Due-date and subscription reminders
- Demo-data cleanup
- Backup snapshots
- Automation health log

### Reminder lifecycle

```text
Eligible record
→ reminder rule matched
→ added to reminder queue
→ quiet-time and duplicate checks
→ consolidated digest generated
→ email sent
→ sent timestamp recorded
→ next eligible reminder calculated
```

Email reminders require explicit opt-in and Google authorization. If authorization fails or a trigger stops, the workbook continues functioning and displays a nonblocking automation-health warning.

## 11. Data validation and failure recovery

### Validation

- Required fields are visibly marked.
- Invalid dates, amounts, and unsupported statuses are flagged.
- Dropdown options come from managed lists rather than duplicated literals.
- Orphaned project, goal, area, habit, or subscription references appear in an integrity report.

### Recovery

- Users can archive instead of deleting records.
- Formula ranges are protected.
- The Help tab explains how to restore version history.
- Optional snapshots may be created before structural updates.
- Automation errors are logged without exposing private content unnecessarily.
- A “Reset view” action restores filters and navigation without deleting data.

## 12. Privacy and trust boundaries

- The user owns the duplicated workbook in their Google account.
- The product should not claim that the seller can see or recover user data.
- Apps Script permissions must be explained before authorization.
- Email reminders send only to the address configured by the user.
- Financial and health modules are organizational tools, not professional advice.
- Journal, health, and financial data should not be included in telemetry or support exports by default.
- Future web-app migration will require a separate privacy, authentication, encryption, export, deletion, and account-recovery specification.

## 13. Lifecycle states

### User lifecycle

```text
Unconfigured → Onboarding → Active → Returning after absence → Archived copy
```

### Module lifecycle

```text
Available → Enabled → Configured → Active → Hidden → Re-enabled
```

Hiding a module never deletes its records.

### Record lifecycle

```text
Captured → Clarified → Active/Scheduled → Completed/Cancelled → Archived
```

### Automation lifecycle

```text
Disabled → Authorized → Active → Degraded → Reauthorized or Disabled
```

## 14. Non-goals for this architecture phase

- Building the workbook
- Designing finished visual mockups
- Writing final formulas with cell addresses
- Implementing Apps Script
- Building the future website
- Designing payments, licensing, or customer accounts
- Creating clinical or financial recommendations
- Finalizing the commercial product name

## 15. Verification requirements for the build phase

The completed workbook will not be considered ready until it passes:

1. Empty-state testing with no sample data.
2. Demo-state testing with representative records in every module.
3. Formula testing for blank, invalid, boundary, and overdue cases.
4. Cross-module reference testing.
5. Filter and sorting recovery testing.
6. Desktop browser inspection.
7. Mobile Google Sheets inspection on narrow layouts.
8. Permission and protected-range testing.
9. Copy/duplicate testing in a clean Google account.
10. Apps Script authorization and failure-mode testing if enhanced mode is included.
11. Email reminder duplicate-prevention and opt-out testing.
12. Export-readiness check for every canonical table.

## 16. Source-capability coverage and improved placement

| Source capability | Improved user-facing placement | Canonical source | Rationale |
|---|---|---|---|
| Habits | Routines | `DB_HABITS`, `DB_HABIT_LOG` | Keeps repeated behaviors together |
| Goals | Outcomes | `DB_GOALS` | Goals define outcomes; projects deliver them |
| Tasks | Plan | `DB_TASKS` | Daily execution belongs with time commitments |
| Calendar | Plan | `DB_EVENTS` | Tasks and scheduled events must be planned together |
| Study | Learning & Knowledge | `DB_STUDY` | Keeps academic responsibilities distinct but nearby learning resources |
| Journal | Reflection | `DB_JOURNAL` | Protects a calm personal space from task-management clutter |
| Reading | Learning & Knowledge | `DB_READING` | Books, courses, and podcasts feed learning and notes |
| Watching | Lifestyle | `DB_WATCHING` | Leisure media does not need to compete with priority work |
| Projects | Outcomes | `DB_PROJECTS` | Projects connect goals to executable tasks |
| Notes | Learning & Knowledge | `DB_NOTES` | Notes support study, projects, goals, and reference material |
| Money | Money | `DB_TRANSACTIONS`, `DB_BUDGETS` | Transactions and budgets require one financial picture |
| Subscriptions | Money | `DB_SUBSCRIPTIONS` | Recurring costs belong in the financial picture |
| Workouts | Health & Performance | `DB_WORKOUTS` | Activity and results should be reviewed together |
| Performance | Health & Performance | `DB_METRICS` | Measurements provide longitudinal context for workouts and wellbeing |
| Shopping | Lifestyle | `DB_SHOPPING` | Household and personal-life administration |
| Recipes | Lifestyle | `DB_RECIPES` | Recipes and shopping can connect without creating another top-level destination |

**Result: all 16 source capabilities are preserved, but they are organized into eight focused hubs designed to reduce cognitive load.**

## 17. Open decisions before Phase 3 construction

### Blocking

1. **Regional default:** Which locale, date format, week start, currency, and time format should appear in the sale copy? The workbook will remain configurable.
2. **Automation at launch:** Should Version 1 launch with Base mode only, or include Enhanced Apps Script automation?
3. **Finance depth:** Should finance remain personal budgeting, or include accounts, debt, savings, and net-worth tracking?
4. **Health depth:** Should metrics remain generic, or include curated default fields such as weight, sleep, steps, and measurements?
5. **Planning method:** Should the default workflow be neutral, or explicitly incorporate a method such as GTD, time blocking, or an ADHD-oriented planning approach?

### Nonblocking

6. Final visual theme and color palette.
7. Final commercial product name.
8. Whether recipes should create shopping items automatically in a later automation release.
9. Whether a customer-facing template-update system is needed at launch.

## 18. Handoff

The architecture is ready for founder review. After the five blocking decisions are resolved, Phase 3 should produce:

1. A workbook build specification with exact ranges and named ranges.
2. A design-system specification for Google Sheets.
3. A calculation and formula catalog.
4. A demo-data plan.
5. The first functional workbook prototype.

The build should begin with the system layer and core workflow—Areas, Inbox, Tasks, Projects, Goals, Events, Home, Today, and Review—then add the remaining modules against the same shared contracts.
