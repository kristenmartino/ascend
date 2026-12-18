import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {answerId, commonAnswer, canRemember} from '../answer-memory.mjs'
import {accepts} from '../screening.mjs'

export const policy = 'materials-1'
// JSONB may reorder object keys in a round trip. Arrays remain ordered.
export const digest = value => createHash('sha256').update(JSON.stringify(value,(_,v)=>
  v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v
)).digest('hex')
export const requireAllowed = condition => {
  if (!condition) throw Error('Unavailable or stale. Reopen the review.')
}
export function exact(object, names) {
  requireAllowed(object && Object.getPrototypeOf(object) === Object.prototype &&
    isDeepStrictEqual(Object.keys(object).sort(), [...names].sort()))
}
// Records and grants come only from the private reviewer store. The caller
// cannot supply a record, an owner, a source label, or an approval decision.
export function resolve(catalog, owner, roleId) {
  const byId = new Map()
  for (const r of catalog) {
    if (r.owner !== owner || r.role !== roleId || !r.id) continue
    requireAllowed(typeof r.id==='string' && r.id.trim() && !byId.has(r.id))
    byId.set(r.id,r)
  }
  function eligible(r, purpose) {
    // A copy cannot establish authority, even if the approved original is
    // also in the catalog. Resolve that original on its own terms.
    return !!r && r.origin==='independent' && r.active===true &&
      Number.isSafeInteger(r.rev) && r.rev>0 && r.policy===policy &&
      Array.isArray(r.uses) && r.uses.includes(purpose) &&
      Array.isArray(r.parents) && !r.parents.length &&
      typeof r.review==='string' && !!r.review.trim() && r.digest===digest(r.body)
  }
  const list = (kind,purpose) => [...byId.values()].filter(r=>r?.kind===kind && eligible(r,purpose))
  function one(kind,purpose) {
    const rows = list(kind,purpose)
    requireAllowed(rows.length===1)
    return rows[0]
  }
  const stamp = r => ({id:r.id,rev:r.rev,proof:digest(r)})
  const job=one('role','draft')
  requireAllowed(job.body.id===roleId)
  function answers(job) {
    return list('answer','reuse').flatMap(r=>{
      const {question,value,scope,audience,fact} = r.body
      const evidence = byId.get(fact?.id)
      if (typeof question?.key!=='string' || !question.key.trim() || !eligible(evidence,'claim') || evidence.kind!=='fact' ||
          evidence.rev!==fact.rev || evidence.digest!==fact.digest ||
          !Array.isArray(evidence.body.answers) || !evidence.body.answers.includes(value) || audience!=='owner' ||
          scope!=='role' || !canRemember(question,job) || commonAnswer(question,job) || !accepts(question,value)) return []
      return [{id:answerId(job,question),question,value,pins:[stamp(r),stamp(evidence)]}]
    })
  }
  return {job:job.body,rolePin:stamp(job),entries:answers(job.body)}
}
