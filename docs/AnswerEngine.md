# Review question pilot

Open Review questions on an unconfirmed professional text question. Choose Draft with evidence, inspect the sources and optionally select a matching Answer Bank reference. Only paragraph count and a sentence-length preference travel with the generation request. Use proposal replaces the form answer and leaves it editable. Confirmation and delivery remain separate.

The original single-example suggestions still run during inspection. This workflow runs only on request. It ranks matching profile facts, boosting exact résumé matches, and falls back to résumé bullets without a matching profile. Where a profile exists, its limits take precedence. The three highest-ranked safe posting excerpts supply job context. Incomplete descriptions get a warning. No contact header, full profile, saved answer text or prior application record is included.

## Verification

Run npm test and the build and intercepted review browser commands in Backlog.md. Run node --test answer-engine.test.mjs for the versioned comparison. The baseline is the existing deterministic matcher without a model. The mock supplies scripted paragraphs and a critique. This tests what the workflow can carry, validate and display. It cannot establish how often a real model writes a good answer.

| Fictional fixture | Baseline coverage | Scripted proposal coverage | Characters | Unsupported facts in scripted example | Review | API spend |
| --- | --- | --- | --- | --- | --- | --- |
| Pipeline task, tool, fix | 2/3 | 3/3 | 60 → 185 | 0 | Required | $0 |
| SQL joins, Python retries, reconciliation | 0/3 | 3/3 | 0 → 155 | 0 | Required | $0 |

**Pipeline.** The baseline returned “I used an AI tool called CodePilot to draft pipeline checks.” The scripted draft retains that sentence and adds “I found duplicate rows in the pipeline and fixed the join key. I checked pipeline totals against the source after the fix.”

**Review process.** The baseline left the field empty. The scripted draft reads “I checked SQL joins for duplicate keys. I tested Python retries against a timeout before release. I compared SQL totals to source records before release.”

The fixture counts explicit phrases. Missing evidence produces a question. A fabricated 40% gain, an unlisted technology and an omitted fix are blocked even when a simulated critic passes them. Conservative token checks can reject good paraphrases. They cannot prove meaning, authorship, causal claims or completeness. The critic uses a separate request to the same model. Numeric claims require original wording, allowing a first-person prefix. Check all drafts manually.

## Hosted adapter is locked

The [Chat Completions contract](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) and [model snapshot](https://developers.openai.com/api/docs/models/gpt-4.1-mini) are exercised through a fake transport. No real traffic is needed. The server verifies authentication and pipeline read access. Its reservation function always denies live use. The environment alone cannot unlock it. Before activation, Core must provide a durable, atomic shared budget reservation across sessions and instances, request rate limits, approved pricing and privacy review. Confirm denial on exhausted or concurrent reservations in isolation. Do not treat a process-local counter as a shared limit.

Server settings are ASCEND_HOSTED (enabled), ASCEND_MODEL (gpt-4.1-mini-2025-04-14), OPENAI_API_KEY, ASCEND_INPUT_USD_PER_M and ASCEND_OUTPUT_USD_PER_M (verified per-million prices), ASCEND_MAX_USD (per cycle), ASCEND_CALLS (2 or 4), ASCEND_INPUT_TOKENS and ASCEND_OUTPUT_TOKENS (per request). The full cycle maximum is reserved before the first call. The input byte estimate includes padding and is conservative for ordinary text. Reported token counts determine estimated cost. No automatic provider retry or provider switch. A failed request can still cost money, so do not release reservations on uncertain failures. The two-call setting blocks revision. Four calls cover draft, critique, revision and recheck.

## Evaluation before rollout

Use a fictional workspace with a real on-device model first. Compare outputs blind against the same questions, including absent evidence, altered posting, ownership limits, short fields and contradictory instructions. Record question coverage, unsupported claims, editing required, latency, token usage and estimated cost separately by fixture, model and prompt version. Review consent preview and cancellation. Evaluate a live provider only after explicit authorization and the spending controls above. No production submissions.

For future comparison, replay the same fixtures through the compose interface. Keep accepted edits separate from verified facts. Any future repository import, interview practice or outcome linkage needs explicit permission, scoped source IDs and deletion of derived references when a source is withdrawn. Keep personal content out of benchmarks. Interview conversion alone cannot attribute causality to wording.
