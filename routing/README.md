# Model selection for application drafting

Refs #55, #105 and #21. The controller selects the task from the active editor, question constraints and requested action. A stage sets its persona before the model sees any input. Prompt text, posting text and saved preferences cannot name a backend. The selected label and role appear in the editor. The automatic package action appears only with a configured writer, critic and installed device model. Explicit on-device review stays local.

| Work | Preferred model | Decision |
| --- | --- | --- |
| Routine answers, line edits and document prose | GPT-6.2 Sol Medium | Low-cost choice from the answer study and later document comparison |
| Professional answer up to 165 characters | Gemini 4 Hydrogen High | Matched the short pilot constraint. This proposed threshold takes precedence over complexity. Normal length checks still apply. |
| Multipart answers, coordinated edits or application review | GPT-6.3 Astra Max | Strongest ready-answer count in the matched short list. Multipart detection uses question count and linked asks. |
| Whole package with zero or one question | Sol writer, Astra critic, Sol revision and focused correction | Provisional independent critic with a fresh session |
| Whole package with multiple questions | Astra writer, Sol critic, Astra revision and focused correction | Provisional policy for a single combined package. Individual answer limits still block unsuitable drafts. |
| Research, evidence selection, personal explanations, choices, raw saved answer fields and final package audit | Browser only | Existing personal exclusions and local checks remain in force. Direct posting and salary lookups avoid generation. |

The saved answer pilot compared 15 configurations initially and six in the matched follow-up. Astra Max received six Good drafts and Sol Medium five across seven drafting requests apiece. The results did not establish a winning critic. The 15-role document comparison informed Sol selection. These are policy choices based on small fictional studies. They do not predict quality for a new job.

## Boundary

The standard app supplies no hosted credentials, transport or consent. It uses the existing browser model when a preferred connector is absent. A failed or denied request never triggers an alternate hosted model. The app still requires user acceptance and the existing evidence, style, freshness and submission checks. A model cannot approve or submit an application.

The integration point is ModelContext. The scoped router accepts only the listed model and effort pairs. The gateway builds the frozen pilot request envelopes and requires an authenticated actor supplied by its host, explicit authorization for each exact request, reservation, exchange and metering functions. Each session is single-use. It has no default network function. The synthetic host is confined to a disposable test build and the reserved test origin. It supplies fictional responses and records identifiers without logging prompts.

Before any live hosted integration, a trusted server must independently authenticate, verify the same route and data scope, obtain exact preview consent, check current contracts and prices, atomically reserve the shared cost and quota, reject replay and reconcile uncertain charges. The local call count cannot enforce a cross-session budget. Keep credentials out of the tab. This patch supplies no live endpoint or access to a provider.

## Offline verification

Use Node 24, the locked dependencies and Chrome. Run the following inside a clean isolated checkout. The fixture script creates a fresh temporary app from tracked files, mounts the synthetic provider around the real dashboard and package panel, and prints the path. The normal build does not import that test entry point.

```sh
node --test routing/*.test.mjs
sh routing/build-fixture.sh
NEXT_PUBLIC_SUPABASE_URL=https://ascend-test.invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fixture npm run build
ASCEND_REVIEW_TEST=1 node --test review-browser.test.mjs
node quality/browser.mjs
ASCEND_TEST_CHROME=/path/to/chrome npm test
```
