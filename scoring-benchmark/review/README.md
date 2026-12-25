# Blind posting review · #69 / #71

**Keep both tracks offline.** On the new evidence-based cases neither track met the proposed 85% pair and 80% top-three checks against either chat. The earlier Income pass used hand-assigned vectors on different jobs. The two runs cannot isolate the effect of the adapter. We did not change weights or select a preferred reviewer.

## New fictional study

Profile authored 12 slates of five distinct roles. Each includes a stated first paycheck, pay, work arrangement, role goals and lead pathway when offered, SQL requirements, preferred qualifications, public posting age and channel, and a public hiring path. The candidate owns dashboards and explicitly lacks user testing experience. The three possible preferred requirements therefore distinguish full, partial and no matches. A documented agency-only path supports zero networking. Private contacts are excluded.

Scoring and Materials independently ordered all five roles per track, using different presentation orders without seeing scores or one another's answers. Both are AI judgments, potentially familiar with the approach. No human rankings or time savings have been observed. Inputs and [protocol](protocol.md) were committed at 611cfa0, then both references and evidence mapping at 1423624 before scoring. The order of choices is preserved in judgments.txt as slate number, Scoring A/B, Materials presentation permutation and Materials A/B relative to that permutation.

| Track | Method | Reference | Pairs / 120 | First / 12 | Top-three slots / 36 |
| --- | --- | --- | ---: | ---: | ---: |
| Income | Chats compared with each other | — | 109 | 8 | 33 |
| Income | Link | Scoring | 59 | 5 | 20 |
| Income | Link | Materials | 57 | 6 | 17 |
| Income | Profile + #70 | Scoring | 89 | 5 | 28 |
| Income | Profile + #70 | Materials | 90 | 7 | 27 |
| Career | Chats compared with each other | — | 112 | 10 | 33 |
| Career | Link | Scoring | 94 | 5 | 28 |
| Career | Link | Materials | 93 | 5 | 27 |
| Career | Profile + #70 | Scoring | 91 | 8 | 27 |
| Career | Profile + #70 | Materials | 89 | 8 | 25 |

Both methods covered all 12 slates and selected 12 distinct job IDs per track. The slates do not share jobs. The link baseline had two tied first places per track. The new calculator had none. Top-one uses displayed order, including the native input order for tied links. Pair ties earn half credit. The link baseline uses the same postings, eligibility and fictional search fields it can express, with primary titles, SQL and dashboard ownership, remote preference and the $80k salary benchmark. It has a single order. All cases are eligible permanent W-2 jobs with the same required SQL qualification, limiting generalization.

## Where the rankings diverge

On Career the calculator agreed with the first choice more often than the link matcher but ordered fewer pairs correctly against both references. The chats chose the same winner against the calculator in three Income and three Career decisions. In all six, the public posting age/channel contribution favored the calculator's pick by 4.5 to 15 points. Its contribution exceeded the total margin in only two of the six. The three Career margins were 10.2, 6.2 and 16.2 points. This is an exploratory observation. Check whether posting recency and channel deserve that influence using independent human preferences before proposing any change. It is not evidence of actual interview probabilities.

In the **earlier complete-vector diagnostic** the four Career winner disagreements were much closer. S03 favored remote location, qualification and interview signals by enough to lead overall by 0.75 points. S05 favored qualification, interview and timing, with a 1.75-point overall lead. S07 was a 1-point lead with equal alignment ratings. S10 was an exact tie resolved by stable ID. The report uses the pinned calculator's point breakdown and checks each sum. The earlier study had 12 distinct winners per track.

In the **original held-out cases**, neither track had any comparable first choices (0/12 coverage). Of 17 distinct jobs reaching factor checks, 17 lacked differentiation, 15 interview evidence, 12 a public hiring path and one pay. Gaps overlap. Keep those cases as tests of abstention. Gather the missing facts only where supported. Never fill the originals from these new cases.

## Verification and limits

The archived Claude Phase 2.6.1 adapter (Profile 0.3) derived the 60 vectors locally from fictional excerpts with explicit, authored span annotations. It does not extract unstructured employer text here. Identical source projections were checked through the three local converters. All 240 evidence removal checks left the affected rating unknown and other ratings unchanged. The pinned calculator separately left each of the 480 single-factor omissions pending across both tracks. No provisional displays counted. The application, identity service, privacy controls and #55/#56/#58 pilot are outside this test. Synthetic checks cannot authorize release.

Run from the repository root with Node 24+ and the local [pinned Git objects](../complete/README.md). Report uses the hash-checked rating snapshot. Rebuilding additionally requires the archived synthetic adapter and checks its exact SHA-256 before import. No runtime download, service credentials or profile file are used.

```sh
node --test scoring-benchmark/*.test.mjs scoring-benchmark/complete/*.test.mjs scoring-benchmark/review/*.test.mjs
node scoring-benchmark/review/run.mjs report
unzip -p ascend-scoring-phase2.6.1.zip ascend-scoring/phase2.6.1/03-profile/evidence-adapter.mjs | node scoring-benchmark/review/run.mjs rebuild
```

For a blinded review, give the reviewer only the standalone local workbook, which embeds the output of the packet command. Keep this report, code, ratings and chat orders out of the review. The workbook shuffles presentation locally. Lock and download all 24 decisions before comparing. Only exact permutations for the study, with time values and no extra fields, are accepted. Lock status is a workflow check, not authentication. Timing measures visible decision time, which can include idle time. Back up progress if local storage is unavailable. Never commit a review export.

```sh
node scoring-benchmark/review/run.mjs packet
node scoring-benchmark/review/run.mjs compare < locked-review.json
```

Each report contains a separate zero-spend scoring ledger. Results from a simulated export are test-only. No recruiter contact, application action, account access or production change.
