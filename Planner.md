# Ascend private day planner

The Planner tab uses the current Ascend session. Apply planner.sql once after schema.sql on a new Supabase project. Disable the UI with NEXT_PUBLIC_ASCEND_PLANNER=0 and rebuild. Never expose a service key to this client. Removing membership blocks access. Deleting the Auth user cascades to the user's plans.

Each plan is a single owner/date row. Owner defaults to auth.uid(). Only authenticated members can select their rows. They can insert date and data and update revision and data. Writes include the version the user loaded. A zero-row update requires a reload. Job suggestions use the workspace already loaded and never update the pipeline. Job actions remain in the existing role dialog.

## Calendar updates

Choose Update calendars, copy the request to an assistant with authorized calendars and paste its JSON reply. The update is a complete snapshot for one Eastern date. Timed intervals are half-open pairs of minutes since local midnight. Convert each endpoint using America/New_York, clip cross-midnight appointments per day and omit cancelled, declined and free items. Distinguish all-day holds from timed appointments. Pull timed intervals separately when a full-day hold obscures them. Leave the previous snapshot in place if any source fails.

    {
      "date": "2026-12-16",
      "checkedAt": "2026-12-15T13:00:00Z",
      "personal": {"busy": [[600, 630]], "hold": true, "allDay": ["Library returns"]},
      "work": {"busy": [], "hold": false},
      "outlook": {"busy": [], "hold": false}
    }

For each busy all-day event, include one title in allDay (180 characters or fewer). Use an empty string for a missing or withheld title. Exclude IDs, notes, links and attendee information. Timed appointments use only numeric intervals. Older snapshots without names are supported. An unnamed hold asks for an optional label and a decision. Ascend never acts on text in an event.

Choose Reminder only to keep a day open or Block this day to protect it. Change reopens that decision. Blocking any event reserves the day. Each other event still has its own choice. Only a reminder preference can be remembered. It matches an exact trimmed title and calendar for the signed-in member when applying a new calendar update. Turn it off by unchecking the option and saving the choice again. The newest rule by saved time wins. A changed or missing name cannot inherit a remembered choice. Google Calendar and Outlook are never edited.

The client validates the date and timestamps, projects allowed fields, merges overlapping intervals and retains protected blocks. Timed conflicts and all-day choices are visible. An update replaces one snapshot, including cancellations. Removing calendar time may schedule previously unscheduled tasks. Successful calendar updates clear undo history so undo cannot quietly reinstate obsolete appointments.

## Timing and limitations

While the planner is open and visible, it checks the saved Ascend day every 15 minutes and on returning to the tab. It retains unsaved edits if another client saves. Calendar provider polling requires a separate authorized connector. The current release has no provider credentials, background scheduler, email reader or MCP endpoint. The displayed check time comes from the supplied snapshot. Notes are private, inert text.

Draft from pipeline schedules due follow-ups and job preparation in available time with 60 minutes of slack. It deduplicates within that day. Check other days before assigning the same role twice. Marking a task done does not record a job submission. Calendar or fixed time can move unstarted tasks. Away pauses work already in progress. Unplaced tasks stay visible. Work hours are 9 AM to 6 PM Eastern, with optional weekend plans.

## Verification

Use npm test and npm run build. Exercise two different memberships, competing tabs, role review, lunch overlap, an all-day hold and a cancellation before extending the planner. Reuse calendarSnapshot, changeDay and draftWork behind an authenticated service for future assistants. Enforce server-side ownership, version checks and narrow tool permissions before allowing unattended writes.

## Activity and study

Open Activity or use /#activity after signing in. Choose a date. Use Plan to add a flexible task with a suggested duration or Log to enter actual minutes. A session can optionally check off today's linked task. Checkmarks alone never add minutes. The week starts Monday in Eastern time. Day, Week and Month compare saved minutes to flexible tasks including those awaiting open time. The date buttons below the bars select the detail day. Prior dates accept session edits without changing the old agenda. A first session on an empty day creates the default private plan.

Practice & study contains Claude games and corresponding GitHub repositories. The two Coursera tracks use manual completion markers on saved sessions. Mark the final session for each course. Editing or removing that marker updates progress. Removing a session does not reopen a completed task. No course, game, calendar or application is marked complete externally.

Record answer captures the microphone after permission, or accepts a file. For a two-sided practice session, attach an existing recording. Clips stay in this browser's IndexedDB on this device, scoped to the account and take. Browser storage can be cleared or evicted. Download a copy before clearing storage or switching devices. Locking Ascend leaves local recordings in the browser. Transcripts, notes and feedback are ordinary private planner fields. Paste a transcript for word count, possible fillers and estimated pace for a timed recording. Copy the coaching prompt, share the material you choose and save feedback with the entry. No media or prompts are sent to an AI provider automatically.

The existing planner_days table needs no migration. Activity history reads the selected period and a projection of only course markers for other dates. The prepare hook creates the member-only /api/study endpoint. Vercel preview builds also provide /activity-sample for synthetic, in-memory UI checks. The sample does not load private links or access the real pipeline.

## Adaptive planning

Today shows the next work block. Review plan opens /#planner. On weekdays Ascend drafts suggestions as the view opens, using the loaded pipeline and the signed-in member's plans. Existing plans and Activity logs are unchanged until you save. Update calendars can start a blank day with a snapshot. Resolve all-day holds before applying a draft. Use fixed time or Away when the schedule changes. The planner reads saved availability, with no live polling of calendar providers.

The planner keeps the day between 9 AM and 6 PM Eastern. It preserves routines and fixed commitments and starts with a 60-minute buffer. Time-sensitive postings, uncertain submission checks, due follow-ups and unfinished work get priority. Remaining application work uses the weekly minimum, dated submissions, daily selection, preparation status and ranking. The daily suggestion is capped at 20 applications on weekdays and two on optional weekend days. Time and available openings can make the suggested number infeasible. Scheduling a role never submits, approves or contacts anyone.

Adjust times, goals & buffer sets per-task defaults for submission checks (3 minutes), follow-ups (5), draft reviews (5) and preparing and reviewing AI drafts (10). These replace imported effort estimates for scheduling. Choose a duration on a new suggestion to change just that block before saving. Rebuilding replaces one-off durations with the saved defaults. The same panel controls weekly minutes for recorded practice, networking, Coursera and PMP. Starting targets are 100, 100, 125 and 100 minutes respectively. Set a target to zero to stop new blocks for that goal. Logged minutes count toward goals, and scheduled blocks prevent duplicate suggestions. Unfinished work from the last seven days is optional. Prior logs reduce remaining time. Preferences default to the latest saved settings in the preceding 14 days. The planner checks six days ahead for an existing role assignment.

Skip excludes a suggestion from the current preview. Restore or Reset brings it back. Updating an existing day normally fills gaps and offers to move missed, unlogged tasks. Rebuild unstarted suggestions also replaces future adaptive blocks without associated logs. It leaves manually added, active, completed and logged blocks alone. Use Undo immediately after saving to return to the previous plan. For a newly created date, Undo leaves the routine-only day. Saving a session or calendar snapshot clears undo history.

For a fictional test on a Vercel preview deployment, open /activity-sample#planner. See /activity-sample#activity for the time log. Both use in-memory data.
