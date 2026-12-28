# Plan a complete application

[Dedicated Materials priority #105](https://github.com/kristenmartino/ascend/issues/105) · [Answer pilot #55](https://github.com/kristenmartino/ascend/issues/55)

Open **Application studio → Plan the full application** with a connected, approved profile and a complete posting. For a fictional walkthrough, open `/sample` and use the first role. Try “Describe a project where you used SQL to check sales reports.” with a 250-character limit.

When automatic hosted AI is enabled for your account, **Start hosted review** begins a paid review directly. It prepares the selected evidence and research, then runs writing, critique, revision, any necessary passage correction and a separate hosted factual review. It skips the preliminary on-device draft. If the letter repeats 12 consecutive words from the assembled résumé or the hosted reviewer identifies unsupported claims, the writer gets one additional paid attempt to fix only the affected passages. It keeps the same evidence, résumé and unaffected answers. Valid changes go through the local checks and a new independent hosted review of the entire letter and all answers. Remaining overlap, missing evidence, invalid reviews, failed corrections or a second veto still withhold the revision. If a required citation is missing, check the indicated passage, source and attribution. The result stays in the tab for review.

## What the preview does

1. Choose relevant examples in Application studio. Omitted items stay out of this preview. Add professional free-text questions with the employer’s field limits. Optional [Career Library files](Library.md) supply retrieval cues and local wording reminders. Company research runs automatically at generation. See [Automatic company and job research](../Setup.md#automatic-company-and-job-research). Check the date, source and relationship to the role. Switch off automatic discovery for a manual override. Enter a dated note or use **Find details for this job** with a final HTTPS URL without query parameters or fragments.
2. Select **Preview package**. Check the three priority excerpts, matched examples and gaps. A keyword match is a starting point for review. The local draft keeps approved experience bullets and uses the installed writer for original prose when available. It can leave a question unanswered or withhold a draft when evidence is missing. Check for incomplete answers, particularly for multi-part questions.
3. **Review with automatic model selection** uses a fresh hosted session for the final factual check. It sends the revised letter and professional answers with their selected sources, role and optional dated note. The browser validates the verdicts and citations locally. Where an installed browser model is available, **Draft, critique and revise on device** requests a second version. A fresh session reviews the writing without seeing the first writer’s notes. The writer revises once. If the only remaining flags concern specific passages, one optional session can replace just those passages using the original citations. The résumé, other passages and all source choices stay fixed. The full set of checks runs again. A separate final session checks the final letter and each answer for factual support and completeness, using only the posting, dated employer context and the sources cited for that passage. A missing verdict, unsupported claim, unanswered subpart or unrecognized quotation withholds the revision. On device, a final veto ends the run. No model download or hosted fallback occurs in this flow. Failure leaves the evidence preview intact. Changing inputs cancels pending results.
4. Read the sources, limits, alternative draft, critique and unanswered questions side by side with the posting. The preview cannot approve, save, submit, share, write to history or change an existing draft. Changing the role, profile, focus or selection clears the panel.

For a requested customer writing sample, the reviewer can check short instructions against a dated employer note. Statements of fact must match complete sentences from the note. The reviewer must quote the note and check that every condition and instruction still applies. The preview labels these samples separately. The note cannot establish personal experience.

## Personalize the draft

[Foundational cover letters](../Setup.md#foundational-cover-letters) supply structural hints. Enter a reason only for the current role. The AI writer and reviewer receive the style description, saved instructions and any supplied reason, separate from evidence. The dated employer note is employer context only. The app omits the page URL and original letter examples from routed prompts. A sequence of 12 matching words flags possible repetition between résumé and letter. Read the wording in context before editing.

Choose **Writing preferences** to add fixed directions to the writing and review passes. Suggestions from a matching file stay unchecked until you select them. **Lead with this example** regenerates the preview from a specific job priority and discards a pending or completed device draft. The writer sees that choice and can flag an overstatement. If the selected résumé lead is independent work, the opening labels the example as an independent project. The timeline stays in its original order.

Expand **Critique and open questions** for the final passage checks and source excerpts. The automated review can miss errors even with an exact quotation. A human still has to decide whether the quoted evidence supports the writing. A statement of uncertainty is distinct from a statement that something never happened. Keep personal and duration questions outside the package.

## Source selection

The authenticated reader uses an employer link published in a matching posting, including the Lever footer, or a unique organization’s [Wikidata website](https://www.wikidata.org/wiki/Property:P856). With no matching organization, a public Apple software directory lookup may identify a developer website. Only the company name goes into directory searches. Directory prose never becomes evidence. Require a matching domain and homepage identity. The supported Apex board also uses its original publishing domain after an agency name change. One exact-brand HTTPS homepage redirect is allowed after checking the destination separately. Up to three linked informational pages on that origin can supplement the homepage. Each read allows up to 1.5 MB of static HTML and runs no script. The browser uses a 12-second research timeout and can reuse employer pages within the batch.

[Original writing](original.mjs) runs with a complete posting and a compatible local writer. Ascend scores specific duties against the employer excerpt and approved work. The writer selects one duty and one employment record. Separate sessions write a résumé line and the personal portion of the letter without access to the job description. The prospective portions can draw on the posting and research. Generated text goes through distinct factual and relevance checks for each document. An independent follow-up locates the actual disputed sentence after a negative review. It cannot reverse a rejection. Only the local preview shows the objection. No rejected language or objection goes into the shared trace.

An invalid résumé line leaves the approved evidence available. A withheld letter leaves any existing letter alone. Both the personal example and the proposal have one correction opportunity. The three-part local structure, greeting and signature remain fixed. The body has no phrase menu. Generated drafts and reviewer judgments still need human verification.

[Research ranking](application-story.mjs) still uses topic and term matches to order examples and score public statements. It supplies no sentences for the letter. The dated excerpt is separate employer context in the AI writer and critique. Shared draft checks keep the public URL and date. They omit the raw page. Brand matching and term overlap can miss employers or select a weak excerpt. They do not establish that a claim is true.

## Boundaries

- The in-tab preview belongs to the existing tailoring screen. Saved letter examples and instructions use the private career profile. The optional page lookup uses the existing authenticated posting API. It does not affect the separate owner-only pilot. Only use material already authorized for the selected role.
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
NEXT_PUBLIC_SUPABASE_URL=https://ascend-test.invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fixture NEXT_PUBLIC_ASCEND_HOSTED=1 npm run build
ASCEND_LETTER_FIXTURE=1 node routing/quote-browser.mjs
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

The desktop adapter requests an original body using role excerpts and the selected example, drafts professional answers against individual selected sources, requests a separate critique and revises the letter. It uses the standard workshop to reassemble résumé text, test scope and citations, and require a fresh final verdict on each passage. An incomplete answer withholds the package. The evidence-match preview remains unchecked. The local model can reject sound wording or miss a problem. Compare against the original evidence before using any text.

For earlier files, see [Earlier story files](Library.md#earlier-story-files). A related example remains distinct from a direct match to a requirement. Review any unmatched duties, required tools and thresholds separately.

### Primary document writer trial

Hosted drafting and revision select Astra High. The hosted package retains a fresh critique and final audit. Browser-only drafting still uses separate sessions for selected history and proposed work. The writer can develop a constraint and its practical consequence without a prescribed opener. A sourced résumé sentence that copies twelve consecutive words from the selected record gets one fresh attempt using that record alone. The original checks still apply. A hypothetical test input can be relevant even when the posting lists only the testing responsibility. A negative reviewer verdict still blocks the disputed text.

### Coordinated application rehearsal

An explicit operator-supplied writer and separate reviewer can use `coordinatedDraft` for private previews. The request includes foundation links, eligible records, approved skills, posted responsibilities, letter preferences and a matched company note. Never route the full library through the hosted connector. The browser default is unchanged. The hosted package prompt asks for one hiring case, supporting work in another role where relevant, and distinct evidence in professional answers. Revision flags disconnected letter and résumé sources. Existing hosted size and final factual checks still apply.

In the rehearsal the same evidence plan selects the heading, skills and bullets, grounds each résumé sentence and supports the letter and professional answers. The renderer preserves the original bullet and job pair. A separate check must match a source passage from every cited record. It receives the relevant text and records without the writer’s strategy. Company research never enters the summary review. Failed or missing reviews stop the package. No dispatch or approval is implied.

Use fictional data in tests. Verify that rejected proposals, duplicate records, unsupported skills, mismatched evidence, changed inputs and personal questions cannot create a new draft. Check the employer and dates, attribution and supported results even when the automated checks pass.

### Hosted comparison in Review

The signed-in applicant can open **Compare tailored drafts**, enter up to five public posting links and explicitly start paid previews. Each link uses the automatic research route and the local foundation ranking. Only a selection of up to twelve eligible examples, their constraints, supported skills, role information, style preferences and an optional company note enter the writer brief. Starred letter bodies stay private. Review preferences before including personal information.

Astra High writes and revises. Separate sessions critique the draft and check cited claims. The résumé uses the original employment records and the reviewed opening. A complete pair normally uses four individually quoted, dispatched and metered requests. For this comparison without questions, a twelve-word letter overlap or a specifically located unsupported letter claim can trigger one paragraph correction and a new full audit (at most six requests). Only flagged paragraphs and their citations can change. The selection, résumé and unaffected paragraphs stay fixed. The new reviewer receives no earlier verdict. A second failure withholds the package. Withheld rows record completed stage names without rejected prose. Unknown charges stop the batch. Inspect usage before restarting. Results remain in the tab, with no application save, approval or submission. Treat copied comparison data as private, including locally assembled contact information.

Run the intercepted fixture on a fictional hosted build with `ASCEND_AUTO_FIXTURE=1 ASCEND_COMPARE_FIXTURE=1 node routing/quote-browser.mjs`.

For coordinated previews, the displayed résumé uses a neutral summary heading. The proposed topic still goes through the independent audit. Selection keeps the first five foundation choices and brings in applicable employment for professional questions and role-specific responsibilities within the same 12-record limit. Broad course matches alone do not add project bullets. An independent demonstration cannot supply an employment skill. Only consistently repeated capitalization of the same employer name in the posting can change greeting case.

The preview distinguishes a reviewer objection from missing or inconsistent review data and unverifiable excerpts. It shows only locally defined messages, withholds the complete package on failure, and makes no repair request. A provider error stops the batch even if its text resembles a local validation message.

### Publisher checks for service pages

Discovery can follow public placement and refund-policy links found on a matched homepage. A service description appended to the company title requires a matching listing host and a second reference to the brand in the page body. Short domains require an independently verified publisher mapping. Never guess initials or accept an arbitrary third-party redirect. A policy may describe a conditional outcome. Preserve those conditions and keep the applicant’s past work separate. Use the posting alone when the match fails.

### Full career timeline

For new drafts the local renderer keeps all dated positions in reverse chronological order. A role can retain its employer, title and dates even without a safe example. Explicit evidence exclusions still apply. The hosted writer selects six to eight core examples from the same bounded brief. Only after the independent review succeeds can the local planner supply exact additional approved variants under their own roles. Those additions are logged as résumé sources and cannot supply new skill, summary, letter or answer citations.

The PDF targets two pages for substantial histories. Short profiles can stay on one page. Longer histories flow onto more pages if necessary to avoid dropping text. Compare tailored drafts offers a local PDF download. It never approves or saves the draft to an application.
