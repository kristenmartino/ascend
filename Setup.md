# Ascend

Use Node 22 or later and run npm ci, npm test, then npm run dev. The predev and prebuild hooks create the Next.js Pages Router entry if absent. The app uses a single shared Supabase pilot workspace. No schema migration is needed when upgrading the original tracker.

## Shared workspace

For a new project only, run schema.sql once, disable public signups and provision each account separately. Add authorized Auth UUIDs to public.members in the admin console. Both members can read and change the entire pipeline. Supply NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to the build. Keep private keys and job data out of the repository.

When signed in, access and refresh tokens live only in the current page. Reloading requires signing in again. Refresh inside the app loads other members' changes. Writes compare the revision read from the server with the current revision. A conflict leaves the pending edit open. Copy pending text, close the dialog, refresh and reconcile before saving.

Versions and activity attestations are application-level records in shared JSON. An authorized editor has database permission to edit that JSON. This is a trusted two-person pilot. Larger datasets and document attachments should use separate rows, server-side version checks and private storage before wider collaboration.

## Working with opportunities

An opportunity in a JSON import may carry an optional `application_draft` object with plain-text `resume`, `cover_letter` and/or `answers`. At least one field must be nonempty if the object is present. Preview identifies the included materials. Import creates an unapproved first version under the signed-in member and opens Review. The file cannot supply approvals, submissions or past versions. Import drafted roles before the regular discovery list because duplicate protection never overwrites an existing role. To add materials to an existing role, open its Materials tab.

Today shows unsubmitted roles and follow-ups due. Use Pipeline to see historical applications. Review opens drafts. Imported source scores are preserved when custom fit ratings take over. Weekly counts use Monday through the current Eastern date and require an application date. Approving materials does not count as applying. After applying outside Ascend, record the actual date using Record submission. No action here submits materials to employers or sends messages.

Import accepts a JSON array, an opportunities array in an object or a UTF-8 CSV with column headings. Choose the sourcing session's opportunities.json for the most complete fields. Limit each file to 500 rows and 5 MB. Provide employer and job_title or company and title. Include opportunity_id, requisition_id and application_url when possible. The importer maps the sourcing fields to the review form, including summary, requirements, scores, recommendations, date checked, pay, and first-batch order. A summary is labeled separately from a full description. The original file remains the source for detailed provenance.

Only new roles are preselected. Review holds and possible matches manually. Exact matches on source ID, requisition and employer, or normalized URL are blocked. Reimporting never updates existing roles, including after a manual edit. This import is for discoveries. Historical submissions, personal documents and credentials do not belong in this file. Every selected row begins as Saved.

## Local testing

With neither configuration variable set in development, localhost and 127.0.0.1 use browser-local preview data. Use fictional entries. No automatic migration connects local and shared data. The production build does not use this fallback.

Test sign-in with two authorized accounts and check denial with an unlisted account before first use. Exercise a conflicting write, refresh, import the same batch twice, adjust weights, edit approved text and record an external submission using a test workspace.

## Tailoring

To test without an account, open `/sample`. The two fictional jobs use the same preview as the private workspace. The sample has no access to workspace data and cannot save a draft.

Open an unsubmitted role, choose Tailor and select your private Ascend-Profile.json on this device. The app keeps the parsed profile in the current tab until you disconnect, refresh or sign out. Each member who wants to generate drafts needs a local copy. Members can review saved materials without a profile.

When a file includes a full description, import prefers it and retains separate summary text for comparison. For an unsubmitted role with a summary, a short description or no description, Tailor checks supported public job links automatically. You can also choose Get full posting on Role or Materials. Ascend preserves manual edits and skips automatic retrieval for edited text.

The posting endpoint checks membership with Supabase. The request body contains only a public job URL with query parameters and fragments removed. The server requests that public page or the board's public job API without account credentials, profile details or application text. It checks for a single readable posting and the browser compares the role title and employer. A source can still omit details. Check the source before approval. If retrieval fails, use Open posting and Paste full posting, or explicitly generate from the summary and review the warning.

Read full posting and Original source text let you compare the results. Save role keeps the description without regenerating existing materials. To revise a draft, generate it, review it and use the steps below. Only an explicit save or approval changes the shared workspace.

Confirm the role family, add an optional area of emphasis and check the suggested examples. Evidence match ranks your approved examples against the role and assembles an editable résumé and letter locally. On-device AI is available in supported browsers. If a model download is needed, the app displays a warning before generation. The model receives job details, your emphasis and up to six selected examples with their scope limits. The model selects two examples. The app uses them to prioritize bullets and skills and to assemble the letter from approved facts. Only the proposed first step in the closing sentence uses new model prose. The app checks the example IDs, the prospective wording and the match to the job. If generation fails or the output fails validation, the app labels the preview as an evidence match.

Check the contact line, the job description, the scope of every claim and any review notes. The checks cannot guarantee factual accuracy. Choose the sections you want and click Use selected draft. Edit in Materials, then Save to share the draft with the workspace. A saved version includes the selected text, profile version, evidence IDs, writing method and review notes. Changed text requires fresh approval. No tailoring action submits an application.

To rebuild a profile from local career records, run `node pack-profile.mjs /path/to/records ../Ascend-Profile.json`. Optionally append a local file containing the approved phone number for the contact line. Review the contact header and all evidence before use. The tool requires a new output path outside the repository. Keep the source records and generated profile outside the app directory, version control and hosting settings. Run `npm test` and `npm run build` before deployment.

### Preserving course records

If the career snapshot predates a verified credential, include the current private profile when rebuilding. For example, run `node pack-profile.mjs /path/to/records ../Updated-Profile.json /path/to/phone-source --learning-from ../Ascend-Profile.json`. The optional phone source precedes the flag. The build preserves the learning block for the same person and validates its links. The historical source files stay unchanged.

The optional learning block contains credentials, course topics and completed projects. Tailor suggests credentials by role family and job language. Open Credentials & coursework to change the selection. Projects and topics require a check mark. Proposed course descriptions appear in a separate résumé section and do not count as approved job experience. The on-device writing prompt excludes the learning block. Older profiles still load.
