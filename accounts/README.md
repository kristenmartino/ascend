# Employer account storage

A private registration is keyed by member, exact HTTPS origin and employer tenant. Use the opaque reference after matching the application mailbox and the current verified destination. Keep one account per employer site across openings. An existing account needs its own verified reference. No guessing, reset, credential reuse or change to 1Password.

Use a separate restricted schema and the managed Supabase Vault extension. The password is generated and encrypted inside the database. Only a trusted operator can provision entries. A worker can receive the single approved entry once. Do not expose the schema or the decrypted view to clients. Rotate an individual credential with its provider when needed. Removing the Ascend reference alone cannot close the provider account.

A staged entry is distinct from a request, pending verification and signed-in confirmation. Commit requested before native action. Resolve ambiguous outcomes manually. Never infer application permission or a successful application from a login. Confirmation links stay outside scheduled inbox checks and model inputs. Verify the active request and corresponding account before using an activation message. Human challenges and policy decisions remain separate.

## Unattended account tasks

Apply install.sql once and then worker.sql and consent.sql in a transaction. Provision the dedicated runtime password through sensitive production configuration only. It has no direct table access. Only the trusted operator may insert a single short-lived task after checking membership, authorization, site, mailbox and reference. The cron consumes one job with no request parameters. An idle tick never starts a browser. The two-minute worker and ten-minute Outlook schedules are independent.

- Rehearse runs with networking denied after setup, disposable site and email, and no user credential. Separate Chromium processes handle registration, link activation and fresh login.
- Login requires an already verified vault reference and the exact approved careers homepage. Success requires the expected signed-in mailbox and account marker.
- Register requires a newly reserved reference, a digest of the approved complete consent labels and the exact expected sender and subject. It can only verify a unique, fresh first-party activation link from the one matching Inbox message. Outlook previews may truncate the link. The worker rechecks sender, recipient, immutable ID and time before using the full message. A sign-in page after activation requires a separate fresh login and identity proof. If absent, ambiguous, expired or challenged, leave the record for review.

The shared executor owns portal continuity and identity checks. The bounded Workday adapter supports English account forms only. A task never opens a posting, prepares an application or grants a send. No browser profiles, screenshots, secrets, inbox messages or page text belong in diagnostics. Do not requeue a stopped task. Check the original portal and vault state before deciding on a new authorization. To pause, stop enqueueing and disable the dedicated login after checking for running work. Revert only this route and schedule, retaining the private audit and independent mail monitor.

The operator records a direct applicant instruction in approved_by and permitted on the same row as the expiring account reference and destination. Record login alone for a single sign-in. Registration needs explicit approval of all three actions and reviewed terms. A general request to monitor mail or access an application is insufficient. No live registration is approved by this release.
