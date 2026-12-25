// An applicant can read only the journal entry for the current saved attempt.
// No receipt projection, grant, retry, worker session or applicant input.
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {submissionHold} from './submission-pause.mjs'
import {receiptSyncHold} from './recovery-policy.mjs'
import {destination,packet,reviewCommitment} from './delivery.mjs'
import {matchesRecipient} from './signed-materials.mjs'
import {workspaceStore,validReceipt} from './application-service.mjs'
import {keys} from './history-check.mjs'
import {connection} from './journal-connection.mjs'
import {reviewedQuestions} from './greenhouse-menus.mjs'
import {inspectHeldBoard} from './supervised-inspection.mjs'

const closed={status:423},denied={status:403}
function allowed(input){
  if(!input||typeof input.id!=='string'||!input.id||input.id.length>128||
    typeof input.attemptId!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(input.attemptId)||
    input.version!==2||!Number.isSafeInteger(input.revision)||input.revision<0)return false
  return Object.keys(input).sort().join()===(
    input.action==='inspect'?'action,attemptId,id,revision,version':'attemptId,id,revision,version')
}

async function readAttempt(job,actor,log){
  const v=job.versions?.at(-1),form=v?.reviewedForm,r=job.dispatch
  const target=destination(job)
  if(!r?.id||r.by!==actor||r.email!==actor||'initiatedBy' in r||r.version!==2||
    job.status!=='Approved'||v?.number!==2||v.approvedBy!==actor||!v.approvedAt||
    target?.provider!=='greenhouse'||target.url!==r.url||job.url!==r.url||
    !Array.isArray(job.attemptIds)||job.attemptIds.at(-1)!==r.id||
    new Set(job.attemptIds).size!==job.attemptIds.length||form?.jobId!==job.id||
    form.version!==v.number||form.letter!==false||form.digest!==reviewedQuestions||
    r.screenDigest!==form.digest||r.answerCount!==6||!Array.isArray(form.answers)||form.answers.length!==6||
    !['running','uncertain','manual'].includes(r.state)||log.recovery()!==true)return
  const docs=packet(job,r.email)
  const start=await log.start(r.id)
  const dest=createHash('sha256').update(r.url).digest('hex')
  const s=start?.payload
  const {state,reason,letter,finishedAt,...original}=r
  if(start?.kind!=='start'||start.run_id!==r.id||!start.event_id||start.destination!==dest||
    !Number.isSafeInteger(start.seq)||start.seq<1||s?.id!==job.id||!same(s.run,{...original,state:'running'})||
    !same(s.version,v)||!same(s.identity,keys(job))||s.description!==job.description||
    s.descriptionKind!==job.descriptionKind||!same(s.reviewedAnswers,form.answers)||s.letter!==false||
    !same(s.contact,{first:docs.first,last:docs.last,email:docs.email,phone:docs.phone})||
    s.reviewDigest!==await reviewCommitment(job,docs,{digest:form.digest,answers:form.answers,
      letter:false,at:s.screenAt},r.url))return
  const event=await log.head(r.url)
  if(!event?.event_id||event.run_id!==r.id||event.destination!==dest)return
  if(event.kind==='start')return same(start,event)&&state==='running'?'waiting':undefined
  if(event.kind==='decision')return 'unverified'
  if(event.kind!=='result'||event.event_id===start.event_id||event.seq!==start.seq+1)return
  const p=event.payload,o=p?.outcome
  if(!o?.reason||!Number.isFinite(Date.parse(p.at)))return
  if(state!=='running'&&(p.at!==finishedAt||o.reason!==reason||o.letter!==letter))return
  if(o.reason!=='confirmed')return 'unverified'
  // Only the server's durable, verified result is affirmative. The journal
  // stores answer pairs, not the employer HTML, challenge or raw receipt.
  if(state!=='running'||!Number.isFinite(Date.parse(r.at))||!Number.isSafeInteger(p.dispatchMs)||p.dispatchMs<Date.parse(r.at)||
    p.dispatchMs>Date.parse(p.at)||!Number.isFinite(Date.parse(p.workerAt))||
    o.contact?.length!==4||!Array.isArray(o.responses)||
    !validReceipt(o,s,o.responses.map(pair=>pair?.question)))return 'unverified'
  return 'confirmed'
}

export async function statusOnly(input,store,applicant=matchesRecipient,inspect=inspectHeldBoard){
  if(!submissionHold||!receiptSyncHold||store.held!==true||!allowed(input))return closed
  try{
    const actor=await store.account(),owner=store.owner()
    if(!owner||!actor||!store.candidate(owner)||!await applicant(actor))return denied
    const row=await store.read()
    if(row?.revision!==input.revision||row.data?.automatedSubmissionsPaused!==true)return closed
    const jobs=row.data.jobs.filter(j=>j.id===input.id)
    if(jobs.length!==1)return closed
    const job=jobs[0]
    // The viewer identifies the attempt it originally opened. Read the ID only
    // from the authenticated workspace and stop on a stale or replaced record.
    if(job.dispatch?.id!==input.attemptId)return closed
    const tracking=await readAttempt(job,actor,store.log)
    if(!tracking)return closed
    const result={status:200,held:true,receiptPaused:true,prior:true}
    if(input.action==='inspect'){
      if(tracking!=='unverified'||job.dispatch.state!=='uncertain')return closed
      const {url,title,company,reqId}=job
      const value=await inspect({url,title,company,reqId})
      if(!['matched','changed','unavailable','verification','human','email','login'].includes(value))return closed
      result.inspection=value
    }
    if(await store.account()!==actor||store.owner()!==owner||!store.candidate(owner))return denied
    const latest=await store.read()
    if(latest?.revision!==input.revision||latest.data?.automatedSubmissionsPaused!==true||
      !same(latest.data.jobs.filter(j=>j.id===input.id),jobs))return closed
    if(input.action==='inspect'&&await readAttempt(job,actor,store.log)!==tracking)return closed
    return {...result,tracking}
  }catch{return closed}
}

// The channel's only capabilities here are the two member-bound reads.
export function readChannel(get){
  return {mode:'recovery',get expires(){return get().expires},call(op,...args){
    if(op!=='recovery_start'&&op!=='recovery_head')throw Error('Read only')
    return get().call(op,...args)
  }}
}
export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store')
  if(req.method!=='POST')return res.status(405).end()
  const origin=process.env.ASCEND_APPLICATION_ORIGIN
  if(!origin?.startsWith('https://')||req.headers.origin!==origin||
    req.headers['sec-fetch-site']!=='same-origin'||req.headers['content-type']!=='application/json')return res.status(403).end()
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const auth=req.headers.authorization
  if(!base||!key||!/^Bearer [^\s]+$/.test(auth||''))return res.status(401).end()
  if(!allowed(req.body))return res.status(423).json(closed)
  let channel
  try{
    const reader=readChannel(()=>{
      const config=process.env.ASCEND_RECOVERY_DB
      if(!config||config===process.env.ASCEND_DELIVERY_DB)throw Error('Unavailable')
      return channel??=connection(base,'recovery',config)
    })
    const result=await statusOnly(req.body,workspaceStore(base,key,auth,fetch,reader))
    return res.status(result.status).json(result)
  }catch{return res.status(403).end()}
  finally{await channel?.close()}
}
