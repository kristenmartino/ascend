# Evaluate factual edits offline

Use Node 22.17+ or 24 with the repository dependencies installed. The tests run in a separate Node process with synthetic inputs, a fake chat model, an empty environment and blocked network APIs. Use only trusted Ascend checkouts. The runner imports their code. It does not call a model service or update a workspace.

Run from the repository root.

```sh
node --test eval/materials/compare.test.mjs
node eval/materials/compare.mjs > /tmp/materials.json 2> /tmp/materials.md
node eval/materials/compare.mjs ../baseline . > /tmp/compare.json 2> /tmp/compare.md
```

For two revisions use clean source directories and record each Git revision alongside the reports. The same runner exercises each checkout separately. The JSON includes the fixture digest, three source hashes, per-editor observations, failure classes and changed decisions. The Markdown summary lists failing examples. A candidate failure or incomplete run exits nonzero. A baseline failure alone does not fail the command.

The 15 known examples and 12 disclosed regression examples produce 54 decisions. They cover responsibility, metric direction, limits, tools present only in the posting, employer attribution and coursework. Both editors must return the exact supported edit or refuse unsupported changes with the relevant evidence warning. Formatting errors cannot satisfy an expected refusal. Six separate scripted chat scenarios cover a mixed batch, selecting a subset, correction, discussion, malformed output and stale text. No live model quality or applicant behavior is measured.

Add synthetic examples in cases.mjs. Specify the source, proposed text, expected result and reason before testing. Review the cases and regenerate the fixture digest below only when changing the fixtures. Update the reviewed digest in compare.mjs and the count in compare.test.mjs. Keep undisclosed challenges separate until scored.

```sh
node --input-type=module -e "import {cases,digest} from './eval/materials/cases.mjs'; console.log(digest(cases))"
```
