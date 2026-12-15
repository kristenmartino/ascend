# Ascend private day planner

The Planner tab uses the current Ascend session. Apply planner.sql once after schema.sql on a new Supabase project. Disable the UI with NEXT_PUBLIC_ASCEND_PLANNER=0 and rebuild. Never expose a service key to this client. Removing membership blocks access. Deleting the Auth user cascades to the user's plans.

Each plan is a single owner/date row. Owner defaults to auth.uid(). Only authenticated members can select their rows. They can insert date and data and update revision and data. Writes include the version the user loaded. A zero-row update requires a reload. Job suggestions use the workspace already loaded and never update the pipeline. Job actions remain in the existing role dialog.

## Calendar updates

Choose Update calendars, copy the request to an assistant with authorized calendars and paste its JSON reply. The update is a complete snapshot for one Eastern date. Timed intervals are half-open pairs of minutes since local midnight. Convert each endpoint using America/New_York, clip cross-midnight appointments per day and omit cancelled, declined and free items. Distinguish all-day holds from timed appointments. Pull timed intervals separately when a full-day hold obscures them. Leave the previous snapshot in place if any source fails.

    {
      "date": "2026-12-16",
      "checkedAt": "2026-12-15T13:00:00Z",
      "personal": {"busy": [[600, 630]], "hold": false},
      "work": {"busy": [], "hold": false},
      "outlook": {"busy": [], "hold": false}
    }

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
