# The Ultimate Master Planner — Phase 5 Beta QA Report

Date: 2 October 2026  
Live beta: https://docs.google.com/spreadsheets/d/1rypAVNCqBNN6yRn7exJ2T5L76bSjbkicOeqXenKutNY/edit

## Outcome

Verdict: ready for guided beta testing.

The workbook passed the internal functional and visual review. The desktop experience is clear and stable. The standard Google Sheets web layout compressed the Today dashboard at phone width, so Phase 5 adds a dedicated `07_MOBILE` quick view for the essential daily workflow.

## Improvements implemented

- Added `07_MOBILE`, a four-column view designed for phone-width use.
- Included the three current priorities, due count, overdue count, low-energy options, scheduled minutes, available minutes, workload, recovery guidance, and links to Capture, Week, Review, and Home.
- Added a Mobile link to the navigation row of all user-facing sheets.
- Converted the setup checklist from text symbols into interactive Google Sheets checkboxes.
- Reduced the promised setup time from 15 minutes to 10 minutes.
- Added essential-first guidance so new users do not feel required to configure all eight hubs immediately.
- Added warning protection to hidden list, calculation, automation, and archive sheets.
- Retained the `Africa/Cairo` spreadsheet timezone and English locale.
- Recorded the update as version 0.3 in the workbook changelog.

## Verification completed

- Confirmed the workbook contains 46 sheets after adding the mobile view.
- Confirmed `07_MOBILE` is positioned after Focus and freezes its first four rows.
- Confirmed mobile formulas return the same values as Today.
- Confirmed navigation links and quick links are preserved.
- Confirmed setup cells use Boolean checkbox validation.
- Confirmed the phone-width view fits the essential content without horizontal scrolling.
- Confirmed no visible formula errors in Start, Home, Today, Mobile, or Review.
- Visually reviewed the updated Start and Mobile sheets.

## Accessibility findings

- Statuses use words and values, not color alone.
- The mobile view uses larger labels, short sections, and a consistent reading order.
- Links are underlined and labeled with their destinations.
- The three-priority limit, low-energy count, and restart guidance support users with attention and executive-function difficulties.
- Google Sheets itself controls keyboard and screen-reader behavior. Users who rely on a screen reader should enable Google Sheets screen-reader support.
- The presentation sheets use merged cells. They work visually but are less ideal for some screen-reader workflows. The database sheets remain structured tables and provide a more linear alternative.

## Guided beta test

Use the planner normally for three to seven days. Record friction, not only errors.

Test these five journeys:

1. Capture an unstructured thought in under 10 seconds.
2. Build the top three priorities in under two minutes.
3. Use `07_MOBILE` from a phone without needing the desktop dashboard.
4. Return after missing at least one day and restart without clearing the backlog manually.
5. Complete a weekly review and choose the next priorities.

For each issue, record:

- Screen or sheet
- What you were trying to do
- What caused hesitation or confusion
- What you expected to happen
- Device used
- Severity: blocker, frustrating, or minor

## Remaining limitations

- Google Sheets cannot provide the fully responsive, animated experience planned for the future website.
- Email reminders and scheduled automations remain disabled.
- The live beta still contains demonstration data to make formulas and dashboards visible during testing.
- A clean customer master should be produced after the guided beta fixes are approved.
- The final product name remains open for the delivery phase.

## Phase 5 exit criteria

Phase 5 can close when testers can complete the five journeys without a blocker, the important actions remain understandable on phone and desktop, and no recurrent confusion appears in onboarding, Capture, Today, Mobile, or Review.
