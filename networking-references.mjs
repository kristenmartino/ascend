// Offline private projection only. Core supplies opaque IDs, verified evidence,
// and current authoritative clearance across both members. Never use this
// shortlist as permission to disclose a name, send a request or list a referee.
const id = x => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(x)
const skills = xs => Array.isArray(xs) && xs.length > 0 && Array.from(xs).every(id)
const ties = ['Acquaintance','Warm contact','Strong tie','Vocal advocate']
function date(x) {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return NaN
  const ms = Date.parse(x)
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10) === x ? ms/86400000 : NaN
}

function assess(person, request, now, wanted) {
  const {purpose, role, today, revision} = request
  const {clearance:c, witness:w, permission:p, key} = person
  // "clear" is a cross-purpose decision including pending, declined, competing,
  // fulfilled, cooldown and do-not-contact checks. Unknown is never clear.
  if (c?.state !== 'clear' || c.ownerKey !== person.ownerKey || c.contactKey !== key || c.purpose !== purpose ||
      c.checkedOn !== today || c.revision !== revision ||
      (purpose === 'C3' && (c.roleKey !== role.key || c.employerKey !== role.employerKey))) return 'check-outreach'
  if (purpose === 'C1' && p != null && (p.ownerKey !== person.ownerKey ||
      p.contactKey !== key || p.revision !== revision || p.purpose !== 'C2' ||
      !['granted','never-requested'].includes(p.state))) return 'check-permission'
  if (purpose !== 'C1' && (p?.ownerKey !== person.ownerKey || p.contactKey !== key ||
      p.revision !== revision || p.purpose !== 'C2')) return 'check-permission'
  if (purpose === 'C2' && p?.state !== 'never-requested') return 'check-permission'
  if (purpose === 'C3') {
    if (p.state !== 'granted' ||
        !id(p.ref) || p.roleKey !== role.key || p.employerKey !== role.employerKey ||
        !(date(p.grantedOn) <= now && now < date(p.expiresOn))) return 'check-permission'
  }
  if (w?.verified !== true || w.ownerKey !== person.ownerKey || w.contactKey !== key || !id(w.ref) ||
      w.firsthand !== true || !skills(w.skillKeys)) return 'verify-firsthand-work'
  const matched = [...new Set(w.skillKeys)].filter(k=>wanted.has(k)).sort()
  if (!matched.length) return 'no-relevant-evidence'
  const strength = ties.indexOf(person.strength)
  if (strength < 0) return 'review-relationship'
  const warnings = purpose === 'C3' && p.expiresOn <= role.deadline
    ? ['grant-expires-by-deadline'] : []
  return {contactKey:key, matched, strength:ties[strength], warnings}
}

// Dates are Eastern calendar dates. C3 is a suggestion to ASK for a letter.
// An earlier application is neither inferred nor required.
export function referenceCandidates(request) {
  const {ownerKey, revision, today, purpose, role, contacts, skillKeys} = request
  const now = date(today)
  if (!id(ownerKey) || !id(revision) || !Number.isFinite(now) ||
      !['C1','C2','C3'].includes(purpose) || !skills(skillKeys) ||
      !Array.isArray(contacts)) throw Error('Invalid private reference request')
  const result = {purpose, revision, candidates:[], held:[], warnings:[], invalid:0}
  if (purpose === 'C3') {
    const days = date(role?.deadline)-now
    if (!id(role?.key) || !id(role.employerKey) || role.active !== true ||
        role.letterRequired !== true || !id(role.requirementRef) || !(days > 0)) {
      throw Error('Verify selected role, letter requirement and future deadline')
    }
    result.roleKey = role.key
    if (days <= 7) result.warnings.push('review-short-notice')
    if (days > 366) result.warnings.push('verify-deadline')
  }
  const people = new Map()
  for (const person of contacts) {
    if (person == null) { result.invalid++; continue }
    if (person.ownerKey !== ownerKey) throw Error('Invalid owner scope')
    if (!id(person.key)) { result.invalid++; continue }
    people.set(person.key,people.has(person.key) ? null : person)
  }
  const wanted = new Set(skillKeys)
  for (const contactKey of [...people.keys()].sort()) {
    const person = people.get(contactKey)
    const row = person ? assess(person,request,now,wanted) : 'resolve-identity'
    if (typeof row === 'string') result.held.push({contactKey,reason:row})
    else result.candidates.push(row)
  }
  // Stable sort retains canonical key order for ties.
  result.candidates.sort((a,b)=>b.matched.length-a.matched.length ||
    ties.indexOf(b.strength)-ties.indexOf(a.strength))
  return result
}
