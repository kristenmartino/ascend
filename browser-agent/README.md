# Private draft recovery

The signed-in applicant can open Review → Open saved drafts. Opening a version only reads the owner's cloud copy. It does not contact an employer or a writing model. The short identifier and saved timestamp distinguish separate versions of a role. The viewer verifies the packet and each PDF before offering downloads.

A separate paid preparation action uses the current saved posting and profile. Public company and department evidence, independent critique, revision and factual review precede the private save. The normal metered AI service checks and reconciles each stage. An unsuccessful run never replaces an existing version. Check saved versions and the usage ledger before starting another paid run. This action only writes materials. Standalone comparisons and local previews remain separate.

Install drafts.sql once on the same database as career_profiles. The owner is the authenticated member. No service role, shared job field, public bucket or permanent document link is used. The table grants authenticated owners select and insert. No update or delete is available through the client. Roll back the web reader independently and keep all private versions.

For a hosted browser run, inject cloudStore with the owner's current authorization into the shared writer and storedPreparation on the trusted host. With a fresh applicant context, store.restore checks the profile, posting, document bytes and prior history. Keep the store and authorization outside the disposable worker. Saved form fields are review evidence. Recheck all current values against a fresh form. Do not reuse a portal session, an old control ID, a signature or a submission approval. A browser review may be preserved as a new version using saveReview. A saved version is never evidence of submission.

The local file adapter is for a private, durable host outside source control. Its owner-only files contain readable application data. Never use local serverless storage for live drafts.

### Reviewed delivery

Opening a version remains read-only. The separate readiness check binds a short review window to the applicant, login, workspace, private version, history generation, observed form and verified account. On Approve & Submit, the service repeats readiness checks even when the five-minute review has expired. It verifies the original signed snapshot again under the database locks before claiming one run. This requires the same recent login and unchanged review. Expiry never triggers a background action, renews a login or reopens an existing run. No scheduler can initiate it.

Install review/browser.sql after the account vault, history, private drafts and review migrations. Then apply review/browser-epoch.sql in one transaction as the database operator. The journal owner takes the shared lock for the private approval function. Test with different owners for the approval function and journal table. Only the operator records a verified field inventory and normalized final review digest for an exact version in application_review.browser_form. Store these private observations outside source control. A newly generated version, unsupported portal or missing inventory cannot send. This release handles a résumé-only Workday form with no prior tracker match. A new field, a changed review, an existing application or a human challenge stops the run. Never convert a failed or disconnected run into a retry.

Use the restricted runtime for browser_gate only. Only a confirmed response and matching signed-in page can record a receipt. The tracker uses the private draft digest. The applicant reopens the original in Review. A tracker conflict after receipt needs record repair. Global holds, private history and submitted materials must survive rollback. Revoke execute on the new function and revert the web release to disable this entry without deleting evidence.

### History and stop reasons

On a reviewed browser run the worker evaluates the signed-in history inside the private browser. Empty history or a complete list of identifiable, unrelated roles permits the normal start path. One clearly identified draft requires a matching resume action at the exact posting. The browser cannot switch from that path to a new application. A partial list, prior application, ambiguous draft, changed history or mismatched account stops before editing. A resumed form still needs every required screen, verified upload and exact final review. Never assume an existing attachment matches by filename.

The approved worker sends fixed failure codes instead of page text. The applicant sees a reason and the file boundary when available. Operational logs contain only the phase and allowlisted code. An interrupted response or reopened record can have less detail. The journal is authoritative for permissions and confirmed outcomes. Never retry on a diagnostic alone.

### Continue application

For a partial draft with operator-verified controls, install review/continue.sql after browser-epoch.sql. Stage the private field inventory without any predicted final summary in draft_progress, bound to the exact owner and immutable draft. No public client can register a form or read the inventory. Keep the previous browser_form and browser_run separate. A draft without verified controls cannot use this path.

The signed-in applicant checks readiness and separately elects one private visit. Continue has its own ticket and record. It can use the verified account once and authorize one résumé upload, with no permission for a final click. It stops before interacting with an assessment or final review. The operator must independently verify any later full form match before the regular approval path can be used. An interruption preserves the visit and does not trigger a retry. Only the terminal stage is saved. Instructions are shown to the owner in the active response.

Roll back the frontend independently and revoke execute on application_review.continue_draft(uuid,uuid,text,bigint,uuid,text,text) from ascend_delivery_runtime. Retain all draft and delivery records.

### Signed-in handoff

Install review/takeover.sql after continue.sql. A completed, unused-for-submission draft visit can leave the original signed-in page available to its owner in **Take over browser**. Only a separate, explicitly authorized operator action can retire a finished visit after its window closes. Never delete or automatically retire a visit to allow another run. Recheck identity, version, packet, original history, pauses and permission before any new visit.

There is no remote desktop port. The authenticated service resolves the existing, non-resumable machine by its private visit ID and rechecks the original login, workspace revision and account on every action. The user can scroll, enlarge the view, and open local instruction disclosures. No password, cookie, public session URL or screenshots go to the planner. Frames are transient and displayed only to the applicant. The draft page blocks new requests at handoff. Start, answers, submission, credentials, provider launches, other tabs and navigation are outside this mode. Return to Ascend drops the current frame and checks the step again. It does not repeat preparation or approve a send. Close ends control and stops the machine. Access expires within 30 minutes of the Ascend sign-in and cannot outlast the private machine.

Rollback by reverting the web change after closing active sessions. Retain the private visit history and unique current-visit index. Do not restore a function that reads retired visits as current.
