// Pure projection of one owner's append-only history. Dates are Eastern
// calendar dates, not timestamps. Core authorizes records and persists history.
const id = x => typeof x === 'string' && /^[A-Za-z0-9_:-]{1,160}$/.test(x)
const date = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10) === x
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0
const outcomes = ['Introduction','Referral offered','Referral made','Recommendation received','Reference permission']
const replies = ['Reply','Decline',...outcomes]
const purposes = ['A','B','C1','C2','C3']
const fields = ['type','contactKey','purpose','date','sendId','targetId','commitment','override']

function nextDate(sent, hold) {
  const d = new Date(sent.date)
  for (let remaining=7; remaining;) {
    d.setUTCDate(d.getUTCDate()+1)
    if (d.getUTCDay()%6) remaining--
  }
  let due = d.toISOString().slice(0,10)
  if (sent.commitment && sent.commitment < due) due = sent.commitment
  if (sent.override) due = sent.override
  if (hold === undefined) {
    const year = Number(due.slice(0,4)) - Number(due.slice(5,7) === '01')
    hold = {sendBy:year+'-12-19',resumeOn:(year+1)+'-01-05'}
  }
  // Explicit promises and overrides remain visible even during a pause.
  if (hold && due > hold.sendBy && due < hold.resumeOn) {
    if (sent.override || due === sent.commitment) return {due, reviewTiming:true}
    due = hold.resumeOn
  }
  return {due, reviewTiming:false}
}

export function outreachReport({ownerKey,events,today,from='0001-01-01',through=today,hold}) {
  if (!id(ownerKey) || !Array.isArray(events) || ![today,from,through].every(date) ||
      from > through || through > today || (hold && (!date(hold.sendBy) ||
      !date(hold.resumeOn) || hold.sendBy >= hold.resumeOn))) throw Error('Invalid reporting window')
  const index = new Map()
  for (const e of events) {
    if (!e || e.ownerKey !== ownerKey || !id(e.id)) throw Error('Invalid private event scope')
    const prior = index.get(e.id)
    if (prior && fields.some(k=>prior[k] !== e[k])) throw Error('Conflicting event ID')
    if (['Draft','Copy','Skipped'].includes(e.type)) { index.set(e.id,e); continue }
    if (!date(e.date) || e.date > today || !id(e.contactKey) || !purposes.includes(e.purpose))
      throw Error('Invalid event evidence')
    if (e.type === 'Sent') {
      for (const v of [e.commitment,e.override]) if (v != null && (!date(v) || v <= e.date))
        throw Error('Invalid follow-up date')
    } else if (e.type === 'Void' ? !id(e.targetId) : !replies.includes(e.type)) {
      throw Error('Unknown event or missing correction target')
    }
    index.set(e.id,e)
  }
  const same = (a,b) => a && a.contactKey === b.contactKey && a.purpose === b.purpose && a.date <= b.date
  // Correct by appending Void and a new event with its own ID, never editing the original.
  const voided = new Set()
  for (const e of index.values()) if (e.type === 'Void') {
    const original = index.get(e.targetId)
    if (!same(original,e) || original.type === 'Void') throw Error('Invalid correction')
    voided.add(e.targetId)
  }
  const active = [...index.values()].filter(e=>!voided.has(e.id))
  const sent = active.filter(e=>e.type === 'Sent')
  const cohort = sent.filter(e=>from <= e.date && e.date <= through)
  const counted = new Set(cohort.map(e=>e.id))
  const answered = new Set(), declined = new Set()
  const stats = Object.fromEntries(outcomes.map(type=>[type,new Set()]))
  const ask = e => e.contactKey+'|'+e.purpose
  // Unattributed declines pause that contact/purpose for manual reconciliation.
  // They are not evidence that any particular send received a response.
  const pendingDeclines = new Set()
  let unrelated = 0
  for (const e of active) if (replies.includes(e.type)) {
    const original = index.get(e.sendId)
    if (!id(e.sendId) || !same(original,e) || original.type !== 'Sent' || voided.has(original.id)) {
      if (e.type === 'Decline') pendingDeclines.add(ask(e))
      unrelated++
      continue
    }
    answered.add(e.sendId)
    if (e.type === 'Decline') declined.add(ask(e))
    if (counted.has(e.sendId) && outcomes.includes(e.type)) stats[e.type].add(e.sendId)
  }
  const answeredSends = cohort.filter(e=>answered.has(e.id))
  const contacts = rows => new Set(rows.map(e=>e.contactKey)).size
  const rate = (numerator,denominator) => ({numerator,denominator,rate:denominator ? numerator/denominator : null})
  // Cohort filters affect statistics only. A decline outside the window still suppresses reminders.
  const reminders = sent.filter(e=>!answered.has(e.id) && !declined.has(ask(e)) && !pendingDeclines.has(ask(e)))
    .map(e=>({sendId:e.id,contactKey:e.contactKey,purpose:e.purpose,...nextDate(e,hold)}))
    .sort((a,b)=>compare(a.due,b.due)||compare(a.sendId,b.sendId))
  const asks = set => [...set].sort().map(k=>{
    const [contactKey,purpose] = k.split('|')
    return {contactKey,purpose}
  })
  return {messages:rate(answeredSends.length,cohort.length),contacts:rate(contacts(answeredSends),contacts(cohort)),
    outcomes:Object.fromEntries(outcomes.map(type=>[type,stats[type].size])),
    reminders,unrelated,declinedAsks:asks(declined),declinesToReview:asks(pendingDeclines)}
}
