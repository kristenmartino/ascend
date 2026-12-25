# Plan a complete application

[Dedicated Materials priority #105](https://github.com/kristenmartino/ascend/issues/105) · [Answer pilot #55](https://github.com/kristenmartino/ascend/issues/55)

Open **Application studio → Plan the full application** with a connected, approved profile and a complete posting. For a fictional walkthrough, open `/sample` and use the first role. Try “Describe a project where you used SQL to check sales reports.” with a 250-character limit.

## What the preview does

1. Choose relevant examples in Application studio. Omitted items stay out of this preview. Add professional free-text questions with the employer’s field limits. Optional [Career Library files](Library.md) supply retrieval cues and local wording reminders. The public employer note needs a source and a date. The app never visits the link or independently verifies the note.
2. Select **Preview package**. Check the three priority excerpts, matched examples and gaps. A keyword match is a starting point for review. The local draft uses existing approved bullets and proposed plans. It can leave a question unanswered or withhold a draft when evidence is missing. Check for incomplete answers, particularly for multi-part questions.
3. **Review with automatic model selection** uses a fresh hosted session for the final factual check. It sends the revised letter and professional answers with their selected sources, role and optional dated note. The browser validates the verdicts and citations locally. Where an installed browser model is available, **Draft, critique and revise on device** requests a second version. A fresh session reviews the writing without seeing the first writer’s notes. The writer revises once. If the only remaining flags concern specific passages, one optional session can replace just those passages using the original citations. The résumé, other passages and all source choices stay fixed. The full set of checks runs again. A separate final session checks the final letter and each answer for factual support and completeness, using only the posting, dated employer context and the sources cited for that passage. A missing verdict, unsupported claim, unanswered subpart or unrecognized quotation withholds the revision. A final veto ends the run. No model download or hosted fallback occurs in this flow. Failure leaves the evidence preview intact. Changing inputs cancels pending results.
4. Read the sources, limits, alternative draft, critique and unanswered questions side by side with the posting. The preview cannot approve, save, submit, share, write to history or change an existing draft. Changing the role, profile, focus or selection clears the panel.

For a requested customer writing sample, the reviewer can check short instructions against a dated employer note. Statements of fact must match complete sentences from the note. The reviewer must quote the note and check that every condition and instruction still applies. The preview labels these samples separately. The note cannot establish personal experience.

## Personalize the draft

Choose **Writing preferences** to add fixed directions to the writing and review passes. Suggestions from a matching file stay unchecked until you select them. **Lead with this example** regenerates the preview from a specific job priority and discards a pending or completed device draft. The writer sees that choice and can flag an overstatement. If the selected résumé lead is independent work, the opening labels the example as an independent project. The timeline stays in its original order.

Expand **Critique and open questions** for the final passage checks and source excerpts. The automated review can miss errors even with an exact quotation. A human still has to decide whether the quoted evidence supports the writing. A statement of uncertainty is distinct from a statement that something never happened. Keep personal and duration questions outside the package.

## Boundaries

- The in-tab preview belongs to the existing tailoring screen. It adds no API, database, new profile grant or private dashboard integration. It does not affect the separate owner-only pilot. Only use material already authorized for the selected role.
- Employer context may guide positioning. It cannot establish applicant experience. Story text, private reminders, contact header, saved answers and application history do not enter model packets. Selected job evidence, employment and education do. Do not put personal data in the employer note or posting.
- Each free-writing pass is untrusted. Exact bullet comparisons, source IDs, field limits, question filtering and stale-context checks cannot establish that every sentence is true. Verify employer placement, ownership, numbers and proposal-only answers independently. A proposed action with no cited historical claim is labeled separately. No safety or factual approval follows from a clean structural screen.
- [desktop.mjs](desktop.mjs) accepts caller-supplied writing, critique, revision, optional correction and final audit functions. [on-device.mjs](on-device.mjs) connects the installed browser model. A desktop-session experiment and a real browser model are different conditions. No hosted model or access to a desktop subscription is bundled.
- [Benchmark](Benchmark.md) covers fictional comparison, blind scoring and incomplete responses. [Conversion](Conversion.md) covers offline cohort reporting and missing observations. No personal events are collected.

## Reproduce

Run from the repository root after npm ci. Use the fictional build settings in [Backlog](../Backlog.md).

```sh
node --test quality/*.test.mjs
node --input-type=module -e "import {rehearse} from './quality/rehearse.mjs'; const r=await rehearse(); console.log(r.baseline.length,r.packets.length,r.previews.length,r.failures)"
NEXT_PUBLIC_SUPABASE_URL=https://ascend-test.invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fixture npm run build
node quality/browser.mjs
```

The rehearsal compares generation coverage without calling a model. Browser tests intercept requests and use an injected model. For a writing comparison, freeze the cases and inputs before generating externally reviewed drafts. Retain missing cases. Track human editing minutes only if observed. Use fresh cases for conclusions after changing the workflow.

## Contact and attribution review

Both local paths use the same configured application email as the standard generator. A profile replacement or address change resets the preview. The revised résumé is reconstructed locally using source IDs in the selected order, the trusted employment timeline and the effective local header. Free-form model headers and arbitrary résumé text are discarded. Personal and duration questions require manual handling. The editor’s claim checker also screens historical assertions in letters and answers against individual cited examples. It can withhold supported paraphrases. Passing these checks does not verify every claim.

## False rejections and evidence checks

The writer packet includes first-person wording when a selected bullet has a recognized action and the full sentence passes the local checks. The critic sees the underlying evidence. The revision step gets the flagged passage, matching source IDs and any field-length problem. A complete quoted passage keeps its qualifications together. A changed sentence must stand on its own evidence.

The checker recognizes a limited set of equivalent bounds, explicit denials, passive approvals and dated handoffs. For an average it checks the count, unit, observation window and exact division. For paired percentages it checks both fractions against the preceding approved counts. Ambiguous calculations and new outcomes still require review. A statement about missing documentation can precede a plan if it makes no claim about the applicant's past. The final auditor still receives the whole passage and can withhold it.

For regression work, test the faithful wording and a minimally changed unsupported version together. Keep the shared checker and its attribution tests in the run. Count withheld packages as missing in the desktop comparison. Measure replay on cases seen during development separately from blinded results on unseen applications.

### What happens to a disputed paraphrase

The preview compares the whole wording with a single cited item and its limits. Supported transformations are narrow. They check who did what, which population or period a number describes, and whether an exclusion is explicit. Wording outside those patterns still goes through normal factual review. Quantities are calculated from the recorded values.

If a paraphrase would imply a precise time or a broader authorization than the evidence establishes, the preview can restore the complete approved wording for a recognized, single-source passage. It marks the change in the preview. It still checks length, attribution, all other claims and the full final audit. An unchanged rejection or a reviewer veto withholds the revision. No reviewed result is saved or submitted here.

## Private desktop writing

The standalone desktop host can pass a local generator into Tailor. The hosted workspace never supplies this callback. A private host must intercept every browser request, isolate the page offline and use the Node-only generator in ollama-local.mjs. It accepts only the already installed pinned Llama 3.1 model at the fixed loopback endpoint. The host must explicitly enable this mode. Never place a private profile, local AI service or local generator bridge on the hosted site.

The desktop adapter draws a proposed opening and next step from role excerpts, drafts professional answers against individual selected sources, requests a separate critique and revises the letter. It uses the standard workshop to reassemble résumé text, test scope and citations, and require a fresh final verdict on each passage. An incomplete answer withholds the package. The evidence-match preview remains unchecked. The local model can reject sound wording or miss a problem. Compare against the original evidence before using any text.

For earlier files, see [Earlier story files](Library.md#earlier-story-files). A related example remains distinct from a direct match to a requirement. Review any unmatched duties, required tools and thresholds separately.
