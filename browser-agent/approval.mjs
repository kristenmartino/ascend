import {randomUUID,createHmac} from 'node:crypto'
import {hash,requireThat as need} from '../review/material.mjs'
import {bindHistory,priorIssue} from '../history/prior.mjs'
import {matchJob} from '../workflow.mjs'
import {sites} from '../accounts/portal.mjs'
import {openPacket} from './library.mjs'

export const databaseGate=(channel,owner,sid,id,revision,attempt)=>(op,stamp='')=>
 channel.begin(async tx=>{
  const [r]=await tx`select application_review.browser_gate(${owner}::uuid,${sid}::uuid,${id},${revision}::bigint,
   ${attempt}::uuid,${op},${stamp}) as result`
  return r.result
 })

// The client can select only a saved digest. It never supplies a destination,
// field map, browser action, account reference, approval lifetime or result.
export async function approvedDraft({action,id,ticket},{owner,sid,email,expires,key,store,library,channel,execute,signal,now=Date.now}){
 need(['check','approve-once'].includes(action)&&/^[a-f0-9]{64}$/.test(id)&&key?.length>=32,'request')
 const raw=(await library.read(id)).toString()
 const packet=JSON.parse(raw),m=packet.materials
 await openPacket(id,raw)
 need(packet.owner===hash(email)&&m.status==='draft'&&packet.answers.length&&m.documents.resume,'draft')
 const portal=new URL(m.url).origin,home=m.url.split('/job/')[0],tenant=home.split('/').at(-1)
 sites({portal,home,tenant,mode:'login'})
 need(m.url.startsWith(home+'/job/')&&m.url.endsWith('_'+m.reqId),'destination')
 const {revision,data}=await store.read()
 const attempt=randomUUID()
 const gate=databaseGate(channel,owner,sid,id,revision,attempt)
 const ready=await gate('check')
 if(ready?.state!=='ready')return {state:ready?.state==='confirmed'?'recorded':ready?.state||'held'}
 need(ready.email===email&&ready.account&&ready.generation&&data.applicationEmail===email&&data.automatedSubmissionsPaused===false,'owner')
 const job={id:'private-'+id,company:m.company,title:m.title,reqId:m.reqId,url:m.url,status:'Saved',versions:[]}
 const current=()=>expires>now()&&!signal.aborted
 const inventory={...data,jobs:[...data.jobs,job]}
 const items=await store.history()
 bindHistory(inventory,{owner,session:sid,revision,items,count:ready.count,complete:true,current})
 if(priorIssue(inventory,job)||matchJob(job,data.jobs).kind==='duplicate')return {state:'history'}
 if(expires-now()<270000)return {state:'session'}
 const seal=until=>createHmac('sha256',key).update(JSON.stringify(['one-browser-v1',owner,sid,id,revision,ready.shape,
   ready.account,ready.generation,until])).digest('hex')
 if(action==='check'){
  const until=Math.min(expires-270000,now()+300000)
  return {state:'ready',ticket:{until,seal:seal(until)}}
 }
 if(!Number.isSafeInteger(ticket?.until)||ticket.until<=now()||ticket.seal!==seal(ticket.until)||!current())return {state:'expired'}
 if((await gate('claim',ready.generation))?.state!=='claimed')return {state:'locked'}
 let phase='login',proof
 try{
  const scope={applicant:owner,session:attempt,account:ready.account,mailbox:email,mode:'login',purpose:'draft',
    packet:id,portal,home,tenant,posting:m.url,title:m.title,reqId:m.reqId,approved:true,delivery:true,expires:Math.min(now()+265000,expires)}
  const check=()=>current()&&now()<scope.expires
  const release=async()=>{
    need(phase==='login'&&check(),'session')
    const result=await gate('release',ready.generation)
    need(result?.state==='released'&&check(),'account')
    phase='form'
    return result
  }
  const authorize=async name=>{
    need(check()&&((name==='upload'&&phase==='form')||(name==='final'&&phase==='upload')),'order')
    need((await gate(name,ready.generation))?.state==='allowed'&&check(),'session')
    phase=name
    return true
  }
  proof=await execute({packet,scope,release,authorize,current:check})
 }catch{/* Never expose browser text, identity, provider errors or login details. */}
 try{
  if(phase==='final'&&/^[0-9a-f]{64}$/.test(proof))return {state:(await gate('confirmed',proof))?.state||'unknown'}
  const result=await gate('stop')
  return {state:result?.state||'unknown',phase}
 }catch{return {state:'unknown'}}
}
