# Two-track opportunity scoring · #68

This offline candidate follows [Core’s complete-assessment rule](https://github.com/kristenmartino/ascend/issues/21#issuecomment-7779400600). It has no app imports or storage. Run `node --test scoring/*.test.mjs` from the repository root. The existing `npm test` command is unchanged.

## Two calibration examples

One assessment supplies eight whole-number ratings. An input rating is distinct from its weighted contribution to the total.

| Factor | A · Immediate income | B · Long-term career | Fast-start BI contract | Payments PM |
| --- | ---: | ---: | ---: | ---: |
| qualification_fit | 25 | 25 | 80 | 75 |
| interview_likelihood | 18 | 20 | 70 | 70 |
| time_to_income | 20 | 5 | 100 | 30 |
| compensation | 9 | 10 | 60 | 80 |
| career_alignment | 8 | 20 | 40 | 95 |
| location_flexibility | 11 | 10 | 100 | 100 |
| differentiation | 5 | 5 | 80 | 85 |
| networking | 4 | 5 | 25 | 60 |

The BI contract (JQ-101) ranks first on A, **77.2 vs 69.8**. The payments role (JQ-202) ranks first on B, **78.5 vs 68.3**. These examples check arithmetic only. They are independent of the benchmark's expected judgments.

## Proposed local interface

`scoreTracks(factors, weights = WEIGHTS_V1)` returns A and B, the unknown factor names and a version derived from both weight vectors. Every track reports weighted evidence coverage. Only a complete assessment has points per factor, an exact total in hundredths and a display score. A factor is either `null` or a record such as `{rating: 80, reason: 'Built a BI dashboard', sources: ['example-1']}`. Use exactly the eight keys in the table. Reasons and references stay in the caller.

- Give 0–100 whole points for a supported rating. A documented zero and a documented 50 both add coverage. Omitted keys are invalid. An explicit unknown means pending on both tracks, even if its weight is zero. Coverage measures how much of each weight vector has supporting ratings. It does not measure confidence or override missing evidence.
- Sum rating × weight as integer hundredths. Round once, half up, to tenths for display. Each complete weight vector must total 100. Recompute from unchanged ratings for weight-only edits.
- `rankTrack(rows, track, current, weights = WEIGHTS_V1)` compares one explicit track, A or B. It orders eligible rows by descending exact total, then ascending stable ID. It returns `ranked` in position order and `held` in input order. It never assigns a track or changes today's selections.

Example from the repository root with fictional inputs

```js
import {rankTrack, WEIGHTS_V1} from './scoring/track-score.mjs'

const current = {evidence: 'ev1', preferences: 'p1', rubric: 'r1', evaluator: 'eval1'}
const eligibility = {
  identity: 'unique', history: 'clear', opening: 'open', pipeline: 'active',
  posting: 'full', profile: 'available', requirements: 'clear'
}
const id = 'JQ-101', posting = 'posting-1'
const values = [80, 70, 100, 60, 40, 100, 80, 25]
const factors = Object.fromEntries(Object.keys(WEIGHTS_V1.A).map((key, i) =>
  [key, {rating: values[i], reason: 'Fictional check', sources: ['example-' + i]}]))
const assessment = {id, posting, ...current, factors}
const rows = [{id, posting, eligibility, assessment}]
console.log(rankTrack(rows, 'A', current).ranked) // 77.2, 100% coverage
const partial = {...factors, compensation: null}
const pending = [{...rows[0], assessment: {...assessment, factors: partial}}]
console.log(rankTrack(pending, 'A', current).held) // pending, coverage 91, unknown ['compensation']
console.log(rankTrack(pending, 'B', current).ranked) // []
```

Use opaque opportunity IDs and version strings of up to 128 ASCII letters, digits, dots, underscores or hyphens, starting with a letter or digit. Use plain JSON records with the exact fields above. Missing or invalid IDs return only the zero-based input index and a generic reason. Repeated canonical IDs hold every occurrence. For a valid current assessment with missing ratings, held rows contain the ID, pending reason, coverage and canonical missing factor names. The first name indicates the next gap to resolve locally. All other identified holds retain only the ID and a reason code. A malformed batch configuration fails the call.

## Handoff to Core, Profile and Materials

- Core resolves identities and eligibility separately. Derive checks and current versions from trusted state. Resolve possible matches, submission history, expiry, active status, posting completeness, profile availability and mandatory requirements before ranking. Recheck before saving or preparing. A high score confers no authority to approve or submit.
- Core independently enforces eight supported factors. Assign a new rubric revision to distinguish these results from the partial assessments used by #71 at `8726f16`. A qualification-only row stays pending at 25% coverage on both tracks. Missing pay alone stays pending at 91% on A and 90% on B. Missing mandatory facts always require review. A missing evaluation is `assessment: null`.
- Core owns access and persistence. This code checks structure and version equality only. Profile must validate claims, source scope and limitations and exclude restricted inputs, including private relationships, before computing any shared score. Treat the entire output as local, including missing names and weight details. No sharing until Core verifies candidate-only publication, revocation and stale-write protection. Do not expose the raw return value to the shared workspace.
- For #55, reuse only independently verified, authorized facts with their limitations. A score, rationale or generated answer cannot substantiate an applicant claim. Keep #69 separate from #56 and #58, including fixtures, budgets and run IDs.
- The intake test uses real local intake functions with one mocked assessment and mocked checks. It does not evaluate the profile or integrate with the queue. On the current baseline, `daily.mjs` can drop one of two saved jobs with matching employer and title after sorting, even with different requisitions. Core should retain verified distinct IDs and keep unresolved identity checks in place before enabling ranking.
