// A reviewer's account of employer evidence is never a journal decision or a retry.
import {heldDraft,requirePriorChecks,requireDraftReview} from './draft-review.mjs'
import {privateRecord} from './review-store.mjs'
import {publicPosting} from './posting.mjs'
import {emailIn,validEmail} from './delivery.mjs'
import {fields} from './standing.mjs'
import {isSubmitted,today} from './workflow.mjs'
import {currentProof} from './screening.mjs'

const stop='Check the earlier attempt, exact posting and evidence before approving.'
const requireValid=(ok,msg=stop)=>{if(!ok)throw Error(msg)}
const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k))
const plain=(v,n)=>typeof v==='string'&&v.trim()===v&&v.length<=n&&!/[\p{Cc}\p{Cf}<>]/u.test(v)
export function preferences(record){
  const message='Check each preference and remove any unsupported characters.'
  requireValid(exact(record,['type','values'])&&record.type==='standing-v1'&&
    exact(record.values,fields.map(f=>f.key)),message)
  const values={}
  for(const f of fields){
    const v=record.values[f.key]
    requireValid(v===''||(f.choices.length?f.choices.includes(v):plain(v,f.maxLength)),message)
    values[f.key]=v
  }
  return {type:'standing-v1',values}
}

export const isManual=run=>run?.state==='manual'&&['questions','changed'].includes(run.reason)
export const previousAttempt=j=>isManual(j?.dispatch)||!!j?.versions?.some(v=>isManual(v.dispatch))
export const previouslyReviewed=j=>j.versions.slice(j.dispatch.version).some(v=>v.approvedAt||v.approvedBy)
// Receipt-only access after a renewed approval. Do not extend heldDraft,
// which would also enable another inspection or review.
export function renewal(job){
  if(!isManual(job?.dispatch)||!['Approved','Preparing','Saved'].includes(job.status)||
    !heldDraft({...job,status:'Preparing'}))return null
  const versions=job.versions.slice(job.dispatch.version).filter(v=>v.approvedBy||v.approvedAt)
  const v=versions[0]
  if(versions.length!==1||v.approvedBy!==job.dispatch.by||v.reviewedForm?.version!==v.number||
    v.reviewedForm.jobId!==job.id||!(Date.parse(v.approvedAt)>=Date.parse(job.dispatch.finishedAt))||
    ['company','title','reqId','url'].some(k=>v[k]!==job[k]))return null
  return v
}
export function attempt(job,actor){
  const r=job?.dispatch
  requireValid((heldDraft(job)||renewal(job))&&r.by===actor&&actor&&job.reqId&&String(job.reqId)===publicPosting(job.url)?.id&&
    validEmail(r.email)&&Date.parse(r.at)<=Date.parse(r.finishedAt)&&Date.parse(r.finishedAt)<=Date.now())
  const version=job.versions[r.version-1]
  requireValid(Date.parse(version.approvedAt)<=Date.parse(r.at))
  return JSON.stringify([job.id,r.id,actor,r.version,version.approvedAt,r.reason,r.at,r.finishedAt,
    r.email,r.letter,job.company,job.title,job.reqId,job.url,r.url])
}
const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
  new TextEncoder().encode(text))),x=>x.toString(16).padStart(2,'0')).join('')
export const sources=['Signed-in employer portal','Written employer confirmation','Employer receipt']
export function evidence(job,item){
  requireValid(exact(item,['result','source','reference','date','req','url','matched','at'])&&
    item.req===String(job.reqId)&&item.url===job.dispatch.url&&item.matched===true&&
    Number.isSafeInteger(item.at)&&item.at>=Date.parse(job.dispatch.finishedAt)&&item.at<=Date.now())
  if(item.result==='conflict')requireValid(item.source===''&&item.reference===''&&item.date==='')
  else{
    requireValid(['received','not-received'].includes(item.result)&&sources.includes(item.source)&&
      (item.result==='received'||item.source!==sources[2])&&plain(item.reference,120)&&
      /^[a-zA-Z0-9][a-zA-Z0-9._/-]{2,119}$/.test(item.reference)&&
      !/^(none|unknown|n\/?a|missing|no[-_.]?(mail|email|receipt|record|match)|not[-_.]?found)$/i.test(item.reference))
    const version=renewal(job)
    if(version&&item.result==='received')requireValid(item.date>=today(new Date(version.approvedAt)))
    requireValid(/^\d{4}-\d{2}-\d{2}$/.test(item.date)&&Number.isFinite(Date.parse(item.date))&&
      new Date(item.date).toISOString().slice(0,10)===item.date&&item.date<=new Date(item.at).toISOString().slice(0,10)&&
      (item.result==='received'||item.date>=new Date(job.dispatch.finishedAt).toISOString().slice(0,10)))
  }
  return item
}

export function outcome(data){
  if(!data)return 'unknown'
  if(data.used&&data.entries.length===2&&data.entries[1].result==='received')return 'received'
  const results=new Set(data.entries.map(e=>e.result))
  if(results.size!==1||results.has('conflict'))return 'conflict'
  return data.used?'used':data.entries[0].result
}
export function reviewData(job,scope,data){
  requireValid(exact(data,['type','scope','entries','used'])&&data.type==='attempt-v1'&&data.scope===scope&&
    Array.isArray(data.entries)&&data.entries.length>=1&&data.entries.length<=3)
  data.entries.forEach(e=>evidence(job,e))
  requireValid(!data.used||Number.isSafeInteger(data.used)&&data.used>=data.entries[0].at&&data.used<=Date.now())
  requireValid(data.used===null||data.entries[0].result==='not-received'&&!!data.used)
  const second=data.entries[1]
  if(second?.result==='received'){
    const approved=renewal(job)
    requireValid(approved&&data.used&&second.at>=Math.max(data.used,Date.parse(approved.approvedAt))&&
      second.date>=today(new Date(approved.approvedAt)))
  }else if(second)requireValid(second.result==='conflict'&&second.at>=data.entries[0].at)
  const third=data.entries[2]
  if(third)requireValid(second.result==='received'&&third.result==='conflict'&&third.at>=second.at)
  return data
}
export async function reviewAccess(config,auth,current,job,change,request=fetch){
  if(!job){
    const update=change&&preferences({type:'standing-v1',values:change.values})
    return privateRecord(config,auth,current,'v:review2:standing',preferences,
      change&&{revision:change.revision,update:()=>update},request)
  }
  const scope=await hash(attempt(job,auth.user.email))
  const name='v:review2:attempt:'+await hash(JSON.stringify([job.id,job.dispatch.id]))
  const decode=data=>reviewData(job,scope,data)
  const update=data=>{
    if(change.use){
      requireValid(outcome(data)==='not-received'&&!previouslyReviewed(job)&&
        data.entries[0].at<change.use&&change.use<=Date.now())
      return {...data,used:Date.now()}
    }
    const next=evidence(job,{...change.entry,at:Date.now()})
    const state=outcome(data)
    if(renewal(job))requireValid(next.result!=='not-received')
    requireValid(!data||next.result==='conflict'&&state!=='conflict'||
      state==='used'&&next.result==='received'&&renewal(job))
    return {type:'attempt-v1',scope,entries:[...(data?.entries||[]),next],used:data?.used??null}
  }
  return privateRecord(config,auth,current,name,decode,change&&{revision:change.revision,update},request)
}

// Enforced at the shared save boundary as well as in the individual dialog.
// A bulk change, restored role, indirect status change or earlier approval cannot reuse this review.
export function protectedChange(data,next,actor,proof){
  const prior=new Map(data.jobs.filter(previousAttempt).map(j=>[j.id,j]))
  let held=null
  for(const j of next.jobs){
    const old=prior.get(j.id)
    if(!old||old===j||isSubmitted(old))continue
    const added=j.versions.some((v,i)=>v.approvedAt&&v.approvedAt!==old.versions[i]?.approvedAt)
    const approving=added||j.status==='Approved'&&old.status!=='Approved'
    const recording=isSubmitted(j)
    if(!approving&&!recording)continue
    requireValid(!held&&proof?.original===old&&proof.revision>0&&recording!==approving)
    attempt(old,actor)
    requirePriorChecks(data,old,actor,old.versions.at(-1).number)
    const unchanged=['id','url','title','company','reqId'].every(k=>old[k]===j[k])
    requireValid(unchanged&&JSON.stringify(old.versions[old.dispatch.version-1])===
      JSON.stringify(j.versions[old.dispatch.version-1]))
    if(approving){
      const v=j.versions.at(-1)
      requireValid(!previouslyReviewed(old)&&v?.approvedBy===actor&&v.number>old.dispatch.version&&
        j.status==='Approved'&&v.reviewedForm&&j.dispatch===old.dispatch&&
        ['answers','coverLetter','resume'].every(k=>j[k]===proof.draft[k])&&
        emailIn(j.resume)?.toLowerCase()===old.dispatch.email.toLowerCase()&&
        proof.check.at>proof.at&&currentProof(proof.review.row.preview.screen))
      requireDraftReview(data,old,proof.draft,proof.check,actor,proof.review)
    }else{
      requireValid(j.appliedOn<=proof.date,'The application date must be on or before the receipt date.')
      requireValid(j.externalSubmission?.recordedBy===actor&&j.dispatch?.id===old.dispatch.id&&j.dispatch.state==='recorded'&&
        JSON.stringify(old.versions)===JSON.stringify(j.versions))
      const reviewed=renewal(old)
      if(reviewed)requireValid(j.appliedOn>=today(new Date(reviewed.approvedAt)),
        'Check the application date against the renewed approval and receipt.')
    }
    held={job:old,approving}
  }
  requireValid(!proof||held)
  return held
}
