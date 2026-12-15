import {requestBudget} from './delivery-budget.mjs'
import {today} from './workflow.mjs'
import {reserve,finish,reasons} from './delivery.mjs'
import {append,journal} from './attempt-journal.mjs'

const hold={status:409}
const pending=reason=>reason==='confirmed'?{status:202,reason:'pending'}:hold
function matches(job,{version,run,description,descriptionKind}){
  const fields=['company','title','reqId','url','resume','coverLetter','answers']
  const same=(a,b,keys)=>a&&b&&keys.every(k=>(a[k]??"")===(b[k]??""))
  return job?.status==='Approved'&&!job.submittedAt&&!job.appliedOn&&
    job.description===description&&job.descriptionKind===descriptionKind&&
    same(job,version,fields)&&same(job.versions?.at(-1),version,[...fields,'number','approvedAt','approvedBy','submittedAt'])&&
    same(job.dispatch,run,['id','state','url','version','at','email','by','screenDigest','formDigest','answerCount'])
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
      if(await store.write(fresh.revision,data))return success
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
      if(await store.write(fresh.revision,{...fresh.data,jobs:fresh.data.jobs.map(j=>j===job?next:j)}))return result
    }catch{}
  }
  return hold
}

export async function reconcile(store,input,actor,now=Date.now()){
  const row=await store.read()
  const job=row?.data.jobs.find(j=>j.id===input.id)
  if(!job?.dispatch?.id||input.runId!==job.dispatch.id)return hold
  const start=await store.log.start(input.runId)
  if(!start||start.payload.id!==job.id)return hold
  const event=await store.log.head(start.payload.run.url)
  if(event?.run_id!==input.runId)return hold
  const snapshot=start.payload
  if(event.kind==='result'&&event.payload.outcome.reason!=='uncertain')return project(store,snapshot,event)
  if(input.intent!=='resolve-attempt'||event.kind==='decision'&&event.payload.decision!=='unresolved'){
    if(event.kind==='decision')return projectDecision(store,snapshot,event)
    return event.kind==='result'?project(store,snapshot,event):hold
  }
  const {decision,appliedOn}=input
  if(!actor||row.revision!==input.revision||input.version!==snapshot.run.version||
    !matches({...job,dispatch:snapshot.run},snapshot)||now-Date.parse(snapshot.run.at)<120000||
    !['received','undelivered','unresolved'].includes(decision))return hold
  if(decision==='received'&&(!/^\d{4}-\d{2}-\d{2}$/.test(appliedOn)||!Number.isFinite(Date.parse(appliedOn))||
    new Date(appliedOn).toISOString().slice(0,10)!==appliedOn||appliedOn<today(new Date(snapshot.run.at))||appliedOn>today(new Date(now))))return hold
  const saved=await append(store.log,event,snapshot.run,'decision',{decision,actor,at:new Date(now).toISOString(),
    version:input.version,...(decision==='received'?{appliedOn}:{})})
  return projectDecision(store,snapshot,saved)
}

export async function deliver(store,input,actor,send,budget=requestBudget()){
  if(!budget.canSend())return hold
  const row=await store.read()
  if(!row||!Number.isInteger(input.revision)||row.revision!==input.revision)return hold
  let reserved
  try{reserved=reserve(row.data,input,actor)}catch(e){return {status:422,error:e.message}}
  const {run,target,docs}=reserved
  const before=reserved.data.jobs.find(j=>j.id===input.id)
  const snapshot={id:input.id,run,version:before.versions.at(-1),description:before.description,
    descriptionKind:before.descriptionKind,reviewedAnswers:target.screen?.answers,
    contact:{first:docs.first,last:docs.last,email:docs.email,phone:docs.phone}}
  const previous=await store.log.head(run.url)
  // A decision for one destination cannot authorize a different one.
  const priorRun=row.data.jobs.find(j=>j.id===input.id)?.dispatch
  if(priorRun?.state==='undelivered'&&priorRun.url!==run.url)return hold
  const retry=previous?.kind==='decision'&&previous.payload.decision==='undelivered'
  if(retry){
    if(input.retryRunId!==previous.run_id||input.decisionId!==previous.event_id||
      before.versions.at(-1).number!==input.version||priorRun?.state!=='undelivered'||priorRun.id!==previous.run_id||priorRun.decisionId!==previous.event_id)return hold
    snapshot.retryOf=previous.run_id
    snapshot.decisionId=previous.event_id
  }else if(input.retryRunId||previous&&(previous.kind!=='result'||['confirmed','uncertain'].includes(previous.payload.outcome.reason)))return hold
  if(!budget.canSend()||!await store.write(row.revision,reserved.data))return hold
  const start=await append(store.log,previous,run,'start',snapshot)
  const guard=async()=>{
    if(!budget.canSend())throw Error('Request deadline reached')
    const current=await store.read()
    const job=current?.data.jobs.find(j=>j.id===input.id)
    if(!matches(job,snapshot)||(await store.log.head(run.url))?.event_id!==start.event_id||
       !budget.canSend())throw Error('Application changed')
  }
  guard.budget=budget
  let outcome
  try{outcome=budget.canSend()?await send({target,docs},guard):{reason:'unavailable'}}
  catch{outcome={reason:'uncertain'}}
  const reason=Object.hasOwn(reasons,outcome?.reason)&&outcome.reason!=='running'?outcome.reason:'uncertain'
  const pairs=items=>Array.isArray(items)?items.map(({question,answer})=>({question,answer})):undefined
  const result={reason,letter:!!outcome?.letter,responses:pairs(outcome?.responses),contact:pairs(outcome?.contact)}
  const event=await append(store.log,start,run,'result',{at:new Date().toISOString(),outcome:result})
  return project(store,snapshot,event)
}
export function workspaceStore(base,key,auth,request=fetch,secret=null,budget=requestBudget()){
  const headers={apikey:key,Authorization:auth}
  async function call(path,options={}){
    const res=await request(base+path,{...options,headers:{...headers,...options.headers},
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(budget.timeout(8000))})
    if(!res.ok)throw Error('Workspace access failed')
    return res.json()
  }
  return {
    log:journal(base,secret,request,()=>budget.timeout(4000)),
    async account(){
      const user=await call('/auth/v1/user')
      if(!user.id||!user.email)throw Error('Sign in again.')
      return user.email
    },
    async read(){return (await call('/rest/v1/pipeline?id=eq.1&select=revision,data'))[0]},
    async write(rev,data){
      const rows=await call('/rest/v1/pipeline?id=eq.1&revision=eq.'+rev+'&select=revision',{
        method:'PATCH',headers:{'Content-Type':'application/json',Prefer:'return=representation'},
        body:JSON.stringify({data,revision:rev+1})
      })
      return rows[0]?.revision===rev+1
    }
  }
}
