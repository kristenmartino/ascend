# Model selection for application drafting

Refs #55, #105 and #21. The controller selects the task from the active editor, question constraints and requested action. A stage sets its persona before the model sees any input. Prompt text, posting text and saved preferences cannot name a backend. The selected label and role appear in the editor. The automatic package action appears only with a configured writer, critic and installed device model. Explicit on-device review stays local.

| Work | Preferred model | Decision |
| --- | --- | --- |
| Routine answers, line edits and document prose | GPT-6.2 Sol Medium | Low-cost choice from the answer study and later document comparison |
| Professional answer up to 165 characters | Gemini 4 Hydrogen High | Matched the short pilot constraint. This proposed threshold takes precedence over complexity. Normal length checks still apply. |
| Multipart answers, coordinated edits or application review | GPT-6.3 Astra Max | Strongest ready-answer count in the matched short list. Multipart detection uses question count and linked asks. |
| Whole package with zero or one question | Sol writer, Astra Medium critic, Sol revision and focused correction | Bounded independent critique in a fresh session. Max exhausted the shared reasoning and text allowance in testing. |
| Whole package with multiple questions | Astra writer, Sol critic, Astra revision and focused correction | Provisional policy for a single combined package. Individual answer limits still block unsuitable drafts. |
| Research, evidence selection, personal explanations, choices, raw saved answer fields and final package audit | Browser only | Existing personal exclusions and local checks remain in force. Direct posting and salary lookups avoid generation. |

The saved answer pilot compared 15 configurations initially and six in the matched follow-up. Astra Max received six Good drafts and Sol Medium five across seven drafting requests apiece. The results did not establish a winning critic. Only package critique uses Astra Medium. Astra Max stays registered separately for its other tasks. Changing effort invalidates the old quote. The 15-role document comparison informed Sol selection. These are policy choices based on small fictional studies. They do not predict quality for a new job.

## Hosted pilot

Signing in as the designated applicant enables hosted drafting after an authenticated status check. This check sends no prompt to a provider. **Use on-device AI** turns it off for this tab. Ask AI, application chat and automatic package review send eligible requests for this applicant without a separate confirmation. A package can use multiple paid stages, including writing, critique, revision and a focused correction. Opening the workspace starts no paid job.

Other members start on device and can choose **Enable hosted drafting** if authorized. They inspect the exact provider request and its maximum reservation. **Cancel** sends nothing to the provider. **Send once** authorizes that body for up to two minutes. Personal decisions, lookups, raw saved-answer text, private desktop writing, evidence search and final package audit stay local. The line editor withholds career-profile examples and prior turns. Chat shares editable current passages, the posting and current instruction, omitting history and screening answers. An explicitly requested package uses selected evidence and may include employment and education. Check the material before starting a hosted task. Model suggestions need human review and cannot approve or submit an application.

The only hosted entry point is POST /api/draft on the production origin. The client requests a quote by digest. Automatic mode requires the designated applicant’s confirmed account on the server at status, quote and dispatch. The mode is bound to the signed quote and the account is checked again after reservation. The server validates the verified Supabase subject, explicit allowlist and current membership, signs the body digest, model, amount, subject, expiry and nonce, and re-creates the exact body and route on dispatch. Requests are text only with fixed provider URLs, storage disabled, redirects refused, output caps and no automatic retries. Provider retention rules can still apply. Client credentials never include a model key. Only the server sends to the model. Preview builds cannot activate the service.

Ascend has no cumulative spending limit. Each $10 of shared lifetime usage produces an in-app alert. Usage includes retained unverified maximums, shown separately. Pending reservations block new requests until resolved and cannot trigger a milestone. Status, quotes and settlements return the current total. Authorized members see undismissed alerts at sign-in even when using on-device AI. Reading spending never turns on a provider. Dismissal applies only to the signed-in member and never authorizes a request.

Count in ten-millionths of one USD. The maximum reservation includes one input token per serialized byte plus 1,024 overhead tokens and the requested output allowance including reasoning. Astra package writing and critique allow up to 7,680 tokens, reduced for long inputs to keep each quote at or below $0.43. These two stages allow 180 seconds for generation. A new allowance requires a fresh quote. Other requests retain 2,048 or 4,096 tokens. Standard short text rates per million tokens were checked December 17 at [OpenAI](https://developers.openai.com/api/docs/pricing) and [Google](https://ai.google.dev/gemini-api/docs/pricing) and are pinned in packet.mjs. Recheck before a rate or SKU change. Cached input counts at full cost. This is an application ledger. Invoices, taxes and use outside this service are separate.

### Operator procedure

Use an isolated deployment and keep all provider keys and the signing key out of source, browser settings and logs. Install budget.sql once in a fresh namespace. For the original $10 installation, apply [upgrade-budget.sql](upgrade-budget.sql) once with the matching app release. For an existing $30 ledger with the unverified marker, apply [upgrade-alerts.sql](upgrade-alerts.sql) once with this release while no request is pending. It checks the old function and ledger totals, preserves all calls and widens the counter. New installs already include these changes. Older builds cannot request a balance after the upgrade. If reverting, disable hosted drafting until a compatible build is restored. Initialize one pool using only the hex SHA-256 of the hex HMAC-SHA256 of the text ascend-ledger-v1 keyed by the server signing string. Missing provisioning blocks all dispatch. Set ASCEND_AI_OPENAI, ASCEND_AI_GEMINI, ASCEND_AI_SIGNING_KEY (64 lowercase hex characters) and ASCEND_AI_MEMBERS (confirmed allowed UUIDs) as sensitive production-only variables. Enable with ASCEND_AI_ENABLED=1 and NEXT_PUBLIC_ASCEND_HOSTED=1. Confirm a single pool with matching proof, reviewed opening balance, no unresolved calls, revoked anonymous execute and no direct member table access. Never reinstall, reset or silently refill an existing pool.

The database locks the pool for each transaction. Only one paid call may be outstanding. A reservation consumes the nonce. A pre-dispatch expiry cancels the unused reservation. An uncertain dispatch keeps the full reserve and stops the next request. For a lost reply, look up that exact nonce and verify provider usage before resolving a pending row. Do not send again. Record a confirmed charge only once. If usage cannot be determined, retain the reservation. An operator with explicit approval for that one request may close it at its full maximum and set unverified_maximum to true in the same transaction. Preserve pool spending. Report those amounts separately from metered usage. Existing installations need [the marker column](upgrade-unverified.sql) once before such a closure. No automatic closing or retry is enabled. Disable with ASCEND_AI_ENABLED=0 and redeploy or revert to the prior release. Preserve the ledger and all submission and receipt pauses through rollback.

Astra can take up to 90 seconds at the provider. Its browser dispatch allows 125 seconds inside the 130-second function. Other provider requests retain their 35-second wait. Each ticket expires two minutes after the quote. For failures after reservation, the server records the stage, model, elapsed milliseconds, a digest prefix for the request and, when available, a failure category and HTTP status. Logs exclude request and response content, account details and provider error messages.

For the Astra package writer and critic, distinguish unusable output from unknown usage. The writer supplies a structured package. The critic supplies plain text. An explicit output limit can consume reasoning tokens without returning a draft. Count reported output once. After verifying the model, tier, envelope, token bounds, totals and reserve, settle measured usage once even if the response hit its output limit or the text is unusable, including a structurally incomplete package. Return a content-free 422 only after settlement succeeds. Discard the text and stop the workflow. Do not advance to another stage, repeat the request or infer consent. Preserve the original preview. See the [output limit guidance](https://developers.openai.com/api/docs/guides/reasoning#allocating-space-for-reasoning).

Unknown completion reasons, inconsistent metering, ambiguous messages and missing settlement confirmation retain the reconciliation warning. Never infer zero cost from a missing answer. A lost settlement acknowledgment may already have committed. Inspect that request without retrying. These rules apply to new responses only.

## Offline verification

Use Node 24, the locked dependencies and Chrome. Run the following inside a clean isolated checkout. The fixture script creates a fresh temporary app from tracked files, mounts the synthetic provider around the real dashboard and package panel, and prints the path. The normal build does not import that test entry point.

```sh
node --test routing/*.test.mjs
sh routing/build-fixture.sh
NEXT_PUBLIC_SUPABASE_URL=https://ascend-test.invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fixture NEXT_PUBLIC_ASCEND_HOSTED=1 npm run build
node routing/quote-browser.mjs
ASCEND_AUTO_FIXTURE=1 node routing/quote-browser.mjs
ASCEND_REVIEW_TEST=1 node --test review-browser.test.mjs
node quality/browser.mjs
ASCEND_TEST_CHROME=/path/to/chrome npm test
```
