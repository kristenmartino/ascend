// Networking draft templates (#64).
//
// Pure and deterministic: the same input always produces the same output. No storage,
// network, clock, randomness or AI. The caller (Core's evidence adapter) supplies every
// fact; anything missing or ambiguous fails closed with a blocker. Ascend never sends
// these drafts. Purpose codes are display labels only and are unrelated to job tracks A/B.

export const PURPOSES = Object.freeze({
  A: Object.freeze({label: 'Already applied', key: 'application'}),
  B: Object.freeze({label: 'Reconnect', key: 'reconnect'}),
  C1: Object.freeze({label: 'LinkedIn recommendation', key: 'recommendation'}),
  C2: Object.freeze({label: 'Reference permission', key: 'reference'}),
  C3: Object.freeze({label: 'Written recommendation letter', key: 'letter'})
})

// Verification older than this many days is stale.
export const STALE_AFTER_DAYS = 30
// A letter deadline this close is flagged as short notice.
export const SHORT_NOTICE_DAYS = 7
// Seasonal defaults (month-day) when the caller does not provide sendBy or resumeOn.
export const HOLIDAY_DEFAULTS = Object.freeze({start: '12-01', sendBy: '12-19', resumeOn: '01-05', newYearEnd: '01-31'})

const LIMITS = {firstName: 40, company: 120, roleTitle: 120, roleKey: 200, context: 400, background: 300}
const STRING_FIELDS = ['firstName', 'company', 'roleTitle', 'roleKey', 'context', 'background', 'deadline', 'today', 'sendBy', 'resumeOn', 'verifiedOn', 'variant']
const BOOLEAN_FIELDS = ['confirmed', 'active', 'verified']
const LABELS = {
  firstName: 'first name', company: 'company', roleTitle: 'role title', roleKey: 'role',
  context: 'how you know them', background: 'your background', deadline: 'letter deadline',
  today: 'today’s date', sendBy: 'send-by date', resumeOn: 'resume date', verifiedOn: 'verification date'
}
const PLACEHOLDER = /\[[^\]]*\]|\{\{[^}]*\}\}|\{[^}]*\}|<[^>]*>|\b(?:TODO|TBD|XXX+|FIXME)\b|lorem ipsum/i
const END_OF_YEAR = /\b(?:holidays?|holiday season|year wraps up|end of the year|year[- ]end|this time of year|merry christmas|happy hanukkah|happy kwanzaa|season['’]?s greetings)\b/i
const NEW_YEAR = /\bnew year\b/i
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Thursday', 'Friday', 'Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday'] // day 0 = 1970-01-01

// ---- Dates: YYYY-MM-DD Eastern calendar dates, handled as whole UTC day numbers ----

export function dayNumber(value) {
  if (typeof value !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return null
  const [y, mo, d] = [+m[1], +m[2], +m[3]]
  const t = Date.UTC(y, mo - 1, d)
  const dt = new Date(t)
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return t / 86400000
}
const parts = n => {
  const dt = new Date(n * 86400000)
  return {y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate()}
}
const at = (y, md) => dayNumber(y + '-' + md)
function longDate(n, today) {
  const {y, m, d} = parts(n)
  const weekday = WEEKDAYS[((n % 7) + 7) % 7]
  return weekday + ', ' + MONTHS[m - 1] + ' ' + d + (y === parts(today).y ? '' : ', ' + y)
}
const shortDate = n => MONTHS[parts(n).m - 1] + ' ' + parts(n).d

// Works out which greeting applies on `today` and whether outreach is in the holiday pause.
// Phases: 'end-of-year' (Dec 1 through sendBy), 'held' (after sendBy, before resumeOn),
// 'new-year' (resumeOn through Jan 31) and 'evergreen' (everything else).
export function seasonFor({today, sendBy, resumeOn} = {}) {
  const t = dayNumber(today)
  const blockers = [], warnings = []
  if (t === null) return {phase: null, blockers: ['Add today’s date as YYYY-MM-DD.'], warnings}
  const {y, m} = parts(t)
  const year = m === 1 ? y - 1 : y // the December that starts this season
  const start = at(year, HOLIDAY_DEFAULTS.start), end = at(year + 1, HOLIDAY_DEFAULTS.newYearEnd)
  const inWindow = t >= start && t <= end
  let send = at(year, HOLIDAY_DEFAULTS.sendBy), resume = at(year + 1, HOLIDAY_DEFAULTS.resumeOn)
  const given = {sendBy, resumeOn}
  const defaults = []
  for (const key of ['sendBy', 'resumeOn']) {
    if (given[key] === undefined || given[key] === '') { defaults.push(key); continue }
    const n = dayNumber(given[key])
    if (n === null) { blockers.push('Use YYYY-MM-DD for the ' + LABELS[key] + '.'); continue }
    const p = parts(n)
    const fits = key === 'sendBy'
      ? p.y === year && (p.m === 12 || (p.m === 11 && p.d >= 15))
      : p.y === year + 1 && p.m === 1
    if (fits) { if (key === 'sendBy') send = n; else resume = n }
    else if (inWindow) { blockers.push('The ' + LABELS[key] + ' ' + given[key] + ' does not belong to this holiday season.') }
  }
  if (resume <= send) blockers.push('The resume date must come after the send-by date.')
  if (blockers.length) return {phase: null, blockers, warnings}
  if (inWindow && defaults.length)
    warnings.push('Using the default holiday dates: send by ' + shortDate(send) + ', resume ' + shortDate(resume) + '.')
  let phase = 'evergreen'
  if (t >= start && t <= send) phase = 'end-of-year'
  else if (t > send && t < resume) phase = 'held'
  else if (t >= resume && t <= end) phase = 'new-year'
  if (phase === 'end-of-year' && t === send) warnings.push('Today is the last day to send before the holiday pause.')
  return {phase, sendBy: send, resumeOn: resume, blockers, warnings}
}

// ---- Input cleaning ----

function clean(input) {
  const out = {}, blockers = []
  for (const key of STRING_FIELDS) {
    const v = input[key]
    if (v === undefined || v === null) continue
    if (typeof v !== 'string') { blockers.push('The ' + (LABELS[key] || key) + ' must be text.'); continue }
    const s = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (!s) continue
    if (LIMITS[key] && s.length > LIMITS[key]) { blockers.push('Shorten the ' + LABELS[key] + ' to ' + LIMITS[key] + ' characters.'); continue }
    if (PLACEHOLDER.test(s)) { blockers.push('Replace the placeholder in the ' + (LABELS[key] || key) + '.'); continue }
    out[key] = s
  }
  for (const key of BOOLEAN_FIELDS) out[key] = input[key] === true // anything but true fails closed
  if (out.firstName && !/^[\p{L}\p{M}][\p{L}\p{M}'’. -]*$/u.test(out.firstName)) {
    blockers.push('Use only the contact’s first name.')
    delete out.firstName
  }
  return {v: out, blockers}
}
const sentence = s => {
  if (!s) return ''
  const t = s[0].toUpperCase() + s.slice(1)
  return /[.!?…]["'”’)]?$/.test(t) ? t : t + '.'
}
const slot = (value, label) => value || '[' + label + ']'

// ---- Wording ----

const GREETING = {
  'evergreen': 'I hope things are going well on your end.',
  'end-of-year': 'I hope you’re getting a little breathing room as the year wraps up.',
  'new-year': 'I hope your new year is off to a good start.'
}
const SOFTENER = {
  A: {
    'evergreen': 'If now isn’t a good time, I completely understand.',
    'end-of-year': 'I know this time of year gets busy, so please don’t feel any rush.',
    'new-year': 'I know January can be hectic, so whenever works is great.'
  },
  B: {
    'evergreen': 'No pressure at all if things are busy.',
    'end-of-year': 'No rush at all with everything going on this time of year.',
    'new-year': 'No rush at all while everyone settles back in.'
  },
  C1: {
    'evergreen': 'And if it’s not something you have time for, no worries at all.',
    'end-of-year': 'There’s no rush at all, especially with the holidays.',
    'new-year': 'There’s no rush at all, and no worries if it’s not something you have time for.'
  },
  C2: {
    'evergreen': 'It’s completely fine to say no.',
    'end-of-year': 'There’s no need to reply over the holidays, and it’s completely fine to say no.',
    'new-year': 'It’s completely fine to say no, and there’s no rush.'
  },
  C3: {
    'evergreen': 'If it isn’t a good time, I completely understand.',
    'end-of-year': 'I know the holidays are busy, so please don’t hesitate to say no.',
    'new-year': 'I know January can be busy, so please don’t hesitate to say no.'
  }
}
const ASK_B = {
  'evergreen': 'Would you be up for a quick catch-up call sometime in the next few weeks?',
  'end-of-year': 'Would you be up for a quick catch-up call sometime in the new year?',
  'new-year': 'Would you be up for a quick catch-up call sometime in the next few weeks?'
}

function body(purpose, v, season, extra) {
  const greet = GREETING[season]
  const intro = [greet, sentence(v.context), sentence(v.background)].filter(Boolean).join(' ')
  const soft = SOFTENER[purpose][season]
  switch (purpose) {
    case 'A': return [
      [greet, 'I wanted to share that I applied for the ' + slot(v.roleTitle, 'role title') + ' role at ' + v.company + '.',
        sentence(v.context), sentence(v.background)].filter(Boolean).join(' '),
      'Would you be open to a short conversation about what the team values in this role? ' + soft + ' Either way, thank you for reading this.'
    ]
    case 'B': return [
      [greet, sentence(slot(v.context, 'how you know them')), 'I wanted to reach out and reconnect.',
        sentence(v.background)].filter(Boolean).join(' '),
      ASK_B[season] + ' I’d love to hear what you’ve been working on. ' + soft
    ]
    case 'C1': return [
      v.context ? intro : [greet, '[how you know them]', sentence(v.background)].filter(Boolean).join(' '),
      'I’m refreshing my LinkedIn profile as part of my job search, and a recommendation from you would mean a lot. ' +
        'Would you be open to writing a short one about our work together? I’m happy to send a few points to make it easier. ' + soft
    ]
    case 'C2': return [
      v.context ? intro : [greet, '[how you know them]', sentence(v.background)].filter(Boolean).join(' '),
      'I’m in the middle of a job search, and before I list anyone, I wanted to ask: would you be comfortable being a professional reference for me' +
        (v.roleTitle ? ' for ' + v.roleTitle + ' roles' : '') + '? If so, I’ll let you know before any employer gets in touch. ' + soft
    ]
    case 'C3': return [
      v.context ? intro : [greet, '[how you know them]', sentence(v.background)].filter(Boolean).join(' '),
      'I’m applying for the ' + slot(v.roleTitle, 'role title') + ' role at ' + slot(v.company, 'company') +
        ', and the application asks for a letter of recommendation by ' + extra.deadline + '. Would you be willing to write one? ' +
        'I can send the job description, my résumé and a few points that might help. ' +
        (extra.shortNotice ? 'I know that’s a short turnaround, so please don’t hesitate to say no.' : soft)
    ]
  }
}

// ---- Main entry ----

// renderNetworkingDraft(input) -> {text, blockers, warnings, variant}
// Contract from #64. Optional additions (Core may adopt or drop): verifiedOn (YYYY-MM-DD of the
// last employer check) and variant ('auto' | 'evergreen' | 'holiday'). Extra fields are ignored.
export function renderNetworkingDraft(input) {
  const blockers = [], warnings = []
  const done = (text = '', variant = null) => ({text, blockers, warnings, variant})
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    blockers.push('Nothing to draft.')
    return done()
  }
  const purpose = input.purpose
  if (typeof purpose !== 'string' || !Object.hasOwn(PURPOSES, purpose)) {
    blockers.push('Choose a purpose: A, B, C1, C2 or C3.')
    return done()
  }
  const {v, blockers: invalid} = clean(input)
  blockers.push(...invalid)
  const season = seasonFor(v)
  blockers.push(...season.blockers)
  warnings.push(...season.warnings)
  if (!season.phase) return done()
  const today = dayNumber(v.today)
  if (input.variant !== undefined && !['auto', 'evergreen', 'holiday'].includes(input.variant))
    blockers.push('Choose the auto, evergreen or holiday wording.')

  // Eligibility. Failures here produce no text, so a reviewer never sees a draft for an
  // ineligible purpose and nothing falls back to a different purpose.
  const ineligible = []
  if (purpose === 'A') {
    if (!v.roleKey) ineligible.push('Choose the specific role this note is about.')
    if (!v.confirmed) ineligible.push('Only a confirmed application can be mentioned. A date, employer name or possible match is not enough.')
    if (!v.active) ineligible.push('This application is not marked active.')
    if (!v.company) ineligible.push('Add the contact’s current company.')
    if (!v.verified) ineligible.push('Verify that the contact currently works at this company.')
  }
  if (purpose === 'C3') {
    if (!v.roleKey) ineligible.push('Choose the role the letter is for.')
    if (input.active === false) ineligible.push('This role is no longer active.')
    const d = dayNumber(v.deadline)
    if (!v.deadline) ineligible.push('Add the letter deadline.')
    else if (d === null) ineligible.push('Use YYYY-MM-DD for the letter deadline.')
    else if (d <= today) ineligible.push('The letter deadline is today or has passed.')
  }
  // Verification freshness.
  if (v.verifiedOn !== undefined) {
    const n = dayNumber(v.verifiedOn)
    const stale = n === null ? 'Use YYYY-MM-DD for the verification date.'
      : n > today ? 'The verification date is in the future.'
      : today - n > STALE_AFTER_DAYS ? 'Contact details were last verified on ' + v.verifiedOn + '. Verify them again.' : ''
    if (stale) (purpose === 'A' ? ineligible : warnings).push(stale)
  } else if (purpose === 'A' && v.verified) {
    warnings.push('No verification date was provided. Confirm the contact’s company is current.')
  }
  if (purpose !== 'A' && !v.verified && !(v.verifiedOn && warnings.some(w => w.startsWith('Contact details were last verified'))))
    warnings.push('Contact details are not verified.')
  if (ineligible.length) {
    blockers.push(...ineligible)
    return done()
  }

  // Missing information that the reviewer can fill in.
  const need = {A: ['firstName', 'roleTitle'], B: ['firstName', 'context'], C1: ['firstName', 'context'],
    C2: ['firstName', 'context'], C3: ['firstName', 'context', 'company', 'roleTitle']}[purpose]
  for (const key of need) if (!v[key]) blockers.push('Add ' + LABELS[key] + '.')
  if (!v.background) warnings.push('Optional: add a line about your background to make the note more specific.')

  // Season and holiday pause.
  let phase = season.phase
  let extra = {}
  if (purpose === 'C3') {
    const d = dayNumber(v.deadline)
    extra.deadline = longDate(d, today)
    extra.shortNotice = d - today <= SHORT_NOTICE_DAYS
    if (extra.shortNotice) warnings.push('The deadline is ' + (d - today) + (d - today === 1 ? ' day' : ' days') + ' away.')
    if (d - today > 366) warnings.push('Check the letter deadline. It is more than a year away.')
    if (phase === 'held' && d < season.resumeOn) {
      warnings.push('The deadline falls during the holiday pause. Send only if the timing can’t wait.')
      phase = 'evergreen'
    }
  }
  if (phase === 'held') {
    blockers.push('Holiday pause: hold this note until ' + longDate(season.resumeOn, today) + '.')
    phase = 'new-year' // written for the day it will be sent
  }
  let variant = phase
  const choice = input.variant ?? 'auto'
  if (choice === 'evergreen') variant = 'evergreen'
  if (choice === 'holiday' && variant === 'evergreen')
    warnings.push('The holiday wording is out of season. Using the evergreen version.')

  const name = slot(v.firstName, 'first name')
  const text = ['Hi ' + name + ',', ...body(purpose, v, variant, extra)].join('\n\n')
  return done(text, variant === 'evergreen' ? 'evergreen' : 'holiday-' + variant)
}

// Checks text a person has edited (or a kept suggestion) on a given date. Edits themselves
// belong to N2 (#65); this only reports problems. Returns {blockers, warnings}.
export function reviewDraftText(text, {today, sendBy, resumeOn} = {}) {
  const blockers = [], warnings = []
  if (typeof text !== 'string' || !text.trim()) return {blockers: ['Write the note first.'], warnings}
  if (PLACEHOLDER.test(text)) blockers.push('Fill in or remove the placeholders.')
  const season = seasonFor({today, sendBy, resumeOn})
  if (!season.phase) return {blockers: [...blockers, ...season.blockers], warnings}
  const t = dayNumber(today)
  const {y, m} = parts(t)
  const dec1 = at(m === 1 ? y - 1 : y, HOLIDAY_DEFAULTS.start)
  // End-of-year wording is only current until the send-by date; held notes go out in January.
  if (END_OF_YEAR.test(text) && season.phase !== 'end-of-year')
    blockers.push('Update the seasonal greeting. End-of-year wording is out of date.')
  if (NEW_YEAR.test(text) && !(t >= dec1 && ['end-of-year', 'held', 'new-year'].includes(season.phase)))
    blockers.push('Update the seasonal greeting. New-year wording is out of date.')
  return {blockers, warnings}
}
