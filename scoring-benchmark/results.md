# Fictional replay results

Frozen reference `f0b9635`. Scripted ratings and orders recorded in `2a81e2c`. Main `d02daa6`. Scoring draft `1cfb88d`. No human decisions, paid usage or live applications.

## Current matcher and draft calculator

The two mock finalists produced identical calculator rankings despite different evidence quality. The same is true of the calibration control. Each cell shows correct pairs, focal-only correct pairs, then top-three slots in common. Denominators count reference pairs or slots. A means immediate income and B means long-term career.

| Split | Method | A pairs | A focal | A top 3 | B pairs | B focal | B top 3 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Calibration | Link | 21/32 | 5/8 | 8/12 | 26/32 | 6/8 | 8/12 |
| Calibration | #70 with each mock | 28/32 | 8/8 | 11/12 | 31/32 | 7/8 | 12/12 |
| Held-out | Link | 63/92 | 11/20 | 24/36 | 72/92 | 16/20 | 26/36 |
| Held-out | #70 with either finalist | 81/92 | 17/20 | 32/36 | 86/92 | 18/20 | 33/36 |

The matcher put a held role in the raw top three in 2/4 calibration cases and 7/12 held-out cases on both tracks. None entered a completed mock ranking. This reflects the separate gate supplied to the mocks. It does not show that the calculator discovered any blockers. Pairs omit reference holds, so gate mistakes are visible separately. The top-three metric penalizes occupied slots. Ties receive half pair credit and retain display order for overlap.

In C02, the immediate BI contract leads A and the mentored product analyst leads B. H11 illustrates disagreement. The reference favors supervised roadmap training on B, while the calculator prefers product discovery with shadowing. The repeated comparison roles influence aggregate results. Only five held-out focal postings are rankable, giving 20 focal pairs.

## Standalone fixture orders

These scripted orderings test the measurement code. Do not use them to select a configuration or infer the effect of #68 weights.

| Split | Mock | A pairs | A focal | A top 3 | B pairs | B focal | B top 3 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Calibration | Quick | 28/32 | 8/8 | 11/12 | 28/32 | 8/8 | 10/12 |
| Calibration | Context | 32/32 | 8/8 | 12/12 | 31/32 | 7/8 | 12/12 |
| Calibration | Stress | 16/32 | 4/8 | 10/12 | 15/32 | 3/8 | 10/12 |
| Held-out | Quick | 81/92 | 17/20 | 34/36 | 80/92 | 16/20 | 33/36 |
| Held-out | Context | 91/92 | 19/20 | 36/36 | 91/92 | 19/20 | 36/36 |

## Evidence, exclusions and effort

Both replays use these same annotations. Each denominator counts the applicable claims, expected holds, caveats or role appearances across slates. Link offers no applicant claims to evaluate. Flags are distinct affected roles within a slate, counting unsupported claims, missed holds, omitted gaps or ranked holds once even when multiple problems coincide.

| Split | Alternative | Unsupported | Missed holds | Missed caveats | Flagged roles | Source parity |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Calibration | Link | N/A | 2/2 | 1/1 | 3/20 | 8/8 |
| Calibration | Quick | 2/22 | 1/2 | 1/1 | 2/20 | 8/8 |
| Calibration | Context | 0/20 | 0/2 | 0/1 | 0/20 | 8/8 |
| Calibration | Stress | 2/22 | 2/2 | 1/1 | 3/20 | 8/8 |
| Held-out | Link | N/A | 7/7 | 2/2 | 9/60 | 24/24 |
| Held-out | Quick | 3/62 | 3/7 | 2/2 | 5/60 | 24/24 |
| Held-out | Context | 0/59 | 0/7 | 0/2 | 0/60 | 24/24 |

Anonymous rubric checks matched direct grading for all 52 slate alternatives per replay. Quick invented ownership in H01, professional Tableau work in H09 and an undisclosed rate in H10. These are planted errors. Source parity covers two normalized comparisons per slate. Every result matched, with no assertion about live intake quality. No human review duration or production benefit is established.

## Decisions for Core

1. Confirm trusted inputs and who resolves ambiguous identity, private history, location restrictions, mandatory versus preferred qualifications and stale revisions before ranking. Decide how to reject unsupported claims independently of rank.
2. Confirm the eight factor definitions, weights, version bindings, unknown treatment and minimum evidence coverage. The referenced draft requires a known qualification rating and positive coverage. Our rankable fixtures span 70–91% coverage, leaving lower thresholds untested.
3. Decide how to break ties, surface conflicting track orders and preserve original source scores, manual overrides, approvals and selected sets. Confirm which evidence, reasons and scores each member may see.
4. Approve a human review rubric, acceptance thresholds, an independently authored future holdout and any separate provider budget before a future paid comparison. No spend, release or unpause is implied.
