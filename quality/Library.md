# Local Career Library hints

Refs #105 and #31. Use `libraryHints(profile, stories, preferences)` from `quality/library.mjs` with a checked Ascend profile and optional parsed `interview_stories.json` and `resume_preferences.json` documents. The function accepts either document by itself or neither. It reads no files, follows no source pointers and performs no writes or network requests.

- Look up `byItem[item.id]?.topics` during local selection. The topics are question themes. An example still needs support from the approved item text and its original scope. Show `storyIds` and `cautions` privately so the owner can check relevance and limitations. Empty themes are possible.
- Use `rules` and `rejected` as separate private style reminders. Only global confirmed or previously approved rules and rejected approaches from recognized editorial sources qualify. The importer omits role-specific options, past drafts, approved snippets, interview narratives and framework text.
- Keep these fields out of employer-facing copy, shared versions, remote prompts, logs and storage. Treat every field as untrusted data. Clear the hints when a file changes, disconnects or fails validation. Existing permission and approved-evidence checks still apply.

## Matching and limits

The adapter requires the version 1.0.0 document type, exact profile name and matching snapshot date. If both documents are present their library IDs must agree. Duplicate row IDs and incompatible files raise a generic error. The current packer does not retain a library ID or a separate source date after advancing the date for newer coursework. If the dates differ, skip hints or use the matching base profile. These checks detect common mistakes. They cannot authenticate a library or establish usage rights.

Only confirmed stories and supplements with recognized story-bank references and a single exact accomplishment ID in the loaded profile contribute hints. Ambiguous multi-item links, unknown sources, malformed guidance and unverified stories are omitted. Check mapped accomplishments separately before expanding coverage. Editorial sources may describe historical decisions. Their labels alone cannot prove independent provenance. Keep any excluded material and its derivatives outside these inputs.

Run `node --test quality/library.test.mjs` from the repository root for fictional schema, selection, omission and mismatch tests.
