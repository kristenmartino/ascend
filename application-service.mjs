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

export async function reconcile(store,input){
  const row=await store.read()
  const job=row?.data.jobs.find(j=>j.id===input.id)
  if(!job?.dispatch?.id||input.runId!==job.dispatch.id)return hold
  const start=await store.log.start(input.runId)
  if(!start||start.payload.id!==job.id)return hold
  const event=await store.log.head(start.payload.run.url)
  if(event?.run_id!==input.runId||event.kind!=='result')return hold
  return project(store,start.payload,event)
}

export async function deliver(store,input,actor,send){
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
  if(previous&&(previous.kind!=='result'||['confirmed','uncertain'].includes(previous.payload.outcome.reason)))return hold
  if(!await store.write(row.revision,reserved.data))return hold
  const start=await append(store.log,previous,run,'start',snapshot)
  const guard=async()=>{
    const current=await store.read()
    const job=current?.data.jobs.find(j=>j.id===input.id)
    if(!matches(job,snapshot)||(await store.log.head(run.url))?.event_id!==start.event_id||
       Date.now()-Date.parse(run.at)>70000)throw Error('Application changed')
  }
  let outcome
  try{outcome=await send({target,docs},guard)}
  catch{outcome={reason:'uncertain'}}
  const reason=Object.hasOwn(reasons,outcome?.reason)&&outcome.reason!=='running'?outcome.reason:'uncertain'
  const pairs=items=>Array.isArray(items)?items.map(({question,answer})=>({question,answer})):undefined
  const result={reason,letter:!!outcome?.letter,responses:pairs(outcome?.responses),contact:pairs(outcome?.contact)}
  const event=await append(store.log,start,run,'result',{at:new Date().toISOString(),outcome:result})
  return project(store,snapshot,event)
}
export function workspaceStore(base,key,auth,request=fetch,secret=null){
  const headers={apikey:key,Authorization:auth}
  async function call(path,options={}){
    const res=await request(base+path,{...options,headers:{...headers,...options.headers},
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)})
    if(!res.ok)throw Error('Workspace access failed')
    return res.json()
  }
  return {
    log:journal(base,secret,request),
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
