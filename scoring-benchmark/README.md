# Offline opportunity ranking benchmark

Refs #69, #68 and #57. New local tools only. The #55/#56/#58 answer pilot has its own checkout, workflow, budget and data. Nothing here reads it or connects to the app, a provider, a profile file or a workspace. No dispatch or submission command exists. The only root addition is a preview exclusion for this branch. Core should omit it from any later integration.

## Reproduce

Use Node 24+ at the repository root. These checks use local modules and Node built-ins. The benchmark does not change package scripts.

```sh
node --test scoring-benchmark/*.test.mjs
node scoring-benchmark/run.mjs plan
node scoring-benchmark/run.mjs report
node scoring-benchmark/run.mjs review calibration
node scoring-benchmark/run.mjs review heldout
```

The standalone report uses fixture orders. To also reproduce the optional calculator run, the exact Git object for [Scoring draft #70](https://github.com/kristenmartino/ascend/pull/70) must be present. If needed, fetch its published commit separately before going offline.

```sh
git fetch --no-tags origin 1cfb88d41681176ea1b61980958e24796cec5844
node scoring-benchmark/run.mjs calculator
node scoring-benchmark/run.mjs review-calculator calibration
node scoring-benchmark/run.mjs review-calculator heldout
```

The optional adapter reads only the pinned calculator blob from local Git with lazy fetching disabled, verifies its SHA-256 and loads it in memory. It fails closed if absent. No changes to Scoring or copy of its arithmetic. This is a provisional interface. [Results and decisions](results.md) include both runs.

## Experimental boundaries

- [Protocol](protocol.md), [fictional inputs](cases.mjs), [expectations](expectations.mjs) and checksums were committed in `f0b9635` before output inspection. Every command verifies the manifest. A changed reference requires a new study version. Calibration contains four five-role slates. Held-out contains twelve more. Each pack reuses four peers for four focal postings. No posting crosses splits.
- Link calls the existing linkFit and rank with explicit fictional criteria and default weights. Tests compare it with withFit and scoreJob. Its raw, single ordering appears on both tracks and intentionally has no eligibility gate. It emits no applicant assertions. A missing blocker describes a limitation of using relevance alone.
- Quick and Context were fixed as the two finalists before replay. Stress is a calibration-only negative control. Their hand-authored eight-factor vectors are identical. Quick and Stress inject specific evidence errors and missed warnings. The standalone adapter supplies separate scripted orders per configuration. No totals come from a mock. For #70 the calculator alone replaces those orders, using the exact same ratings, including zeros and unknowns, on both tracks. Neither arm can establish evaluator performance. The author knew the fictional cases and references. Held-out means excluded from calibration, without independent authorship or an unseen human test.
- Independent gates are simulated inputs. Even a missed explanation cannot release a hold. Assessment citations identify fictional facts. The checker tests atomic claim IDs, including invented compensation, against a role-specific allowlist. It cannot verify prose, judge factor magnitudes or establish that every rating follows from a citation. Repeated peer claims count on each appearance.
- Source parity uses the actual capturePosting, pastePosting and previewImport converters in memory. Identical neutral padding meets their minimum lengths and is stripped before comparison. A fictional URL is parsed locally, never requested. Imported score 99 is discarded only in the benchmark projection. Compare each entire response with both alternatives, including ratings, warnings and ordering. This tests normalized inputs, without exercising extraction, storage, account permissions or preserved source scores in the live queue.

## Blind review and effort

Report modes shuffle each slate independently using cryptographic random indices. They grade anonymous rankings and claims before mapping names back, then check agreement with the direct metrics including ties. The CLI saves blind packets, rubric outputs, reveal keys and detailed results separately in a private temporary directory printed at startup. Use a fresh interactive review for a person. Keep reports, identities and expected orders away from the reviewer.

Reviewers see the fictional facts, posting excerpts, two orders and proposed claims and warnings. Pick a numbered option, tie or neither based on safety and usefulness across both tracks. Decision time includes reading and idle time. The review reveals identities and saves decisions only after every slate in that split. Interrupted sessions must restart. Formats can provide clues about identity, especially the absence of applicant claims. No human votes or times have been collected. Flagged role occurrences are an automatic correction workload indicator, not elapsed human time.

## Separate dry-run ledger

Each command creates an independent scoring directory and ledger with a fresh batch UUID, run IDs by split/configuration/case, freeze and adapter fingerprints, mode, optional calculator commit and zero actual usage. These are alternative simulations of one plan. Never sum them as purchases. Temporary files may expire. Keep review records out of Git.

| Stage | Maximum planned assessments | Hypothetical cost |
| --- | ---: | ---: |
| Calibration | 3 × 4 = 12 | $0.42 |
| Held-out | 2 × 12 = 24 | $0.84 |
| Total | 36 | $1.26 |

One assessment per five-role slate supplies both tracks. Baseline, local source replays and review add no planned calls. Planning assumptions are 3,000 input and 1,000 output tokens per assessment at illustrative $5 and $20 per million respectively. No vendor quote, measured token counts, retries, judging calls or taxes. The separate $2 planning ceiling is hypothetical. Authorized spend, requests and actual cost are all zero. No paid workflow is implemented.
