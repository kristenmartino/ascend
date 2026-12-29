import {afterEight} from './release-window.mjs'
import {boundaryReview,reviewedPacket} from './boundary-review.mjs'
import {isDeepStrictEqual} from 'node:util'
import {bindHistory,requireClear,readHistory,keys} from './history-check.mjs'
import {submissionHold,workspacePaused,pauseMessage} from './submission-pause.mjs'
import {withinBrowserBudget,requestBudget} from './delivery-budget.mjs'
import {today} from './workflow.mjs'
import {currentProof,accepts} from './screening.mjs'
import {sponsorshipConflict} from './us-work.mjs'
import {destination,singleApproval,reserve,finish,reasons} from './delivery.mjs'
import {menuLayout} from './greenhouse-menus.mjs'
import {packetView,authorizeOnce,checkAgain} from './rechecked.mjs'
import {requirePriorChecks} from './draft-review.mjs'
import {requiresApplicant} from './helper-access.mjs'
import {append,journal} from './attempt-journal.mjs'

const hold={status:409}
const pending=reason=>reason==='confirmed'?{status:202,reason:'pending'}:hold
function matches(job,{version,run,description,descriptionKind}){
  const fields=['company','title','reqId','url','resume','coverLetter','answers']
  const same=(a,b,keys)=>a&&b&&keys.every(k=>(a[k]??"")===(b[k]??""))
  return job?.status==='Approved'&&!job.submittedAt&&!job.appliedOn&&
    isDeepStrictEqual(job.versions?.at(-1),version)&&job.description===description&&job.descriptionKind===descriptionKind&&
    same(job,version,fields)&&same(job.versions?.at(-1),version,[...fields,'number','approvedAt','approvedBy','submittedAt'])&&
    same(job.dispatch,run,['id','state','url','version','at','email','by','initiatedBy','screenDigest','formDigest','answerCount'])
}

// Only a durable event drives projection. Every retry reads the latest workspace.
async function project(store,snapshot,event){
  const {run,id}=snapshot
  const {outcome,at}=event.payload
  const success={status:200,reason:outcome.reason}
  for(let n=0;n<3;n++){
    try{
      const fresh=await store.read()
      const job=fresh?.data.jobs.find(j=>j.id===id)
      if(job?.dispatch?.id===run.id&&job.dispatch.finishedAt===at&&job.dispatch.reason===outcome.reason)return success
      if(!matches(job,snapshot))return pending(outcome.reason)
      const data=finish(fresh.data,run,outcome,at)
      if(await store.write(fresh.revision,data,event.event_id))return success
    }catch{}
  }
  return pending(outcome.reason)
}

// Manual evidence stays distinct from a browser-verified receipt.
async function projectDecision(store,snapshot,event){
  const {run,id}=snapshot
  const {decision,actor,at,appliedOn}=event.payload
  const result={status:200,reason:decision}
  for(let n=0;n<3;n++){
    try{
      const fresh=await store.read()
      const job=fresh.data.jobs.find(j=>j.id===id)
      if(job?.dispatch?.decisionId===event.event_id)return result
      if(job?.dispatch?.id!==run.id||!matches({...job,dispatch:run},snapshot))return hold
      const received=decision==='received'
      const state=received?'recorded':decision==='undelivered'?'undelivered':'uncertain'
      const dispatch={...job.dispatch,state,reason:decision,decisionId:event.event_id,decidedBy:actor,decidedAt:at}
      let next={...job,dispatch,updatedBy:actor,updatedAt:at}
      if(received){
        const record={appliedOn,submittedBy:run.by,submittedAt:at}
        next={...next,...record,status:'Applied',versions:[...job.versions.slice(0,-1),
          {...job.versions.at(-1),...record,dispatch}]}
      }
      if(await store.write(fresh.revision,{...fresh.data,jobs:fresh.data.jobs.map(j=>j===job?next:j)},event.event_id))return result
    }catch{}
  }
  return hold
}

export async function reconcile(store,input,actor,now=Date.now()){
  if(store.held)return {status:423,error:pauseMessage}
  const sync=input?.intent==='sync-receipt'
  const resolve=input?.intent==='resolve-attempt'
  const fields=['intent','id','runId']
  if(resolve){
    fields.push('version','revision','decision')
    if(input.decision!=='unresolved')fields.push('evidence')
    if(input.decision==='received')fields.push('appliedOn')
  }
  if(!(sync||resolve)||!exact(input,fields)||!actor||typeof input.id!=='string'||!input.id||
     typeof input.runId!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(input.runId))return {status:400}
  if(await store.account()!==actor)return {status:403}
  const row=await store.read()
  // Decisions require the recovery role and a literal true workspace pause.
  // The same revision is locked by decide_delivery. A newer pause state cannot
  // authorize an append using this revision. project_delivery also checks it.
  const recovery=store.log.recovery()
  if(resolve&&!recovery)return {status:403}
  if(recovery&&row?.data?.automatedSubmissionsPaused!==true)return {status:423,error:pauseMessage}
  const job=row?.data.jobs.find(j=>j.id===input.id)
  if(!job?.dispatch?.id||input.runId!==job.dispatch.id)return hold
  const start=await store.log.start(input.runId)
  if(start?.kind!=='start'||start.run_id!==input.runId||start.payload.run.by!==actor||start.payload.id!==job.id||start.payload.run.id!==input.runId||start.payload.run.url!==job.dispatch.url)return hold
  const event=await store.log.head(start.payload.run.url)
  if(event?.run_id!==input.runId||event.destination!==start.destination)return hold
  const snapshot=start.payload
  if(input.intent==='resolve-attempt'&&input.decision!=='unresolved'&&
    (event.kind==='start'||event.kind==='result'&&event.payload.outcome?.reason==='uncertain'||event.kind==='decision'&&event.payload.decision==='unresolved')&&
    !['portal','employer'].includes(input.evidence))return hold
  if(event.kind==='result'&&event.payload.outcome.reason!=='uncertain')return project(store,snapshot,event)
  if(!resolve||event.kind==='decision'&&(event.payload.decision!=='unresolved'||input.decision==='unresolved')){
    if(event.kind==='decision')return projectDecision(store,snapshot,event)
    return event.kind==='result'?project(store,snapshot,event):hold
  }
  const {decision,appliedOn}=input
  if(!['running','uncertain'].includes(job.dispatch.state)||row.revision!==input.revision||input.version!==snapshot.run.version||
    !matches({...job,dispatch:snapshot.run},snapshot)||now-Date.parse(snapshot.run.at)<120000||
    !['received','undelivered','unresolved'].includes(decision))return hold
  if(decision==='received'&&(!/^\d{4}-\d{2}-\d{2}$/.test(appliedOn)||!Number.isFinite(Date.parse(appliedOn))||
    new Date(appliedOn).toISOString().slice(0,10)!==appliedOn||appliedOn<today(new Date(snapshot.run.at))||appliedOn>today(new Date(now))))return hold
  const saved=await append(store.log,event,snapshot.run,'decision',{decision,actor,evidence:decision==='unresolved'?undefined:input.evidence,at:new Date(now).toISOString(),
    version:input.version,...(decision==='received'?{appliedOn}:{})},row.revision)
  if(!saved)return hold
  return projectDecision(store,snapshot,saved)
}

const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===keys.length&&keys.every(key=>Object.hasOwn(obj,key))

// Only this entry point can obtain a history pin and consume a dispatch.
// Neither a reviewed digest nor a client-supplied identity grants permission.
export async function deliverSingle(store,input,actor,send,budget,owner,inspect){
  if(store.held)return {status:423,error:pauseMessage}
  if(!actor||!owner||!store.candidate(owner)||await store.account()!==actor)return {status:403}
  if(!exact(input,['intent','approval','scope','id','version','revision','destination','email','screen','reviewDigest'])||
     input.intent!=='apply-now'||input.approval!=='approve-and-apply'||!['single','rechecked'].includes(input.scope)||
     typeof input.id!=='string'||!input.id||!Number.isSafeInteger(input.revision)||input.revision<0||
     !exact(input.screen,['at','digest','answers','letter'])||!currentProof(input.screen)||
     typeof input.screen.letter!=='boolean'||!Number.isSafeInteger(input.screen.at)||
     typeof input.reviewDigest!=='string'||!/^[a-f0-9]{64}$/.test(input.reviewDigest))return {status:400}
  return attempt(store,structuredClone(input),actor,send,budget,owner,inspect)
}

// Retain the in-memory simulation used by older review tests. It cannot
// operate on an authenticated workspace or a protected submission.
export async function deliver(store,input,actor,send){
  if(store.log||store.account||input?.scope!==undefined||input?.reviewDigest!==undefined)return hold
  const row=await store.read()
  if(!row||!Number.isInteger(input.revision)||row.revision!==input.revision)return {status:409}
  if(workspacePaused(row.data))return {status:423,error:pauseMessage}
  let reserved
  try{reserved=reserve(row.data,input,actor)}catch(e){return {status:422,error:e.message}}
  if(!await store.write(row.revision,reserved.data))return {status:409}
  const {run}=reserved
  const before=reserved.data.jobs.find(j=>j.id===input.id)
  const fields=['company','title','reqId','url','resume','coverLetter','answers']
  const same=(left,right,keys)=>!!left&&!!right&&keys.every(k=>left[k]===right[k])
  const unchanged=job=>job?.status==='Approved'&&
    same(job,before,[...fields,'description','descriptionKind','appliedOn','submittedAt'])&&
    same(job.versions?.at(-1),before.versions.at(-1),[...fields,'number','approvedAt','approvedBy','submittedAt'])&&
    same(job.dispatch,run,['id','state','url','version','at','email','by'])
  let stoppedBeforeSubmit=false
  const guard=async()=>{
    const current=await store.read()
    const job=current?.data.jobs.find(j=>j.id===input.id)
    if(current?.data&&workspacePaused(current.data)){
      stoppedBeforeSubmit=true
      throw Error(pauseMessage)
    }
    if(!unchanged(job)||Date.now()-Date.parse(run.at)>70000)throw Error('Application changed')
  }
  let outcome
  try{outcome=await send({target:reserved.target,docs:reserved.docs},guard)}
  catch{outcome={reason:'uncertain'}}
  // The guard runs before the click. Never discard a confirmed outcome
  // just because someone paused while the receipt was in flight.
  if(stoppedBeforeSubmit&&outcome.reason!=='confirmed')outcome={reason:'paused'}
  for(let attempt=0;attempt<3;attempt++){
    const fresh=await store.read()
    if(!unchanged(fresh?.data.jobs.find(j=>j.id===input.id)))return {status:409}
    const data=finish(fresh.data,run,outcome)
    if(await store.write(fresh.revision,data)){
      if(outcome.reason==='paused')return {status:423,error:pauseMessage}
      return {status:200,reason:outcome.reason}
    }
  }
  return {status:409}
}
async function inspectReview(job,input,inspect,send,actor,shared){
  const target=destination(job)
  const {company,title,reqId}=job
  const report=await inspect(target,{company,title,reqId,hasLetter:!!job.coverLetter})
  if(report?.verificationRequired||report?.reason==='verification')return {error:reasons.verification,verificationRequired:true}
  const proof=input.screen
  if(report?.screen!==true||report.liveTitle||report.reviewOnly||report.preview||
    !Number.isSafeInteger(report.at)||!currentProof({...proof,at:report.at})||report.reason||report.blocked||report.digest!==proof.digest||
    report.letter!==proof.letter||!Array.isArray(report.questions)||
    report.questions.length!==proof.answers.length||!currentProof(proof))return {error:reasons.changed}
  if(shared&&report.questions.some(requiresApplicant))return {error:reasons.verification}
  if(!report.questions.every((q,i)=>typeof q?.label==='string'&&q.label.trim()&&accepts(q,proof.answers[i]))||
    sponsorshipConflict(report.questions,proof.answers,job))return {error:reasons.questions}
  // Only the fresh server inspection and sender can opt into this exact
  // layout. Never infer capability from answers, client state or menu labels.
  const twoStep=report.twoStepReady===true&&report.menusCheckedOffline===true&&
    send.verifiesGreenhouseTwoStep===true&&menuLayout(target,report)
  if((report.literalMultipart===false||report.twoStepReady===true)&&!twoStep)return {error:reasons.unverified}
  // Delegated approvals are independently witnessed against the saved packet.
  const approver=shared?.approver??actor
  if(twoStep&&proof.letter&&(send.verifiesGreenhousePair!==true||report.twoFilesReady!==true||
    job.versions.at(-1).approvedBy!==approver||proof.answers[0]!=='United States +1'))return {error:reasons.unverified}
  if(twoStep&&!proof.letter&&(job.versions.at(-1).approvedBy!==approver||
    !isDeepStrictEqual(report.questions.map(q=>q.kind),['dial','city','textarea','textarea','text','combo'])||
    proof.answers[0]!=='United States +1'||!['Yes','No'].includes(proof.answers[5])))return {error:reasons.changed}
  const names=new Set(['first_name','last_name','email','phone','resume','cover_letter'])
  for(const q of report.questions){
    if(typeof q.key!=='string'||!q.key.trim()||names.has(q.key))return {error:reasons.changed}
    names.add(q.key)
    if(!q.choices?.length&&['text','textarea','number','tel','email','url'].includes(q.kind))continue
    if(target.provider!=='greenhouse'||(!twoStep&&(send.verifiesLiteralMultipart!==true||
       report.literalMultipart!==true))||!(twoStep&&proof.letter&&q.kind==='range')&&!['dial','city','combo','radio','select-one'].includes(q.kind)||
       !Array.isArray(q.choices)||q.kind!=='city'&&!q.choices.length||
       new Set(q.choices).size!==q.choices.length)return {error:reasons.unsupported}
  }
  return {twoStep,labels:report.questions.map(q=>q.label)}
}

export function validReceipt(outcome,snapshot,labels){
  const {reviewedAnswers,contact,letter,run}=snapshot
  const {responses}=outcome
  if(outcome.letter!==letter||!Array.isArray(responses)||responses.length!==reviewedAnswers.length||
    !responses.every((p,i)=>typeof p?.question==='string'&&p.question.trim()&&p.question===labels[i]&&p.answer===reviewedAnswers[i])||
    !Array.isArray(outcome.contact))return false
  const names=run.url.endsWith('/apply')?{'Full name':contact.first+' '+contact.last}:
    {'First name':contact.first,'Last name':contact.last}
  const expected={...names,Email:contact.email}
  if(outcome.contact.some(p=>p?.question==='Phone'))expected.Phone=contact.phone
  const seen=new Set()
  for(const p of outcome.contact){
    if(!Object.hasOwn(expected,p?.question)||seen.has(p.question)||typeof p.answer!=='string')return false
    if(p.question==='Phone'&&!/^[+()0-9 .-]+$/.test(p.answer))return false
    const value=p.question==='Phone'?p.answer.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,''):p.answer
    if(value!==expected[p.question])return false
    seen.add(p.question)
  }
  return seen.size===Object.keys(expected).length
}

async function attempt(store,input,actor,send,budget,owner,inspect){
  if(!budget.canSend())return hold
  const row=await store.read()
  if(!row||!Number.isInteger(input.revision)||row.revision!==input.revision)return hold
  if(workspacePaused(row.data))return {status:423,error:pauseMessage}
  const original=row.data.jobs.find(j=>j.id===input.id)
  if(!original||row.data.jobs.filter(j=>j.id===input.id).length!==1)return hold
  if(original.externalSubmission||original.versions?.some(v=>v.contact||v.responses)||
    original.postingInfo?.validThrough&&!(Date.parse(original.postingInfo.validThrough)>Date.now()))return hold
  const once=input.scope==='rechecked'
  const previous=store.boundaryRun
  const currentReview=!!previous&&afterEight(input.revision)
  const supervised=currentReview||!!previous&&input.revision===73
  const reconciled=supervised||!!previous&&input.revision===70
  const verified=reconciled||!!previous&&input.revision===68
  if(previous&&(!store.beforeApplication||input.scope!=='single'||(!verified&&input.revision!==66)||
    original.attemptIds?.length!==(currentReview?8:supervised?4:reconciled?3:verified?2:1)||
    !boundaryReview(original,actor,input.revision)||original.dispatch.id!==previous||store.shared))return hold
  const {shared}=store
  if(shared&&(once||actor!==shared.initiator||!shared.accepts(original)))return hold
  try{
    if(previous){
      const items=await store.history()
      bindHistory(row.data,{owner,session:'before',revision:row.revision,items,complete:true,current:()=>store.candidate(owner)})
    }
    const approval=once?await authorizeOnce(original,actor,input):await singleApproval(previous?reviewedPacket(row.data,original,actor,input.revision).packet:original,input)
    if(approval.reviewDigest!==input.reviewDigest)return hold
    if(once&&!await store.log.eligible(original.dispatch.id))return hold
  }catch{return hold}
  const deferred=store.deferred===true
  if(reconciled&&!deferred)return hold
  if(deferred&&(!verified||once||shared||!store.beforeApplication))return hold
  const pin=deferred?'before-upload':await store.log.pin()
  if(!pin||typeof pin!=='string')return hold
  // Bind an independent authenticated history read to each pipeline snapshot.
  // The DB validates the pin against history changes in both locking RPCs.
  async function check(current,job,runId,history){
    try{
      const items=history??await store.history()
      bindHistory(current.data,{owner,session:pin,revision:current.revision,items,
        complete:true,current:()=>store.candidate(owner)&&budget.canSend()})
      if(previous){
        if(!runId)reviewedPacket(current.data,job,actor,input.revision)
        else{
          if(job.dispatch?.id!==runId||job.dispatch.state!=='running'||job.dispatch.url!==input.destination||
            !isDeepStrictEqual(job.attemptIds,[...original.attemptIds,runId])||!isDeepStrictEqual(job.versions,original.versions))return false
          requirePriorChecks(current.data,job,actor,input.version)
        }
      }else if(!once)requireClear(current.data,job,{destination:input.destination,runId})
      else if(!runId)checkAgain(current.data,job,actor,input.version)
      else{
        if(job.dispatch?.id!==runId||job.dispatch.state!=='running'||job.dispatch.url!==input.destination||
          !isDeepStrictEqual(job.attemptIds,[runId])||!isDeepStrictEqual(job.versions[0],{...original.versions[0],dispatch:original.dispatch})||
          !isDeepStrictEqual(job.versions.slice(1),original.versions.slice(1))||!await store.log.eligible(runId))return false
        requirePriorChecks(current.data,job,actor,input.version)
      }
      return true
    }catch{return false}
  }
  if(!await check(row,original))return hold
  let reserved
  try{
    const data=previous?reviewedPacket(row.data,original,actor,input.revision).view:once?{...row.data,jobs:row.data.jobs.map(j=>j===original?packetView(j,actor):j)}:row.data
    reserved=reserve(data,input,shared?.applicant??actor)
    if(shared)reserved.run.initiatedBy=actor
    if(previous)reserved.data.jobs.find(j=>j.id===original.id).attemptIds.unshift(...original.attemptIds)
    if(once){
      const job=reserved.data.jobs.find(j=>j.id===original.id)
      job.versions=[{...job.versions[0],dispatch:original.dispatch},...job.versions.slice(1)]
    }
  }catch{return {status:422,error:reasons.preflight}}
  const {run,target,docs}=reserved
  const before=reserved.data.jobs.find(j=>j.id===input.id)
  const snapshot={id:input.id,run,identity:keys(before),version:before.versions.at(-1),description:before.description,
    descriptionKind:before.descriptionKind,reviewedAnswers:target.screen?.answers,
    reviewDigest:input.reviewDigest,letter:input.screen.letter,screenAt:input.screen.at,
    contact:{first:docs.first,last:docs.last,email:docs.email,phone:docs.phone}}
  if(input.retryRunId||input.decisionId||!budget.canSend())return hold
  const head=await store.log.head(run.url)
  if(previous){
    if(head?.kind!=='result'||head.seq!==(currentReview?22:supervised?10:reconciled?7:verified?5:2)||head.run_id!==previous||
      head.payload?.outcome?.reason!==(verified&&!reconciled?'unverified':'uncertain')||head.payload.at!==original.dispatch.finishedAt||
      (reconciled?!Number.isSafeInteger(head.payload.dispatchMs):verified&&head.payload.dispatchMs!=null))return hold
    snapshot.retryOf=previous
    if(verified)snapshot.previousResult=head.event_id
    if(!verified||reconciled)snapshot.decisionId=crypto.randomUUID()
  }else if((!once&&original.dispatch)||original.attemptIds?.length||head)return hold
  const preclaim={status:422,preclaim:true,error:'Stopped before upload. Check permission again.'}
  let labels,twoStep
  {
    const review=await withinBrowserBudget(budget,42000,()=>inspectReview(original,input,inspect,send,actor,shared),{error:reasons.preflight})
    if(review.verificationRequired&&deferred)return {...preclaim,verificationRequired:true,error:review.error}
    if(review.error)return deferred?{...preclaim,error:review.error}:{status:422,error:review.error}
    labels=review.labels
    twoStep=review.twoStep
    if(store.beforeApplication&&(!twoStep||input.screen.letter||once||shared))return hold
    if(!budget.canSend())return hold
  }
  const entry={destination:run.url,seq:currentReview?24:supervised?12:reconciled?9:verified?6:previous?4:1,event_id:crypto.randomUUID(),run_id:run.id,kind:'start',payload:snapshot}
  let start=deferred?null:await store.reserveStart(row.revision,reserved.data,entry,pin,once)
    .catch(()=>{throw Error('Receipt storage unavailable')})
  if(!deferred&&(!start||start.run_id!==run.id||start.kind!=='start'||start.event_id!==entry.event_id||start.seq!==entry.seq))return hold
  let active=true,stopped=false,blocked=false,requested=false,authorized=false
  const recheck=async()=>{
    if(!active||!budget.canSend()||blocked||stopped||store.held)throw Error('Delivery held')
    const current=await store.read()
    const job=current?.data.jobs.find(j=>j.id===input.id)
    if(workspacePaused(current?.data)){stopped=true;throw Error(pauseMessage)}
    if(!matches(job,snapshot)||JSON.stringify(keys(job))!==JSON.stringify(snapshot.identity)||
       (current.revision!==row.revision+1||!currentProof(input.screen)||
        original.country!==job.country||original.location!==job.location||
        job.postingInfo?.validThrough!==original.postingInfo?.validThrough||
        job.postingInfo?.validThrough&&!(Date.parse(job.postingInfo.validThrough)>Date.now()))||
       (await store.log.head(run.url))?.event_id!==start.event_id||!await check(current,job,run.id)||
       !budget.canSend()){blocked=true;throw Error('Application changed')}
  }
  const preparing=()=>active&&!blocked&&!requested&&!stopped&&!store.held&&budget.canSend()&&
    currentProof(input.screen)&&store.candidate(owner)
  const guard=async()=>{
    if(requested)throw Error('Delivery held')
    if(deferred){
      if(!preparing())throw Error('Preparation stopped')
      return
    }
    await recheck()
  }
  // Even a driver that missed the final check cannot open the POST gate.
  let checking=false,applicationReady=false
  const current=()=>active&&authorized&&!blocked&&!stopped&&!store.held&&budget.canSend()&&
    currentProof(input.screen)&&store.candidate(owner)&&store.log.canPost()===true
  guard.budget={...budget,canSend:()=>current()&&!checking}
  if(deferred){
    guard.preparing=preparing
    const refresh=async (live,mark=()=>{})=>{
      mark('account')
      if(!preparing()||!live()||await store.account()!==actor)throw Error('Held')
      // These reads are independent after authentication. Never reuse a
      // previous batch. The transaction still locks the revision and epoch.
      if(!preparing()||!live())throw Error('Held')
      mark('refresh')
      const [fresh,latest,history]=await Promise.all([
        store.read(),store.log.head(run.url),store.history()
      ])
      mark('workspace')
      const job=fresh?.data.jobs.find(j=>j.id===input.id)
      if(fresh?.revision!==row.revision||!isDeepStrictEqual(original,job)||workspacePaused(fresh.data)||
        job.postingInfo?.validThrough&&!(Date.parse(job.postingInfo.validThrough)>Date.now()))throw Error('Held')
      mark('history')
      if(latest?.event_id!==head.event_id||!history||!await check(fresh,job,undefined,history))throw Error('Held')
      mark('liveness')
      if(!preparing()||!live())throw Error('Held')
    }
    // Recheck before entering the first value or making a city lookup.
    // This does not consume a grant. Keep the independent upload check.
    let began=false
    guard.beforeFill=async()=>{
      if(began){blocked=true;throw Error('Held')}
      began=true
      await refresh(preparing)
      return true
    }
    guard.beforeUpload=async(live,refreshViewer,mark=()=>{})=>{
      await refresh(live,mark)
      // Keep the same viewer alive through reservation. The worker rechecks
      // the original form locally before attachment and at file transfer.
      if(!preparing()||!live()||await refreshViewer()!==true)throw Error('Viewer closed')
      mark('packet')
      start=await store.log.startUpload(owner,row.revision,reserved.data,entry,()=>{
        // No await between this final lifetime check and beginning the RPC.
        mark('liveness')
        if(!preparing()||!live())return false
        requested=true
        mark('transaction')
        return true
      },mark)
      mark('committed')
      authorized=true
      if(!current()||!live())throw Error('Held')
      return true
    }
  }
  guard.final=async()=>{
    if(deferred)throw Error('Use the verified upload boundary')
    await guard()
    if(await store.account()!==actor||!store.candidate(owner)||!budget.canSend()||
       !active||requested||!currentProof(input.screen))throw Error('Delivery held')
    requested=true
    if(await store.log.dispatch(start)!==true||!active||!budget.canSend()||!currentProof(input.screen))
      throw Error('Delivery held')
    authorized=true
  }
  // Upload and application share one irreversible dispatch. Re-read the
  // original reservation, actor, history and workspace after upload. A lost
  // check consumes this gate and leaves the attempt uncertain, never retried.
  const pair=twoStep&&input.screen.letter
  let letterReady=false
  async function advance(letter){
    if(checking||applicationReady||!current()||letter!==!!(pair&&!letterReady)){
      blocked=true
      throw Error('Delivery held')
    }
    checking=true
    const originalStart=await store.log.start(run.id)
    if(!isDeepStrictEqual(originalStart,start)||await store.account()!==actor)throw Error('Delivery held')
    await recheck()
    if(store.beforeApplication)await store.beforeApplication()
    if(!current())throw Error('Delivery held')
    if(letter)letterReady=true
    else applicationReady=true
    checking=false
  }
  if(pair)guard.beforeLetter=()=>advance(true)
  if(twoStep)guard.beforeApplication=()=>advance(false)
  let outcome
  try{
    // Refuse even browser preparation if a prior attempt appeared after reservation.
    await guard()
    const execute=()=>send(structuredClone(twoStep?{target,docs,twoStep:true}:{target,docs}),guard)
    outcome=!budget.canSend()?{reason:'unavailable'}:
      await withinBrowserBudget(budget,24500,execute,{reason:'uncertain'})
  }catch{outcome={reason:'uncertain'}}
  finally{active=false}
  // A late browser callback now fails preparing(). Once an RPC might have
  // committed, never offer a second send on the strength of this response.
  if(deferred&&!start)return requested?hold:outcome?.reason==='verification'
    ?{...preclaim,verificationRequired:true,error:reasons.verification}:preclaim
  {
    if(outcome?.reason==='confirmed'){
      if(!authorized||!validReceipt(outcome,snapshot,labels)||
        pair&&(!letterReady||outcome.bothFilesVerified!==true)||
        twoStep&&(!applicationReady||blocked||outcome.receiptVerified!==true||outcome.contact.length!==4))outcome={reason:'uncertain'}
    }else if(requested)outcome={reason:'uncertain'}
    else if(stopped||blocked)outcome={reason:stopped?'paused':'preflight'}
    else{
      const allowed=['uncertain','paused','preflight','unavailable','changed','questions','verification',
        'letter','prior','closed','consent','login','unsupported','unverified']
      outcome={reason:allowed.includes(outcome?.reason)?outcome.reason:'uncertain'}
    }
  }
  const reason=Object.hasOwn(reasons,outcome?.reason)&&!['running','received','unresolved','undelivered'].includes(outcome.reason)?outcome.reason:'uncertain'
  const pairs=items=>Array.isArray(items)?items.map(({question,answer})=>({question,answer})):undefined
  const result={reason,letter:!!outcome?.letter,responses:pairs(outcome?.responses),contact:pairs(outcome?.contact)}
  // Only a fresh, authorized outcome is stamped here. Readbacks preserve the
  // original immutable event, including its clock evidence, across all retries.
  const stamp=authorized&&store.log.resultTime?store.log.resultTime(start):{at:new Date().toISOString()}
  const event=await append(store.log,start,run,'result',{...stamp,outcome:result})
  const saved=await project(store,snapshot,event)
  return reason==='paused'?{status:423,error:pauseMessage}:saved
}
export function workspaceStore(base,key,auth,request=fetch,secret=null,budget=requestBudget()){
  let owner
  const headers={apikey:key,Authorization:auth}
  async function call(path,options={}){
    const res=await request(base+path,{...options,headers:{...headers,...options.headers},
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(budget.timeout(8000))})
    if(!res.ok)throw Error('Workspace access failed')
    return res.json()
  }
  async function requireMember(id){
    const members=await call('/rest/v1/members?select=id&id=eq.'+encodeURIComponent(id))
    if(members.length!==1||members[0].id!==id)throw Error('Sign in again.')
  }
  const log=journal(base,key,secret,request,()=>budget.timeout(4000),()=>owner)
  return {
    log,held:submissionHold,
    async reserveStart(revision,data,event,pin,once=false){
      if(submissionHold||workspacePaused(data))return null
      if(!owner||typeof pin!=='string'||!pin)throw Error('Receipt storage unavailable')
      return log.reserve(owner,revision,data,event,pin,once)
    },
    async history(){
      const items=await readHistory(base,key,auth,owner,request,()=>budget.timeout(8000))
      // Revoked membership and a legitimately empty archive can both return 0 rows.
      if(!items.length)await requireMember(owner)
      return items
    },
    async account(){
      const user=await call('/auth/v1/user')
      if(!user.id||!user.email||owner&&user.id!==owner)throw Error('Sign in again.')
      await requireMember(user.id)
      owner=user.id
      return user.email
    },
    owner:()=>owner,
    candidate:id=>!!id&&owner===id,
    async read(){return (await call('/rest/v1/pipeline?id=eq.1&select=revision,data'))[0]},
    write:(rev,data,evidence)=>log.project(owner,rev,data,evidence)
  }
}
