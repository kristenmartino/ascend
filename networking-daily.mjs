import {rankNetworking} from './networking-ranking.mjs'

const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0

// Private review suggestions only. Caller supplies today's fresh, single-owner
// snapshot and the remaining budget after commitments and existing follow-ups.
// No scheduling, sending, role selection, or assumptions about other owners.
export function networkingDay({today, ownerKey, revision, contacts, roles, minutes, minutesPerReview=5, limit=5}) {
  if (![minutes,minutesPerReview,limit].every(Number.isSafeInteger) ||
      minutes < 0 || minutesPerReview < 1 || limit < 0 || limit > 10) {
    throw Error('Invalid review budget')
  }
  // A reference-specific clearance never authorizes general outreach.
  // With scoped inputs require a separate current aggregate decision.
  contacts = Array.from(contacts, person => {
    if (!person) return person
    if (ownerKey != null && ownerKey !== person.ownerKey) throw Error('Invalid owner scope')
    const c = person.dailyClearance
    const scoped = ownerKey != null || revision != null || person.ownerKey != null || c != null
    const clear = scoped ? !!ownerKey && !!revision && c?.state === 'clear' &&
      c.ownerKey === ownerKey && c.contactKey === person.key && c.revision === revision &&
      c.checkedOn === today && c.purpose === 'daily' : person.clearance === 'clear'
    const conflict = (person.permission != null &&
      !['never-requested','granted'].includes(person.permission.state)) ||
      (person.clearance !== undefined && person.clearance !== 'clear' && person.clearance?.state !== 'clear')
    return {...person,clearance:clear && !conflict ? 'clear' : 'held'}
  })
  const {ranked,held,invalid,excludedRoles} = rankNetworking({today,contacts,roles})
  const excluded = new Set(excludedRoles)
  const employers = new Map()
  const seenRoles = new Set(), duplicateRoles = new Set()
  for (const r of roles) {
    if (!r || !excluded.has(r.key)) continue
    if (seenRoles.has(r.key)) duplicateRoles.add(r.key)
    seenRoles.add(r.key)
  }
  for (const role of roles) {
    if (!role || typeof role.key !== 'string' || !role.key || role.key.trim() !== role.key || excluded.has(role.key)) continue
    const id = role.employerKey
    if (!employers.has(id)) employers.set(id, {
      employerKey:id, priority:0, roleKeys:[], status:'no-recorded-match'
    })
    const group = employers.get(id)
    group.priority = Math.max(group.priority, role.priority)
    group.roleKeys.push(role.key)
  }
  const eligible = new Set(ranked.map(row=>row.contactKey))
  const employerOf = new Map()
  for (const person of contacts) {
    const group = employers.get(person?.employerKey)
    if (!group) continue
    if (eligible.has(person.key)) {
      group.status = 'covered'
      employerOf.set(person.key,person.employerKey)
    } else if (group.status !== 'covered') {
      group.status = 'held'
    }
  }
  const reasons = new Map(held.map(row=>[row.contactKey,row.reason]))
  for (const person of contacts) {
    const group = employers.get(person?.employerKey)
    if (!group || group.status === 'covered') continue
    const reason = reasons.get(person.key)
    if (reason === 'Rate relationship') group.status = 'rate'
    if (group.status === 'held' && reason === 'Verify current employer') group.status = 'verify'
  }
  const coverage = [...employers.values()].sort((a,b)=>
    b.priority-a.priority || compare(a.employerKey,b.employerKey))
  for (const group of coverage) group.roleKeys.sort()

  // One person per employer per batch. Coverage uses the entire ranking.
  const capacity = Math.min(limit, Math.floor(minutes/minutesPerReview))
  const seen = new Set()
  const reviews = []
  for (const row of ranked) {
    if (reviews.length >= capacity) break
    const employerKey = employerOf.get(row.contactKey)
    if (seen.has(employerKey)) continue
    seen.add(employerKey)
    reviews.push({...row,employerKey,action:'Review contact and choose role'})
  }
  return {today,duplicateRoles:[...duplicateRoles].sort(),invalid,reviews,minutesUsed:reviews.length*minutesPerReview,coverage,excludedRoles}
}
