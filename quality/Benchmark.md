# Comparing complete application packages

Refs #105, #55 and #58. This offline Node library handles anonymous review and scoring. It makes no model calls. Run `node --test quality/benchmark.test.mjs` from the repository root.

## Freeze the comparison

Use [the fictional profile](fictional-candidate.json) and [12 fictional postings](cases.json) for rehearsal. Each posting has two professional questions. The analytics, systems and product groups each include a role with requirements beyond the profile. A careful writer may correctly decline to answer. Record that outcome and investigate it separately from technical failures. Once a case informs development, use fresh cases for an independent comparison.

Freeze all postings, questions, research notes and evidence before running any arm. Keep the source snapshot, actual model and effort, prompts, available tools, cost, elapsed time and failure reasons with the private run log. No live data is needed. Compare these three arms on the same cases.

| Arm | Method |
| --- | --- |
| A | Current Ascend baseline |
| B | Fresh high-reasoning desktop session using the same permitted evidence |
| C | Proposed workflow |

A missing desktop run stays missing. Never substitute a scripted output and count it as an actual model run.

## Prepare the reviewer copy

Call the module in a local Node script. Each run is one plain object with `id` from the case, `arm`, `resume`, `coverLetter` and `answers` as an array of strings in question order. Extract the final answer text from any richer draft object before blinding. Do not include reviewer comments in employer-facing text.

```js
import {randomBytes} from 'node:crypto'
import cases from './quality/cases.json' with {type:'json'}
import {blind, score} from './quality/benchmark.mjs'

const seed = randomBytes(32).toString('hex')
const batch = blind(cases, runs, seed)
const reviewerCopy = JSON.stringify(batch.review, null, 2)
// Keep batch and seed separate from the reviewer, then collect ballots.
const report = score(batch, ballots)
```

Give the reviewer only the copy, the same evidence packet for every choice and the review questions. The reviewer receives anonymous labels, plain text and job context. Keep the raw runs, seed, key and report outside the reviewer session. Each label is derived from a secret seed, case and text. Reusing the seed and exact inputs recreates the comparison independently of run order. The checksum detects accidentally mixed review and key files. It does not authenticate reviewers.

Missing components, answers over their field limits and recognizable authorship markers are withheld. Limits use JavaScript string length. Inspect all three texts for other attribution clues before review. Style can remain recognizable. Identical packages appear once and receive the same decision.

## Collect feedback

For each case supply one ballot. Rate every displayed package, even when none merits a pick. Record actual editing time consistently or mark the exercise simulated. Check every number, role, tool, scope and result against the evidence. A factual error disqualifies the package from selection. Flag missed evidence when a stronger supported example was left out and selection error when a chosen example does not support the response.

```js
{
  id: 'studio-01',
  picks: ['<label>'],
  ratings: [
    {label:'<label>', factualError:false, editMinutes:3.5,
     missedEvidence:false, selectionError:false}
  ]
}
```

Use multiple labels for tied favorites. Use empty picks for neither and empty ratings if no complete package exists. The scorer rejects missing ratings, stale labels, negative time and vetoed selections. Record null for unobserved editing time. The total stays null when any included time is unknown. The two evidence flags are optional and report their own denominators.

## Interpret results

Read `vsA` and `vsB` from C’s perspective. A win means C was picked and the comparator was available but unpicked. A tie means both were picked. When neither was picked, the pair is unranked (`unselected`), even if the third arm won. A missing comparator or missing C always counts as incomplete. Inspect the case rows to distinguish no pick, no options and excluded runs. Per-arm preference counts include tied favorites. Editing totals include complete packages only and give each arm its own copy of the time for identical texts.

These are editorial judgments. Interview outcomes require separate, confirmed application records and common follow-up windows.
