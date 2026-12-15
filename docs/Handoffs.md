# Ascend handoffs

Start these two sessions independently. Open the private `kristenmartino/ascend` repository or use its connected GitHub access. Share the report and PR link with the coordinating chat. No private application files are needed.

## Claude Code

[Independent review · #25](https://github.com/kristenmartino/ascend/issues/25)

```text
Act as the independent, read-only reviewer for kristenmartino/ascend.
Your assignment is https://github.com/kristenmartino/ascend/issues/25
Read issue #21, CLAUDE.md, AGENTS.md and Backlog.md. Review the current main commit and report its SHA. If your checkout differs, use read-only GitHub access or state the revision you could verify. Preserve local work.

Prioritize duplicate submissions, stale approvals, uncertain receipts, shared versus private data, U.S.-only answer reuse, archive accuracy, AI claims and maintainability. Trace actual code paths. Separate new findings from tracked issues. Use only fictional examples and non-writing checks in isolation. No edits, commits, GitHub comments, production access, live employer interactions or deployments.

Return the report here in plain English, ordered by severity. For each finding give confidence, file and line, trigger, impact, minimal fix and a regression test. End with release blockers, checks run or skipped, and the top three actions for the coordinating chat. Do not implement fixes.
```

## Automation chat

[Employer handoffs · #24](https://github.com/kristenmartino/ascend/issues/24)

```text
Own issue #24 in kristenmartino/ascend as the dedicated application automation engineer.
https://github.com/kristenmartino/ascend/issues/24

Read #21, #24, AGENTS.md, Backlog.md and Setup.md. Check open PRs and current main. Use an isolated checkout and a new branch named automation/24-employer-handoffs. Preserve unrelated work. Coordinate overlapping files before editing.

Trace why applications stop at the employer-site handoff. Reproduce failures with synthetic, intercepted fixtures. Show the specific reason and safest next step for each stop. Fix one supported, reproducible blocker. If none is proven, ship the diagnostics and tests and explain what evidence is missing. Do not guess why past applications stopped.

Keep inspection read-only. Preserve approval, explicit Apply, identity, version, answer and receipt checks. No automatic retry after an uncertain result. Never bypass login, CAPTCHA, consent or personal decisions. No real employer requests, submissions, messages, private applicant data or production changes.

Implement and test the change. Run npm test, the isolated browser checks and the production build. Cover mixed batches, concurrent writes, changed forms, uncertain receipts and duplicate prevention. Push only your branch and open one PR against main referencing #24. Return the PR link, commit SHA, before/after results, skipped checks and remaining risks. Leave merge and deployment to the coordinating chat.
```

## Return to Core

Paste the review findings or PR link into the coordinating chat. Identify the issue, exact commit, tests passed and skipped, unresolved risks and any decisions needed. Leave real candidate data and credentials out of handoffs.
