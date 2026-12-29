# Complete evidence follow-up · #69 / #71

**Keep live ordering off.** The [Core contract](https://github.com/kristenmartino/ascend/issues/21#issuecomment-7779400600) requires independent eligibility and eight current supported ratings. The old partial calculator at 1cfb88d remains solely for historical comparison. Scoring confirmed 5c2ce63 for this replay. No weights, eligibility rules, workspace behavior or other workstreams were changed.

## Original frozen study

The matcher used the same submitted fictional criteria in every arm. The matched baseline removes independently excluded jobs before ordering. Here are held-out matches against the original editorial reference.

| Method | Income pairs | First | Top three | Career pairs | First | Top three |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Raw link matcher | 63/92 | 0/12 | 24/36 | 72/92 | 2/12 | 26/36 |
| Link matcher with identical eligibility | 63/92 | 0/12 | 31/36 | 72/92 | 3/12 | 33/36 |
| Historical partial calculator | 81/92 | 11/12 | 32/36 | 86/92 | 11/12 | 33/36 |
| Current complete-only calculator | N/A | N/A | N/A | N/A | N/A | N/A |

Eligibility alone recovered seven top-three slots on each track. Relative to that baseline the old partial calculator recovered just one further Income slot and no additional Career slots. The original pairs only included eligible jobs, so removing external holds cannot change pair agreement. First-choice agreement exposes ordering errors inside a good top three.

All 17 otherwise eligible unique held-out jobs were pending across 53 appearances. Seven other jobs failed upstream checks or were unassessed. Differentiation was unknown on every clear job. Both tracks had 17/17 above or at 60% and 70% coverage and 2/17 at 80%. No job had all eight ratings. **No completed rankings means no observable agreement.** Both mock finalists gave the same rank results. Quick retained three planted unsupported claims and three missed explanations. Both arms matched across all 24 local intake comparisons each. Preserving independent holds does not establish that the evaluator found the blockers.

Calibration also had no completed ranking. Two external exclusions left six distinct eligible roles and 18 pending appearances. Each track had six at 60% and 70%, one at 80%. The matched matcher produced 21/32 pairs, 1/4 first and 10/12 top-three slots for Income and 26/32, 2/4 and 10/12 for Career.

## Separate complete-vector diagnostic

Scoring chat authored 12 new five-role slates with eight mock ratings per role and two editorial orders. Commit 0929d04 froze the orders, vectors and [protocol](protocol.md) before replay. The author provided both the inputs and the preferences. No person voted. This is a consistency check with new jobs, separate from the frozen study and unsuitable for validating extraction or making a release decision.

| Track | Pair agreement | First choice | Top-three overlap | Proposed 85% pair and 80% overlap checks |
| --- | ---: | ---: | ---: | --- |
| Income | 111/120 (92.5%) | 10/12 | 30/36 (83.3%) | Met |
| Career | 94/120 (78.3%) | 8/12 | 26/36 (72.2%) | Missed both |

Career first choices diverged on S03, S05, S07 and S10. Review the trade-offs behind those preferences with independent reviewers before proposing changes. No tuning on these slates. Reversing input order preserved ranks. Every single-factor removal produced a pending job without a completed score or placement across 60 roles × 8 factors × 2 tracks.

## Independent controls

- Regenerating the fictional FX-3.2 export with Claude's archived Phase 2.6.1 Profile adapter 0.3 reproduced its SHA-256. The bridge to 5c2ce63 checked both tracks against the expected IDs. Eight ranked, four pending, two stale and four held. The two distinct same-title requisitions survived. A missing compensation rating stayed pending. This check accepts only the pinned synthetic bytes. No real Profile or credentials are required or accepted.
- Profile's separate synthetic examples highlighted scope problems. Seven negative controls per track rejected private networking, private interview information, unverified contract benefits, reused mandatory evidence, coursework as employment, testing as ownership and stale location evidence. A supported zero and 50 survived. These are explicit test bindings. They do not infer factual validity from natural language, test live permissions or replace Profile verification.
- Core retains identity resolution, history checks, sharing, revocation and stale-write enforcement. Only the candidate can publish sanitized scoring details under an active grant. Unshared results, private relationships and underlying evidence stay private. Preliminary, imported, manual, Skills fit and provisional Career signals stay outside the completed denominator. Core's narrow missing-pay display exception does not apply to stated pay with unknown contract benefits. No provisional display or production access implementation is in this PR.
- The human validation threshold still needs independent reference judgments, measured review effort and safety checks, including zero false clearance, missed mandatory restrictions, unsupported claims and private disclosures with exact source parity. No release follows from an order threshold alone.

## Reproduce locally

Both calculator objects must be present. If absent, fetch the pinned commits separately before going offline. The runner uses local Git with lazy fetching disabled, verifies the hashes and imports the calculator in memory. From the repo root with Node 24+ and Git supporting --no-lazy-fetch:

```sh
git fetch --no-tags origin 1cfb88d41681176ea1b61980958e24796cec5844 5c2ce63754ab63bf5c8eed47a94a63981d5ecc64
node --test scoring-benchmark/*.test.mjs scoring-benchmark/complete/*.test.mjs
node scoring-benchmark/complete/run.mjs > /tmp/ascend-69-complete.json
```

Optional Profile check with the exact fictional bundle, kept outside the repo:

```sh
unzip -p ascend-scoring-phase2.6.1.zip ascend-scoring/phase2.6.1/03-profile/profile-current-fx3.2.json | node scoring-benchmark/complete/run.mjs fx3
```

Each JSON report embeds a new scoring-only run ID, reference hashes, calculator versions and a zero-spend ledger. The original dry plan is unchanged. There is no provider command or connection to #55, #56 or #58.
