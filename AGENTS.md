# Working on Ascend

Start with the [coordination issue](https://github.com/kristenmartino/ascend/issues/21), the assigned task, [Setup.md](Setup.md) and [Backlog.md](Backlog.md). If an issue is unavailable, state which details you could verify. Check the current default branch, relevant PRs and working tree before editing. A task to build or test software does not authorize a real application.

## Ownership

| Owner label | Workstream | Main areas |
| --- | --- | --- |
| `owner:core` | Coordinating chat | Priorities, saved facts, history, identity, analytics, integration and releases |
| `owner:automation` | Dedicated automation chat | Employer forms, diagnostics, approval checks, delivery, receipts and manual handoffs |
| `owner:materials` | Application materials chat | Application discussion, answer drafts, résumé and letter editing |
| `owner:profile` | Profile chat | Evidence quality, profile format, qualifications and examples |
| `owner:review` | Independent read-only review | Return findings in chat for Core to triage |

Work on the assigned issue only. The labels describe responsibilities and confer no additional access. The review assignment is read-only. An agent should never start other workstreams on its own.

## Coordination

1. Check the issue and linked changes for work already in progress. Preserve unrelated edits. Use a fresh branch from current `main` and an isolated checkout or worktree for concurrent work. Use a descriptive name such as `automation/24-employer-handoffs`.
2. Keep one task per branch and PR. Prefer focused modules. For overlapping changes to `Workspace.tsx`, `DailyQueue.tsx`, `Questions.tsx`, shared schemas or workflow rules, agree on ownership or isolate the change before integrating. Never force-push someone else's branch.
3. Exercise the acceptance criteria and applicable checks in [Backlog.md](Backlog.md). Include a regression test when fixing a defect. Use the PR template and reference the issue with `Refs #number`. Leave evidence of skipped or incomplete checks.
4. Core coordinates review, merge and deployment. Follow the release instructions for the specific task. Check for new commits on main and retest affected areas before merging. Verify the deployed revision and close the issue only after its acceptance evidence is recorded. For review-only work, Core triages findings and records follow-up issues.

## Application and data boundaries

- Use synthetic data, isolated test accounts and intercepted browser fixtures. Keep credentials, real profile files, résumés, answers, private exports, messages, employer URLs containing identifiers and unredacted screenshots out of the repository and PRs.
- The shared pipeline contains answer preferences and submitted versions. Owner-scoped records include private history, notes and messages. Keep each audience intact. Preserve original evidence and flag missing or conflicting values. A current preference is never proof of a past answer.
- Keep inspection read-only and separate from applying. Approval belongs to the reviewed version. Preserve the explicit Apply action, destination and form checks, version and revision guards, answer confirmation and receipt verification.
- Keep login, verification, consent and personal decisions with the applicant. Do not bypass protected steps or retry uncertain submissions. Use a mocked sender to test retries and concurrent writes.
- AI proposes edits for human review. Preserve source limitations and scope. Do not generate unsupported claims or modify the user's underlying profile as part of testing.

## Repository map

- Application flow — `Workspace.tsx`, `DailyQueue.tsx`, `daily.mjs`, `workflow.mjs`, `ApplyPanel.tsx`.
- Inspection and delivery — `check-form.mjs`, `assist.mjs`, `employer-questions.mjs`, `employer-browser.mjs`, `form-browser.mjs`, `application-service.mjs`, `delivery.mjs`, `pages/api/apply.ts`.
- Answer reuse and editing — `answer-memory.mjs`, `us-work.mjs`, `screening.mjs`, `Questions.tsx`, `SavedAnswers.tsx`, `application-chat.mjs`, `review-ai.mjs`, `project-comparison.mjs`.
- History and permissions — `archive.mjs`, `SubmittedArchive.tsx`, `career.mjs`, `CareerHub.tsx`, `career-store.mjs`, `Dashboard.tsx`, `schema.sql`, `career.sql`, `planner.sql`.
