# Manual Workday tracking

Phase 1 supports a user-initiated check in **Applications → Submitted archive**. It is off by default. Setting `NEXT_PUBLIC_ASCEND_WORKDAY_MANUAL=1` at build time includes the panel and optional reader download. An unset flag or `0` excludes both. A disabled build does not erase private history. No database migration or production setting change is part of this branch.

## Checking an application

1. Sign in to Ascend and open a submitted role with unambiguous evidence. Choose **Connect Workday**. Check the receipt, original filing email, employer and exact job requisition. An application reference identifies a link and cannot substitute for a requisition.
2. Paste the original Candidate Home link when available. **Open Candidate Home** opens a separate tab. Sign in and handle any verification yourself. An expired link can be replaced using **Use confirmation link**, or open the generic Candidate Home link and check the active and inactive lists. Opening a portal does not establish a match.
3. Choose **Check status**. Copy the visible employer name and signed-in address on separate lines, then the My Applications heading and a tab-separated table including requisition and status columns. Include a visible tasks table with requisition, task and optional due date, or a visible “No tasks” line. Omit links and credentials. Alternatively paste the optional reader's result.
   For Cigna, keep “The Cigna Group Careers”, “Job Req”, “My Application Status” and “You have no tasks.” as displayed. Include the final tab if the Action cell is empty. The optional reader handles the table directly. An absent task message leaves tasks unverified.
4. **Review status** shows the proposed change. **Save check** changes only this private record. Confirm the actual task list in Workday before acting on an item. Missing or conflicting rows retain the last result and can be saved as needing refresh. An omitted task list preserves earlier items as unverified. **Sign-in expired** marks a previous result for refresh. A previous check never establishes current portal access.

Example using fictional data and tab-separated headings

```text
Fictional
applicant@example.test
My Applications
Requisition ID	Application Status
R123	In Review
Requisition ID	Task	Due Date
R123	Complete assessment	2026-12-23
```

## Optional Chrome reader

Download the ZIP inside **Check status**, unpack it, open `chrome://extensions`, enable developer mode and select **Load unpacked** with that folder. On a loaded Candidate Home tab with your signed-in address visible, open the extension, enter the exact requisition and choose **Read visible rows**. Review the result before copying it. Paste it within 15 minutes and clear the clipboard afterward. The copy includes the filing address. Remove the unpacked extension when finished.

The reader uses Chrome's [activeTab permission](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) and scripting on a user gesture. It has no background process, persistent site grant, storage, form interaction or network client. It reads a visible English table or ARIA grid in the top document. Supported HTTPS paths end in userHome on tenant.wdN.myworkdayjobs.com or wdN.myworkdaysite.com/recruiting/tenant/site. The reader preserves the whole site path for shared hosts. It cannot read hidden rows or other tabs. If a portal uses a different layout, use the visible text option when the required information is available. Check unsupported or ambiguous cases directly in Workday.

## Evidence and privacy

Treat both paths as applicant-reviewed snapshots. A pasted result is not authenticated employer evidence. An archived posting pins the tenant and site. For The Cigna Group, an official US external posting on jobs.thecignagroup.com pins the requisition and the cigna.wd5.myworkdayjobs.com/cignacareers site. Use the application-specific Candidate Home or login link from the confirmation. The login link must contain only the Workday application ID. For a LinkedIn, SimplyHired or supported company listing, Ascend checks the exact employer against the public portal directory in sites.mjs. Each entry identifies one host and site path. Centene and Centene / WellCare of Kentucky share Centene’s external portal. Ascend checks the seven-digit requisition on supported jobs.centene.com postings. When either record uses a general link, the same member cannot connect the same requisition twice under one site and filing account. Use the original Workday application link unless the employer provides a general Candidate Home. Verify the original filing address and requisition against the receipt. Ascend rejects another record's application link within the same filing account and site. An accepted link alone leaves the portal match unverified until a unique status is reviewed and saved. For other submissions without a posting link, setup requires the exact tenant slug to match the employer name after normalization and explicit receipt confirmation. Unsupported links stop for review.

The existing owner-scoped career_records store writes one versioned v:workday1: record per archive key. The record includes the filing mailbox, employer, role, date, generic site components, requisition, any opaque application ID, last status and check time, up to 30 observed tasks and up to 100 status changes. A full history stops further additions. The panel discards raw input and full links. It does not write credentials, session data, private query strings, raw pages, submission receipts, stage, shared pipeline or counts. A stale revision requires refresh. No polling, inbox access, receipt sync, account creation, application submission, task completion or scheduling is wired.

The reducer checks the selected application in isolation. Other roles on the account are never considered missing. The fictional fixture adapter, legacy snapshots and [SQLite experiment](STORAGE.md) remain separate from the app. No production migrations run.

## Verification

Use Node 24, Chrome for Testing and an isolated checkout with no production configuration. Set ASCEND_TEST_CHROME to the Chrome for Testing executable.

```sh
npm ci
npm test
node --test workday/*.test.mjs
NEXT_PUBLIC_SUPABASE_URL=https://ascend-test.invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fixture NEXT_PUBLIC_ASCEND_WORKDAY_MANUAL=1 npm run build
node --test workday/manual-browser.mjs
```

The post-build test uses an isolated temporary browser profile, the unpacked build artifact and intercepted fictional requests. It requires a Chrome for Testing version supporting Puppeteer extension actions. Set ASCEND_WORKDAY_SHOTS to an output directory for desktop and mobile captures. Rerun the build without the manual flag to check the disabled state.
