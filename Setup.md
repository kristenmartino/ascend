# Ascend

Use Node 22.19+ or 24+ and run npm ci, npm test, then npm run dev. The predev and prebuild hooks create the Next.js Pages Router entry if absent. The app uses a single shared Supabase pilot workspace. For account profiles, install the separate table described below before deploying the app.

## Optional blank browser

The original applicant can start a metered Vercel Sandbox from an eligible held review. This requires project OIDC. Each session lasts up to 15 minutes including startup. Only the public job page and its static assets load after installation. The browser then goes offline. The status controls can check or close that blank page. They cannot resume an application, answer verification prompts or change the submission journal. If the review changes or access is lost, you may lose the close control. A running session can still incur charges until its original time limit.

## Check automatic completion

In the original applicant’s held review, open the temporary viewer. Once connected, select **Check automatic completion** to check the sender on that browser’s original blank form. One request handler must be installed before the first navigation. A viewer opened on an older release must be closed and reopened if the connection check is unavailable. The check stops before entering contact details or answers. It cannot upload a document, start a delivery, change an earlier attempt or verify a receipt. A new tab, a replaced form or a lost session cannot continue the check. The viewer cannot be converted into a sending session. An eligible delivery requires its own server authorization and interception before the application page loads.

## Applicant browser during authorized delivery

Only a separately eligible, approved single application can use the attended delivery stream. The original applicant must stay connected in the signed-in review. The server checks the session and reviewed packet before releasing materials to a dedicated browser. That browser attaches the sender before navigation and keeps the original page for verification and delivery. The viewer receives short-lived access through the authenticated stream. The service keeps database access on the server and checks authorization again before upload and final delivery.

If a supported visual check appears, the applicant can respond directly in the viewer within the remaining time. The check cannot extend the final request window. An unsupported step, a lost connection or a changed form can stop the run. A stopped run without a confirmed receipt requires checking the original record. Do not resend. Neither a connected viewer nor a successful blank form check proves verification or delivery.

## Private browser rehearsal

In a held applicant review, open **Private browser rehearsal** and choose **Start rehearsal**. Only the sample button in the image accepts input. The isolated browser uses fictional data and goes offline before opening the sample form. **Check rehearsal** reads that practice session. **Close rehearsal** ends metered time. Each browser has a 15-minute limit and up to three starts per sign-in while the provider retains the stopped names. Changing sign-in loses access to the earlier browser.

A separate connection can only read or focus an existing attended worker for the exact running journal entry and original sign-in. The worker must already own the original applicant-visible window and recheck access, document identity and the current prompt. The web app cannot create such a worker through the review. Neither the practice result nor a focus request confirms delivery. Keep both submission pauses and receipt sync locked.

## Optional hosted drafting

Hosted drafting starts for the designated applicant and individually authorized automatic members after the server confirms access. Choose **Use on-device AI** to turn it off in this tab. Ask AI, application chat and automatic package review send eligible requests without further prompts for these accounts. One package review can incur several charges, including a separate hosted factual check. No browser model is required for hosted review. Other members still start on device and must approve each paid request. There is no cumulative Ascend spending limit. [Routing and consent](routing/README.md) explain the shared usage ledger and persistent $10 alerts. Drafting does not change the submission pause.

## Shared workspace

For a new project only, run schema.sql once, disable public signups and provision each account separately. Add authorized Auth UUIDs to public.members in the admin console. Both members can read and change the entire pipeline. Supply NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to the build. Keep private keys and job data out of the repository.

When signed in, access and refresh tokens live only in the current page. Reloading requires signing in again. Refresh inside the app loads other members' changes. Writes compare the revision read from the server with the current revision. A conflict leaves the pending edit open. Copy pending text, close the dialog, refresh and reconcile before saving.

Versions and activity attestations are application-level records in shared JSON. An authorized editor has database permission to edit that JSON. This is a trusted two-person pilot. Larger datasets and document attachments should use separate rows, server-side version checks and private storage before wider collaboration.

## Private career profile

Run [career-profile.sql](career-profile.sql) once after schema.sql in the target Supabase project. It creates a separate table with one row per account. Only a signed-in workspace member can read or write their own row. A null payload preserves the revision after removal. Refresh after a conflicting update. For an app rollback, keep the table in place to preserve saved profiles.

Choose **Career profile** beside Refresh, select your Ascend-Profile.json file (up to 1 MB), check the name and choose **Save profile**. You can replace or remove it there. Earlier tab-only uploads need to be saved once. Ascend loads your profile on sign-in and workspace refresh. The fictional development preview uses separate local browser storage.

The profile stays out of the shared pipeline. Drafts, answers and scoring criteria that you save to the workspace remain shared after profile changes. Selected examples may be used in hosted drafting according to your [drafting settings](routing/README.md). Loading a profile never starts a model request or an application.

## Shared answers

Both members can open Review → Answer Bank. Preview and confirm an answer to save it. After someone else makes a change, refresh inside Ascend to see it. Choose **Copy answer** to reuse the text manually, then check it against the current question. **Restore in this view** enables a reviewed preference for eligible matching fields. Editing or forgetting an answer leaves earlier submissions unchanged.

## Working with opportunities

### Add job links

On Today or Review, choose **Add job links**, paste 1–20 public HTTPS job links and choose **Score and add**. Either member can do this without a profile. Ascend reads supported postings in groups of up to three and saves verified new roles together. For a page the reader cannot verify, check the original listing and use **Paste posting details**. A blocked or invalid link does not prevent other roles from being added.

A role gets a rank among all scored jobs available for preparation. All eligible new roles enter the shared queue, regardless of score. **View queue** opens Review with these jobs checked and ordered by score. After reopening Ascend, use **Review → Change set** if a set exists, then **Choose roles → Highest score first**. A different signed-in member can refresh the workspace to see new jobs. Changing the daily count selects from the visible order. The current set only changes when you prepare another set. Adding links never prepares drafts, approves a version or contacts an employer to apply.

Each score uses the five workspace fit weights. The browser compares distinct skill phrases, target titles, location, required experience and stated annual USD pay. Interest measures title relevance. Missing benchmarks and ambiguous information start at 50. Scores are sorting aids, not hiring predictions. Choose **Workspace settings → Job link scoring criteria** to edit the shared lists, years and annual minimum. You can preview skill labels and title suggestions from your saved profile before saving the criteria. Changing criteria recalculates automatic ratings on waiting roles. On the role’s Fit tab, move a slider for a manual override or choose **Score with shared criteria** to restore automatic ratings. File imports retain their original source scores.

Duplicate checks compare the shared pipeline, this batch and the signed-in member’s private history. They do not read the other member’s private records. Exact matches are skipped. Check similar employer and title pairs before using Add role for a genuinely different opening. A concurrent write leaves the links unsaved and displays a refresh warning.

Run the post-build two-member fixture with the fictional configuration in Backlog.md and `ASCEND_REVIEW_TEST=1 node --test link-browser.test.mjs`.

### File imports and application history

An opportunity in a JSON import may carry an optional `application_draft` object with plain-text `resume`, `cover_letter` and/or `answers`. At least one field must be nonempty if the object is present. Preview identifies the included materials. Import creates an unapproved first version under the signed-in member and opens Review. The file cannot supply approvals, submissions or past versions. Import drafted roles before the regular discovery list because duplicate protection never overwrites an existing role. To add materials to an existing role, open its Materials tab.

Today shows unsubmitted roles and follow-ups due. Use Pipeline to see historical applications. Review opens drafts. Imported source scores are preserved when custom fit ratings take over. Weekly counts use Monday through the current Eastern date and require an application date. Approving materials does not count as applying. For a manual submission, use Mark as Applied after the employer receives it. For a role applied to outside Ascend without a verified submitted version, open the role or Add role → External submission, enter the actual application date and who applied, confirm, and choose Record external application. This counts in the shared weekly goal and archive without approving materials or sending anything. Existing drafts remain unverified. Optional answers from the submitted form stay with the shared external submission record and are excluded from the answer book.

Import accepts a JSON array, an opportunities array in an object or a UTF-8 CSV with column headings. Choose the sourcing session's opportunities.json for the most complete fields. Limit each file to 500 rows and 5 MB. Provide employer and job_title or company and title. Include opportunity_id, requisition_id and application_url when possible. The importer maps the sourcing fields to the review form, including summary, requirements, scores, recommendations, date checked, pay, and first-batch order. A summary is labeled separately from a full description. The original file remains the source for detailed provenance.

Only new roles are preselected. Review holds and possible matches manually. Exact matches on source ID, requisition and employer, or normalized URL are blocked. Reimporting never updates existing roles, including after a manual edit. This import is for discoveries. Historical submissions, personal documents and credentials do not belong in this file. Every selected row begins as Saved.

## Daily applications

**Workspace settings → Pause automated submissions** applies to both members. The server blocks new single and batch sends. You can still prepare materials, check questions, save answers, approve without sending, download files and record completed applications. A request already past its final check may finish. Check for a receipt before trying again.

The release hold in `submission-pause.mjs` locks this switch on until #42, #43 and #44 have been integrated and verified together. Keep the server check in place when integrating receipt recovery. After verification, release the hold in a reviewed deployment. Only an explicit `automatedSubmissionsPaused: false` in the shared pipeline enables sending. Missing or invalid values keep it paused. To resume, turn the switch off, save settings and confirm. This never sends a saved application or restarts a batch.

From Today, choose Daily applications, or open Review. The suggested count divides the remaining weekly minimum by the weekdays left, up to 20 roles per set. Weekends are optional. Choose roles lets you swap jobs from the current pipeline. Prior approvals and drafts come first, then priority, browser support and score. A new set replaces the day's selection, keeping all previous drafts in the pipeline.

Click Prepare. New drafts use your saved career profile. Ascend checks supported public links for missing or summarized postings, matches profile evidence and prepares a résumé. With an available on-device writer, it also requests an original letter and checks both documents. Review any résumé-only notes in the batch. The workspace stores the resulting drafts, sources, review notes and set. Preparation runs on request. Existing drafts and approvals stay intact. It does not search for new openings or send applications.

Expand Review materials to check the match, wording, claims and contact details. Save any edits before selecting the revised version. The queue checks the posting, version, destination, possible prior applications, contact header, draft placeholders and PDF character support. For Greenhouse and Lever, Ready also requires a current check of the public application form. A later step or verification can still require the employer site.

### Required questions

In Review, use Check questions on one job or check the stopped applications together. The public check sends no application materials or applicant details. It can reopen an earlier stop for questions or a changed posting. Confirmed and uncertain submissions remain excluded. Compare a changed title with the original posting before editing the role. The check does not change an approval or send an application.

Open Review questions to choose or type answers. Save all answers stores the valid filled fields, including suggestions, in the existing shared Supabase pipeline. Both members have access. You can also save across checked applications. Resolve conflicting responses before saving them together. Blank fields never delete a record. Use Saved answers to search or forget a record. Reuse in this view only keeps a temporary answer until you leave Review.

On the next check, matching fields fill automatically before new suggestions are generated. Only marked common facts can carry over between jobs. Pay, motivation and other written responses stay with that exact posting and question. Confirm the answers separately for every form. A recheck clears confirmation. Recheck after one hour. For consent, identity checks and unsupported controls, open the employer form and use the approved PDFs from Apply.

### Ask AI in Review

Open Ask AI beside a question, résumé, cover letter or saved application text. Ask a question or request a revision and follow up in the same panel. Review the proposed wording and edit it before using it. A résumé edit changes just the selected line. Review in Materials opens a pending edit. Save it to create a new version, which needs approval again. Changing a screening answer clears that form’s confirmation. Saving answers never sends an application.

A compatible browser runs the model on the device. The first request can require a model download. When unavailable, use the matching examples and manual editor. The assistant receives a posting excerpt, the current passage, up to four relevant examples and recent turns for this field. Chats stay in memory and are discarded when the panel closes. Pay and eligibility prompts are explanation-only. Personal and blocked fields stay on the employer site.

For a network-isolated UI check, build locally with NEXT_PUBLIC_SUPABASE_URL=https://ascend-test.invalid and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fixture, then run `ASCEND_REVIEW_TEST=1 node --test review-browser.test.mjs`. Use a separate build directory from the live workspace. The browser intercepts requests and uses fictional answers and a mock model.

### Answer drafts

Review uses the saved career profile. Choose Update answer drafts to use it on questions already checked. When no profile matches, Ascend uses the role’s own résumé. During a form check it can suggest a phone country, city, LinkedIn link and written examples. An optional screeningDrafts list in the private profile matches the employer, normalized posting URL, full question, source IDs and any applicable menu choice. Keep that file out of version control.

An available on-device language model can rank relevant examples. Otherwise Ascend matches the question to existing evidence locally. The model can select an example, never submit an application. Suggestions appear with their sources. Check the wording, especially skill levels. Work eligibility, sponsorship, salary and consent are left for you. A recheck preserves edits only when the job and question set still match. Suggestions already shown stay visible after removing a profile until you leave Review.

Only a separate Apply action sends confirmed answers along with the selected documents. The server checks the saved version, posting, destination, required fields and choices again before filling. For screened forms, the delivery record includes a form fingerprint and answer count. On confirmed delivery, the shared submitted version also retains the verified questions and answers and available contact fields. Both workspace members can see the shared version. Only the separate save controls add answers to the workspace answer book.

### Submitted archive

Open Applications or Review and choose Submitted archive. Search for a company, role, submitter, question, answer or document keyword. Applied by identifies the submitter when known. For an external application, the person who recorded it may differ from the person who applied. Paste the exact submitted questions and answers into the shared record at that time. A private copy added later stays with the account that added it. Captured answers come from confirmed deliveries. Recovered responses can be partial and include pre-submission reviews. Recorded answers are supplied by a user. Missing answers stay unavailable even when the answer book contains a matching preference.

The optional response text entered when recording an external submission stays with the shared version. Imported history and the archive’s Add a private copy action use the signed-in user’s private career records. Keep sensitive identifiers out of both. The archive can show shared and private information together, with visibility determined by the underlying record.

## Browser applications

Approve only saves the review decision. Approve & apply authorizes sending the displayed version to the listed employer. Select individual ready rows or Select all ready to authorize a batch in one click. Either member can start delivery. Keep the tab open. Closing it or choosing Stop after this role leaves the current request active. Remaining roles require a new selection. The browser processes one role at a time and checks the saved result before continuing. A workspace conflict or an interrupted request pauses the batch.

For an existing approval, open the role from Today and review the Apply tab. Check the employer link, application email and PDF files. The application email can be changed in Workspace settings or on Apply. Apply now remembers the chosen address for this shared candidate. Changed addresses appear in the outgoing copies, with the original approved text retained in Versions. Changing a résumé or other application text in Materials requires fresh approval.

Apply now authorizes one delivery of the displayed version. The server checks membership through the existing Supabase session, reserves that version using the workspace revision and launches a new headless browser. Only contact details, résumé and an accepted cover letter are entered. It never uses mailbox access, job board passwords, a connected personal browser or the career profile file. The recipient, address, time, actor and result are stored in the shared workspace. An employer can see form entries or attachments before the final click.

Direct destinations are supported public Greenhouse and Lever forms. For Dice, use the saved listing and check any previous attempt before continuing personally. A prior destination can identify a duplicate even if the requisition is missing. Editing materials retains an earlier manual attempt with its original version. The employer, title and destination must match. Unanswered required fields, sign-ins, verification challenges and changed forms can require manual completion. Demographic choices and legal attestations stay on the employer site. Confirm any suggested screening answers yourself. Use the approved PDFs and the posting link for unsupported sites.

Only a positive employer confirmation after a POST advances an automated submission to Applied. If the outcome is ambiguous, check the employer portal or inbox before submitting elsewhere. Open the role again after two minutes to record a verified submission, or explicitly confirm non-receipt and clear the hold. The browser never retries a submission. A stale workspace revision requires a refresh.

The browser runs on the Node server. Deploy the traced Chromium binary with the application. Use Node 22.17+ or 24+. The browser-check module uses a synthetic form with all network requests intercepted. Never run a live submission as a test.

## Public form checks and browser assistance

Review → Check forms runs a signed-in, read-only inspection on eligible Jobvite, Experis, Apex Systems, NextEra Energy and Robert Half listings. The Apply panel also supports one form at a time. This is a capability check, not a guarantee for every listing. The server receives a job ID, saved version and workspace revision. Only the public opening is read. The browser never receives applicant information during inspection.

For a plain one-page form, the app can use the browser's already available on-device language model to interpret short field labels. It never downloads a model for this feature. Only recognized labels and input types are included. The model cannot create values, URLs or browser actions. Without a model, standard labels are recognized directly. If either check is uncertain, finish on site. Check results stay in this tab and expire after 15 minutes. New matches remain unchecked.

Sending requires a separate approval for the saved version, address, fields and destination. Before any fill, the server matches the employer and role, rechecks the form fingerprint, validates every assignment and confirms the pending reservation. This path only permits a native multipart POST back to the same HTTPS job form. Site scripts, redirects to other destinations, third-party uploads, custom choices and multiple steps stay outside automatic delivery. An unconfirmed result is held for review. Keep the tab open while a batch runs.

For sign-in, consent, screening or a more complex form, open the employer link. Copy review task prepares read-only instructions for a browser assistant. After approving a saved version, open Apply → Copy fill instructions for help with contact fields and files. Paste those instructions into a browser assistant that can see your signed-in tabs. The instructions contain job identity and version only. They ask for confirmation before entering data and leave final submission to you. Copying never starts an agent. Record a manual submission only after receipt.

Run the optional network-isolated form test with `ASCEND_TEST_CHROME=/path/to/chrome node --test form-browser.test.mjs`.

## Local testing

With neither configuration variable set in development, localhost and 127.0.0.1 use browser-local preview data. Use fictional entries. No automatic migration connects local and shared data. The production build does not use this fallback.

Test sign-in with two authorized accounts and check denial with an unlisted account before first use. Exercise a conflicting write, refresh, import the same batch twice, adjust weights, edit approved text and record an external submission using a test workspace.

## Tailoring

### Career library and application chat

Your private account profile applies to batch preparation, single-role drafting and review. Use **Tailor → Career library** to attach the matching Knowledge Base projects.json, choose writing preferences or star the current résumé for the selected role family. Changes save to your account. **Download private profile** saves a local backup. Keep it private.

### Foundational cover letters

Open **Career profile → Foundational cover letters** or the same section under **Tailor**. Paste a letter or select a DOCX, selectable-text PDF, TXT or Markdown file up to 5 MB. Review the extracted text, give it a title, select a role family or all roles, then save. **Star this cover letter** in Tailor saves the current editor text directly for the selected role family. Star, unstar, edit or remove an example at any time. The most recently saved star for the role family wins, followed by the latest star for all roles.

Your private profile and any downloaded profile copy include the saved letter text. Remove sensitive details before saving. Up to 40 letters of 40–12,000 characters fit within the existing total profile limit of 1 MB. The original file stays on your device. Starred text contributes a description of the opening, pace, tone and closing. Only approved examples supply career facts.

Choose **Save instructions** for standing letter preferences. For a full AI rewrite, use **Plan the full application**. You can add a personal reason for wanting this job. Preview the dated source, guidance and draft before starting AI review. Hosted review sends the selected detail, date, style, instructions and reason to the selected providers. Hosted review can make one paid correction for repeated résumé wording or unsupported claims and independently check the revised letter and all answers again. Check the result before use. Changing the job, profile or evidence selection clears this plan.

### Automatic company and job research

**Generate application**, **Prepare** for a new batch and **Preview package** automatically research each eligible role with a complete job description. No company link or extra research click is required. Ascend compares the posting with an employer page and shows the source and date when it finds a relevant match. If it cannot establish a match, the draft is marked **Posting only**. Read the source in context and verify the role is still available before using a draft.

Ascend rechecks supported public job links and preserves pasted or edited descriptions. It looks for a matching website in the posting. For public listings with an employer header, a published web address or an exact matching email domain can also identify the site. Only the domain is used. The reader checks the publisher identity again on the landing page. If needed, it sends only the employer name to [Wikidata](https://www.wikidata.org/wiki/Property:P856) for site discovery. If a unique Wikidata match has no current website, Ascend checks homepage links on the matching English Wikipedia entry. Only a matching company website can supply evidence. If no organization matches, it may check the public Apple software directory for an exact app name and developer domain. The browser can send Ascend a general subject such as billing to prioritize matching pages. The company page reader does not receive your profile, letters or application answers. It checks the homepage and up to six public pages, then ranks details against the duties locally. Public requests are read-only. Discovery does not start a paid generation. The sample page skips external research.

Hosted package writing, revision, focused corrections and document edits select **GPT-6.3 Astra High** in this candidate. Critique and final factual review stay separate. Existing sign-in, spending limits and on-device controls still apply. Hosted revisions stop before sending if the request exceeds 40,000 UTF-8 bytes.

New drafts target two pages for an experienced applicant. Ascend keeps the dated positions in your profile and tailors the examples under each role. Open Tailor to adjust the selection. Manual choices stay with the individual draft. When a company page compares alternatives or describes a conditional rule, the researcher can keep the preceding sentence for context. Check which alternative applies before using the draft.

Expand **How Ascend writes the two drafts** for the rules. The local writer compares specific duties with selected career examples and available company research. Within one local batch it favors an unused example when the match is close and checks for repeated openings. It plans around a specific detail and the person affected, without passing résumé tools to the employer paragraph. A stronger example can lead again. It can use approved skill labels tied to the selected work as a résumé heading. It writes and checks the résumé line independently. The model sees only the selected employment record when it writes about past work. A separate step uses the job and available company detail to write about a proposed decision. The letter can be revised once, and its personal example has an independent correction. A rejected summary does not block a supported letter. A rejected letter leaves the résumé available.

If a reviewer identifies a particular disputed sentence, open the local objection and check it against the source. A malformed review still blocks that text. The private objection stays out of shared application history. Always check which team did the work, who owned the decision and whether the company detail applies to this role. Hosted review retains its separate permission and factual checks.

### Foundational résumés

Open **Career profile → Foundational résumés** or **Tailor → Career library** to add up to 30 DOCX or selectable-text PDF files together (5 MB each, 20 pages for PDF). Use **Mark as foundational** on a saved version or star the current résumé. Ascend looks for the profile name on the first line and classifies from the opening and then the filename or job title. It reports files it cannot match. Scans need text first.

The private profile holds up to 100 foundations. It stores category, version, a normalized text digest, placement of skills and ordered links to approved examples and skills. It excludes uploaded documents and filenames. Keep originals separately. Repeated normalized text counts once. A different version stays separate. Remove a foundation in Career library without changing the original or any drafts.

Choose **Generate application** without making selections. Batch preparation uses the same match. Ascend compares every saved foundation against the posting using responsibilities, linked examples and matching skills. Title and role family help rank close matches. Ascend looks for responsibilities such as owning an AI product, delivering a rollout or researching anomalies. When a foundation matches, it favors approved bullets that describe those tasks directly and cover distinct parts of the work within each employer. A relevant example can come from elsewhere in the approved profile. A different role family can win. With a close role or responsibility match and a matching skill, Ascend also preserves matched bullet order within each employer and the position of skills. Daily preparation leaves existing drafts and approvals unchanged. This does not reproduce the Word design. A weak match can use profile evidence without a foundation. In **How Ascend built this résumé**, inspect sources or switch foundation or approach to rebuild the preview locally. Profile only bypasses both foundations and earlier applications. Overrides apply to this preview. Shared draft history stores counts and method, excluding private foundation names and digests.

The starting reference is the closest match in the chosen or related family. Ascend also compares up to three other approved résumé versions from matching shared applications. Each reference can prioritize existing approved examples and skills. The original documents, contact headers and unsupported claims are never copied into new drafts. Check the matched references in Career library. Closely matching edited bullets under a recognized employer can be explicitly confirmed for future use. Preserve the original file to revert. Saving a draft alone never updates your profile.

Hybrid batch preparation requests a complete posting and leaves an incomplete job for individual review. **Tailor** still allows a preliminary preview. Review **Choose examples**, **Credentials & coursework** and the requirement check before replacing any material. Check every suggestion and the final PDF.

In application chat use **Add AI projects** or type “Add all relevant AI projects to my résumé.” Check the proposed independent and course projects before inserting them. Review-only records stay in your private profile and cannot be inserted. Saving in Materials creates a new version. To compare instead, use **Evaluate project selection**. The browser can fall back to local matching if a model cannot rank the alternatives.

Expand **Career evidence** to inspect the matches before asking. A refreshed posting may change the selection. Hosted résumé and letter editing and application chat can receive approved examples, scope limits, skills, education and selected style instructions. When hosted AI is automatic, requests can incur charges without a separate confirmation. Choose **Use on-device AI** to keep model review local. No raw library, other applications, screening answers or prior chat turns enter hosted application chat.

To test without an account, open `/sample`. The two fictional jobs use the same preview as the private workspace. The sample has no access to workspace data and cannot save a draft.

Open an unsubmitted role and choose Tailor to use the profile saved to your account. Members can review saved materials without a profile.

When a file includes a full description, import prefers it and retains separate summary text for comparison. For an unsubmitted role with a summary, a short description or no description, Tailor checks supported public job links automatically. You can also choose Get full posting on Role or Materials. Ascend preserves manual edits and skips automatic retrieval for edited text.

The posting endpoint checks membership with Supabase. For a posting lookup the request body contains only a public job URL with query parameters and fragments removed. The server requests that public page or the board's public job API without account credentials, profile details or application text. It checks for a single readable posting and the browser compares the role title and employer. A source can still omit details. Check the source before approval. If retrieval fails, use Open posting and Paste full posting, or explicitly generate from the summary and review the warning.

Read full posting and Original source text let you compare the results. Save role keeps the description without regenerating existing materials. To revise a draft, generate it, review it and use the steps below. Saving, preparing a set or approving updates the shared workspace.

Confirm the role family, add optional emphasis and check your examples. **Evidence match** prepares a résumé only. When the browser reports that its writer is available, on-device writing is selected automatically. Select it explicitly if a download is needed. On-device writing uses the job, company note, writing guidance and selected evidence with scope limits. No hosted request starts as a fallback. If the letter is missing, the résumé remains available and any existing letter is preserved.

Check the contact line, the job description, the scope of every claim and any review notes. The checks cannot guarantee factual accuracy. Choose the sections you want and click Use selected draft. Edit in Materials, then Save to share the draft with the workspace. A saved version includes the selected text, profile version, evidence IDs, writing method and review notes. Changed text requires fresh approval. No tailoring action submits an application.

To rebuild a profile from local career records, run `node pack-profile.mjs /path/to/records ../Ascend-Profile.json`. Optionally append a local file containing the approved phone number for the contact line. Review the contact header and all evidence before use. The tool requires a new output path outside the repository. Keep the source records and generated profile outside the app directory, version control and hosting settings. Run `npm test` and `npm run build` before deployment.

### Preserving course records

If the career snapshot predates a verified credential, include the current private profile when rebuilding. For example, run `node pack-profile.mjs /path/to/records ../Updated-Profile.json /path/to/phone-source --learning-from ../Ascend-Profile.json`. The optional phone source precedes the flag. The build preserves the learning block for the same person and validates its links. The historical source files stay unchanged.

The optional learning block contains credentials, course topics and completed projects. Tailor suggests credentials by role family and job language. Open Credentials & coursework to change the selection. Projects and topics require a check mark. Proposed course descriptions appear in a separate résumé section and do not count as approved job experience. The on-device writing prompt excludes the learning block. Older profiles still load.
