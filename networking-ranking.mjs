// Offline, single-owner projection. Keys are canonical IDs from the caller.
// clearance must reflect all opt-outs, pending drafts, sends and follow-ups.
// These suggestions never constitute renderer evidence or a role selection.
const key = x => typeof x === 'string' && x.length > 0 && x.trim() === x
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0
function day(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return NaN
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value)
    ? time / 86400000 : NaN
}

const ties = new Map([
  ['Vocal advocate',25], ['Strong tie',22], ['Warm contact',17],
  ['Acquaintance',10], ['Referred contact',6], ['Cold contact',0]
])

function relationship(person, now) {
  const age = now - day(person.lastReciprocalOn)
  const points = {
    ratedTie: ties.get(person.strength) ?? 0,
    sharedEmployer: person.sharedEmployer === true && person.workedTogether !== true ? 5 : 0,
    workedTogether: person.workedTogether === true ? 20 : 0,
    reciprocalConversation: age >= 0 && age <= 90 ? 15 : age > 90 && age <= 365 ? 8 : 0
  }
  const warnings = []
  if (person.lastReciprocalOn != null && !(age >= 0)) warnings.push('Check conversation date')
  return {points, warnings}
}

function uniqueIndex(rows, invalid, field) {
  const index = new Map()
  for (const row of rows) {
    if (!key(row?.key)) { invalid[field]++; continue }
    index.set(row.key, index.has(row.key) ? null : row)
  }
  return index
}

// Dates are Eastern calendar dates. priority is an explicit 0–100 input.
// Only projected fields leave this function. Never pass message bodies.
export function rankNetworking({today, contacts, roles}) {
  const now = day(today)
  if (!Number.isFinite(now)) throw Error('Invalid ranking date')
  const invalid = {contacts:0, roles:0}
  const byEmployer = new Map()
  const excludedRoles = []
  for (const [id, role] of uniqueIndex(roles, invalid, 'roles')) {
    if (!role || role.active !== true || !key(role.employerKey) ||
        (role.application === 'confirmed' && (!key(role.evidence?.ref) ||
          role.evidence.roleKey !== id || role.evidence.employerKey !== role.employerKey)) ||
        (role.application === 'prospect' && role.evidence != null) ||
        !['confirmed','prospect'].includes(role.application) ||
        !(Number.isFinite(role.priority) && role.priority >= 0 && role.priority <= 100)) {
      excludedRoles.push(id)
      continue
    }
    if (!byEmployer.has(role.employerKey)) byEmployer.set(role.employerKey, [])
    byEmployer.get(role.employerKey).push(role)
  }

  const ranked = [], held = []
  for (const [contactKey, person] of uniqueIndex(contacts, invalid, 'contacts')) {
    const hold = reason => held.push({contactKey, reason})
    if (!person) { hold('Conflicting contact identity'); continue }
    if (person.clearance !== 'clear') { hold('Outreach blocked or unchecked'); continue }
    const rolesHere = byEmployer.get(person.employerKey)
    if (!rolesHere) { hold('No eligible employer match'); continue }
    const age = now - day(person.verifiedOn)
    if (!key(person.employerKey) || person.verified !== true || !(age >= 0 && age <= 30)) {
      hold('Verify current employer')
      continue
    }
    if (!ties.has(person.strength)) { hold('Rate relationship'); continue }
    const {points,warnings} = relationship(person, now)
    const matches = rolesHere.map(role => {
      const applied = role.application === 'confirmed'
      const breakdown = {...points, opportunity: Math.round(role.priority * 0.3),
        confirmedApplication: applied ? 10 : 0}
      const score = Object.values(breakdown).reduce((a,b) => a+b,0)
      return {roleKey:role.key, purpose:applied ? 'A' : 'B', score, breakdown}
    }).sort((a,b) => b.score-a.score || compare(a.roleKey,b.roleKey))
    // Prefer warm introductions, preserving raw scores within each tier.
    const warm = points.ratedTie >= ties.get('Warm contact')
    ranked.push({contactKey, warm, score:matches[0].score, matches, warnings})
  }
  ranked.sort((a,b) => Number(b.warm)-Number(a.warm) || b.score-a.score || compare(a.contactKey,b.contactKey))
  held.sort((a,b) => compare(a.contactKey,b.contactKey))
  return {ranked, held, invalid, excludedRoles:excludedRoles.sort()}
}
