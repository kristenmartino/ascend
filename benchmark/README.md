# Blind answer review

This is a separate experiment for Ascend #55. The site links to four scripted practice comparisons at `/answer-review`. Votes belong to that browser and that exact set of answer pairs. Real provider runs use only the fictional examples in `answer-benchmark.mjs` and produce a local offline review. No sign-in, employer interaction, application data, automatic submission, or change to the server's hosted-mode lock is involved.

## Offline verification

Use the repository root on Node 24+ with the project dependencies installed. The CLI defaults to an offline plan.

```sh
node benchmark/run.mjs plan
node benchmark/run.mjs practice
node --test benchmark/score.test.mjs benchmark/formats.test.mjs benchmark/session.test.mjs
ASCEND_TEST_CHROME="/path/to/chrome-headless-shell" node --test benchmark/review-browser.test.mjs
```

Use the normal build and intercepted review checks in Backlog.md. The tests simulate provider responses and counters. They exercise pricing arithmetic, transport formats, candidate screening, stopping and persistence. They provide no quality ranking or observed provider usage.

## A separately authorized paid pilot

Keep live calls out of CI, automated testing, app routes and production. Review availability and API terms for each exact model, including Fable 5.2's 30-day retention. Use an isolated local environment with access to the three APIs. Supply OPENAI_API_KEY, ANTHROPIC_API_KEY and GEMINI_API_KEY through a local secret manager. Do not store keys in a command, repository, browser, review packet or chat. No credential, profile, prompt, or destination file can be passed to the runner. Real data and answer keys are excluded from requests.

1. Run `node benchmark/run.mjs preview pilot` to inspect the exact 60 requests including the prompts, endpoints, model IDs and effort levels. Preview uses no credentials. It prints a fingerprint tied to that plan. This confirms the request scope, not permission to spend.
2. After authorization, use `node benchmark/run.mjs run pilot PREVIEW_CODE` in the isolated local session. Substitute the fingerprint. The four cases cover pipeline debugging, KPI checks, responsibility for a launch and interest in applied AI. Review the usage and output before proceeding. The pilot stops at an estimated cumulative $5.
3. Check `node benchmark/run.mjs status`. Open the saved pilot review HTML before the diagnostics file to keep identities hidden. Use **Export progress** for a backup, especially in browsers that restrict storage on local files. Import it with **Restore** in that same review file. Edits never modify the generated drafts.
4. If the pilot warrants further spending and the remaining work is approved, run `node benchmark/run.mjs preview remaining` and review the separate fingerprint and 420 requests. The explicit command `node benchmark/run.mjs run remaining PREVIEW_CODE` requires a complete pilot and applies the $50 ceiling including the pilot. No automatic escalation.

The estimated $3.78 pilot and $30.26 total cover drafting once per question and configuration only. The plan assumes 500 input tokens and 500 / 1,000 / 2,000 / 4,000 / 8,000 output tokens by effort level, including thinking. These are assumptions, not usage records. No separate model judge, critique or revision is purchased. The same effort labels do not imply equivalent computation across providers.

## Limits and recovery

- Each reservation assumes standard uncached text rates from December 16, 2026, 4,096 input tokens (serialized bodies must be under 3,073 bytes), and the requested output limit. No tools or premium service tiers are requested. Recheck rates, availability and quotas before running. Provider changes, extra fees, tax, compromised keys, other machines or deleting local state can invalidate these local limits. These are local spending controls, not provider-enforced billing guarantees.
- One local SQLite ledger under `~/.ascend/fictional-benchmark-v1/` protects concurrent processes sharing that file. A transaction reserves before dispatch. Accepted usage replaces the reservation. Cached input is conservatively priced at full rates. The CLI records the returned model, counts, latency and eligible text, never raw responses or reasoning. It skips completed calls on restart. Keep this ledger outside the repository.
- Any network, parsing, unexpected billing, timeout or write failure leaves the individual reservation pending. Review the reported configuration and case in provider billing before undertaking a manual reconciliation. There is intentionally no automatic retry, bypass or pending-row reset. The runner cannot enforce a shared web budget. It must not be used for the app's live answer endpoint.
- The review export and SQLite database are local to the operator. Only practice appears in the Next.js app. Model labels are visually hidden in the comparison, not cryptographically hidden from someone inspecting the offline HTML. Avoid personal data in free text. Browser storage is local to the browser profile and can be cleared or unavailable.

## Reading results

Assessments apply Ascend's source IDs, field limits, ownership, tools and claim checks. Literal phrase coverage is a diagnostic that can miss paraphrases. A passing draft still needs fact checking. The first four comparisons are calibration only. The full run ranks the 15 configurations by eligible count, then by matched phrases, then estimated spend. The review rotates up to four finalists through one distinct eligible pair per question, varying sides and favoring underrepresented pairs. Identical and withheld drafts are excluded. The final summary lists appearances, preferences, both-good and neither-ready votes. Uneven appearances and small samples limit interpretation. No automatic winner is deployed.

## Documentation used for the adapters

- [OpenAI models](https://developers.openai.com/api/docs/models) and [Responses](https://developers.openai.com/api/reference/resources/responses/methods/create)
- [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing), [API version](https://platform.claude.com/docs/en/api/versioning), [effort](https://platform.claude.com/docs/en/build-with-claude/effort) and [Fable requirements](https://platform.claude.com/docs/en/models/fable-5-2/migration-guide)
- [Gemini models and rates](https://aistudio.google.com/docs/choosing-a-model), [thinking](https://aistudio.google.com/docs/thinking) and [Interactions](https://aistudio.google.com/api-reference/interactions-api/create-interaction)
