# Disconnected SQLite experiment

Node 24.18.0, built-ins only. Run `node --test workday/*.test.mjs` from the repository root. The tests use disposable directories and start local Node subprocesses for contention and abrupt exit. Nothing imports this store from the application. No real identity, network, credentials, migrations, UI or activation.

## Fixture boundary

Use an absolute disposable path and explicit exclusive creation with `new Store(path, {create:true})`. Reopen with `new Store(path)`. Missing files and invalid schemas fail. Never use create as a recovery fallback. Use the test's event factory. Member, employer, mailbox, source, event ID, role and logical time are synthetic. The lowercase mailbox alias stands in for a filing address. Only confirmed fixture receipts, sign-in outcomes, single-role dashboards and task observations are modeled. A receipt fixture implies confirmation unless explicitly contradicted. Multiple roles on one mailbox require a complete dashboard outside this prototype. Extra identity fields are refused. Raw observations, navigation, free text and links are excluded.

## Recovery contract

BEGIN IMMEDIATE precedes every decision. State version, reducer events, alert rows, replay evidence and retention changes commit together. Retry BusyError with the identical envelope. Only ack=true allows acknowledgment. On a hold or error retain the original upstream. No input queue is implemented. A review retry must match the exact normalized input, and reruns the reducer without overriding it. A corrected event does not clear a different review. No automatic linking or dismissal.

The newest 1,000 outcomes and history rows are retained separately. Exact replay proof stays resident up to 4,096 accepted observations across the file. Duplicate results after detail expiry carry first=null. Alerts and reviews each cap at 256. Lower limits can be persisted at creation. Capacity prevents new writes to the full category, with no acknowledgment. Evidence is never recycled to regain space. Counts detect missing proof rows but cannot detect a consistent rollback of the entire file. These are logical row limits, not a disk quota.

This is a single-host scratch experiment. Durable upstream custody, retention and review resolution policy, real authorization, tamper detection, backup recovery and production storage remain outside scope. Preserve submission holds, pauses, exclusions, quarantine and human review.
