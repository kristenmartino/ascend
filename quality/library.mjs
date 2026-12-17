// Local selection and review hints only. Nothing here substantiates a claim.
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,85}$/.test(value)
const line = value => typeof value === 'string' && value.length <= 2000 &&
  !!value.trim() && !/[\u0000-\u001f\u007f]/.test(value)
const lines = list => Array.isArray(list) && list.length <= 50 && list.every(line)
const date = value => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value

function requireMatch(ok) {
  if (!ok) throw Error('Choose matching Career Library files from the same snapshot as the profile.')
}

function records(rows) {
  requireMatch(Array.isArray(rows) && rows.length <= 1000)
  const seen = new Set()
  for (const row of rows) {
    requireMatch(id(row?.id) && !seen.has(row.id))
    seen.add(row.id)
  }
  return rows
}

function checkFile(file, expected, profile) {
  requireMatch(file?.schema_version === '1.0.0' && file.file === expected &&
    line(file.kb_id) && line(file.subject) && file.subject === profile?.name &&
    date(file.source_snapshot_date) && file.source_snapshot_date === profile.date)
}

// Only allow references to the story bank and editorial sources. Never open a
// reference, follow a link, or derive new guidance from application history.
const editorial = /^SRC-(?:MSB|PREFS|WORKFLOW|LIB-README|DECISIONS|AGENTS|USER-BRIEF|ATLAS|OCT|CARDS)(?:[:#][\w.-]+)?$/
const sourced = (row, pattern) => lines(row.sources) && row.sources.length > 0 &&
  row.sources.every(source => pattern.test(source))

export function libraryHints(profile, stories, preferences) {
  const byItem = Object.create(null)
  const rules = new Set(), rejected = new Set()
  if (stories != null) {
    checkFile(stories, 'interview_stories', profile)
    const available = new Set(records(profile.items).map(item => item.id))
    const retired = stories.removed_story_numbers ?? []
    requireMatch(Array.isArray(retired) && retired.every(Number.isSafeInteger))
    const blocked = new Set(retired.map(n => 'SRC-MSB:story-' + n))
    for (const row of records(stories.stories)) {
      if (!['story', 'supplement'].includes(row.kind) ||
          row.evidence_status !== 'Confirmed' ||
          !line(row.story_bank_status) || !/^confirmed\b/i.test(row.story_bank_status) ||
          /retired|superseded|withdrawn|unverified|conflicting/i.test(row.story_bank_status) ||
          !sourced(row, /^SRC-MSB:[\w-]+$/) || row.sources.some(source => blocked.has(source)) ||
          !lines(row.question_themes) || !lines(row.guardrails)) continue

      // A combined story can describe two different responsibilities. Its
      // question themes cannot safely be attributed to one of them alone.
      const refs = row.accomplishment_ids
      if (!Array.isArray(refs) || refs.length !== 1 || !available.has(refs[0])) continue
      const entry = byItem[refs[0]] ??= { topics: [], storyIds: [], cautions: [] }
      entry.storyIds.push(row.id)
      entry.topics = [...new Set([...entry.topics, ...row.question_themes])]
      entry.cautions = [...new Set([...entry.cautions, ...row.guardrails])]
    }
  }
  if (preferences != null) {
    checkFile(preferences, 'resume_preferences', profile)
    if (stories != null) requireMatch(stories.kb_id === preferences.kb_id)
    for (const row of records(preferences.preferences)) {
      if (row.scope === 'global' && ['Confirmed', 'Previously approved wording'].includes(row.evidence_status) &&
          sourced(row, editorial) && line(row.rule)) rules.add(row.rule)
    }
    for (const row of records(preferences.rejected_approaches)) {
      if (sourced(row, editorial) && line(row.rejected)) rejected.add(row.rejected)
    }
  }
  return { byItem, rules: [...rules], rejected: [...rejected] }
}
