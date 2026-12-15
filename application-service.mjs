import {workspacePaused,pauseMessage} from './submission-pause.mjs'
import {reserve,finish} from './delivery.mjs'

// Compare-and-swap before opening the employer page. Only reconciliation of
// the result may retry. Never rerun an external action on a revision conflict.
export async function deliver(store,input,actor,send){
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
export function workspaceStore(base,key,auth,request=fetch){
  const headers={apikey:key,Authorization:auth}
  async function call(path,options={}){
    const res=await request(base+path,{...options,headers:{...headers,...options.headers},
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)})
    if(!res.ok)throw Error('Workspace access failed')
    return res.json()
  }
  return {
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
