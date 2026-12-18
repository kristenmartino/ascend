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

// Only these fixed instructions may leave the private review component. The
// preference file suggests options. It never selects one or supplies prompt text.
export const styleOptions = Object.freeze([
  { code: 'action-first', label: 'Lead with the action',
    instruction: 'Open each example with the specific action or decision. Then explain its purpose and only the outcome the evidence supports.' },
  { code: 'concise', label: 'Keep it concise',
    instruction: 'Remove filler, repeated résumé lines and generic praise. Preserve qualifiers, attribution and every requested subpart.' },
  { code: 'plain-language', label: 'Use plain language',
    instruction: 'Use familiar words, direct verbs and short sentences. Replace vague claims with observable work while preserving necessary technical terms.' },
  { code: 'ownership', label: 'Make individual contributions clear',
    instruction: 'Say what the applicant personally did, who else contributed and who made the decision when known. Keep proposals distinct from results.' },
  { code: 'simple-format', label: 'Use simple formatting',
    instruction: 'Use short paragraphs, standard punctuation and a single-column layout. Avoid tables, icons and decorative headings.' }
].map(option => Object.freeze(option)))

export function styleInstructions(codes = []) {
  if (!Array.isArray(codes) || codes.length > 50 ||
      !Array.from(codes).every(code => styleOptions.some(option => option.code === code))) {
    throw Error('Choose writing preferences from the available options.')
  }
  // A fixed order prevents raw option labels or caller-supplied instructions
  // from escaping via the selected values.
  const selected = new Set(codes)
  return styleOptions.filter(option => selected.has(option.code)).map(option => option.instruction)
}

const signals = {
  'action-first': /\b(?:action[- ]first|action verbs?|strong verbs?|lead (?:with|by)|start (?:with|each bullet)|active voice|concrete (?:work|actions?|examples?)|(?:evidence|proof)[- ]first)\b/i,
  'concise': /\b(?:concise|brevity|brief|succinct|short(?:er)? (?:bullets|paragraphs|sentences)|(?:cut|remove|avoid) (?:filler|repetition|redundancy)|one line|word limit)\b/i,
  'plain-language': /\b(?:plain (?:english|verbs?|language)|direct verbs?|(?:simple|concrete|clear|specific|natural) (?:language|wording)|natural voice|jargon|buzzwords?)\b/i,
  'ownership': /\b(?:own(?:ed|ership)|attribution|credit|contribut(?:ed|or|ion)s?|personal responsibility|(?:credit|support|substantiate|verify|inflated|unsupported) (?:each |all |any )?claims?|overstat\w*|who did what)\b/i,
  'simple-format': /\b(?:single[- ]column|one[- ]column|plain text|simple formatting|punctuation|em dashes?|semicolons?|decorative|tables?)\b/i
}
function suggested(rules) {
  return styleOptions.filter(({ code }) => rules.some(rule =>
    signals[code].test(rule) && !/\b(?:avoid|never|do not|don['’]t|no)\s+(?:us(?:e|ing)\s+)?(?:active voice|plain language|concise|action verbs?|single[- ]column|simple formatting)\b/i.test(rule)
  )).map(({ code }) => code)
}

// Only allow references to the story bank and editorial sources. Never open a
// reference, follow a link, or derive new guidance from application history.
const editorial = /^SRC-(?:MSB|PREFS|WORKFLOW|LIB-README|DECISIONS|AGENTS|USER-BRIEF|ATLAS|OCT|CARDS)(?:[:#][\w.-]+)?$/
const sourced = (row, pattern) => lines(row.sources) && row.sources.length > 0 &&
  row.sources.every(source => pattern.test(source))

// A question theme is usable only when the story and the map agree in both
// directions. A thematic cue cannot qualify a story or supply missing evidence.
function mappedTopics(row, questions) {
  const topics = []
  if (line(row.best_for) && row.best_for.length <= 180) topics.push(row.best_for)
  if (!lines(row.question_ids)) return topics
  for (const key of row.question_ids) {
    const q = questions.get(key)
    if (q?.source !== 'SRC-MSB' || !line(q.question_theme) || q.question_theme.length > 180) continue
    const lists = [q.primary_ids, q.backup_ids]
    if (!lists.every(ids => lines(ids) && ids.every(id))) continue
    if (lists.some(ids => ids.includes(row.id))) topics.push(q.question_theme)
  }
  return topics
}

export function libraryHints(profile, stories, preferences, libraryProfile) {
  if(libraryProfile!=null){
    // Verify the original snapshots first. Only topic hints for exact, still
    // selected evidence can cross dates. Old editorial rules never carry over.
    const old=libraryProfile
    requireMatch(date(old.date)&&date(profile.date)&&old.date<profile.date&&
      old.name===profile.name&&line(old.name)&&Array.isArray(old.jobs)&&Array.isArray(profile.jobs))
    const prior=libraryHints(old,stories,preferences)
    const byItem=Object.create(null)
    const jobs=records(old.jobs)
    const previous=records(old.items)
    for(const item of records(profile.items)){
      const job=profile.jobs.find(j=>j.id===item.job)
      const before=previous.find(i=>i.id===item.id)
      if(job&&before&&line(item.text)&&line(item.variant)&&Array.isArray(item.limits)&&
         JSON.stringify(job)===JSON.stringify(jobs.find(j=>j.id===item.job))&&
         JSON.stringify(before)===JSON.stringify(item)&&prior.byItem[item.id])
        byItem[item.id]=prior.byItem[item.id]
    }
    requireMatch(Object.keys(byItem).length>0)
    return {byItem,rules:[],rejected:[],suggestedStyleCodes:[],
      notice:'Earlier library verified against the matching profile. Only unchanged examples receive topic hints. Older preferences are excluded.'}
  }
  const byItem = Object.create(null)
  const rules = new Set(), rejected = new Set()
  if (stories != null) {
    checkFile(stories, 'interview_stories', profile)
    const available = new Set(records(profile.items).map(item => item.id))
    const questions = new Map(records(stories.question_map ?? []).map(q => [q.id, q]))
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
      entry.topics = [...new Set([...entry.topics, ...row.question_themes, ...mappedTopics(row, questions)])]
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
  return { byItem, rules: [...rules], rejected: [...rejected], suggestedStyleCodes: suggested([...rules]) }
}
