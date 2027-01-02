import {stopCode} from '../executor/browser-stop.mjs'
import {Halt} from '../executor/observe.mjs'
import {randomUUID,createHmac} from 'node:crypto'
import {hash,requireThat as need} from '../review/material.mjs'
import {bindHistory,priorIssue} from '../history/prior.mjs'
import {matchJob} from '../workflow.mjs'
import {sites} from '../accounts/portal.mjs'
import {openPacket} from './library.mjs'

const blocked=check=>({state:check?.state==='confirmed'?'recorded':check?.state||'held'})

export const databaseGate=(channel,owner,sid,id,revision,attempt,prepare=false)=>(op,stamp='',validate)=>
 channel.begin(async tx=>{
  const invoke=async (operation,value)=>{
   const [r]=prepare?await tx`select application_review.continue_draft(${owner}::uuid,${sid}::uuid,${id},${revision}::bigint,
    ${attempt}::uuid,${operation},${value}) as result`:await tx`select application_review.browser_gate(${owner}::uuid,${sid}::uuid,${id},${revision}::bigint,
    ${attempt}::uuid,${operation},${value}) as result`
   return r.result
  }
  if(op==='claim'){
   // Keep the form, account and history locks through the one-use claim.
   const snapshot=await invoke('check','')
   if(snapshot?.state!==(prepare?'continuable':'ready'))return blocked(snapshot)
   if(!validate?.(snapshot))return {state:'expired'}
  }
  return invoke(op,stamp)
 })

// The client can select only a saved digest. It never supplies a destination,
// field map, browser action, account reference, approval lifetime or result.
export async function approvedDraft({action,id,ticket},{owner,sid,email,expires,key,store,library,channel,execute,signal,now=Date.now}){
 need(['check','continue','approve-once'].includes(action)&&/^[a-f0-9]{64}$/.test(id)&&key?.length>=32,'request')
 const raw=(await library.read(id)).toString()
 const packet=JSON.parse(raw),m=packet.materials
 await openPacket(id,raw)
 need(packet.owner===hash(email)&&m.status==='draft'&&packet.answers.length&&m.documents.resume,'draft')
 const portal=new URL(m.url).origin,home=m.url.split('/job/')[0],tenant=home.split('/').at(-1)
 sites({portal,home,tenant,mode:'login'})
 need(m.url.startsWith(home+'/job/')&&m.url.endsWith('_'+m.reqId),'destination')
 const {revision,data}=await store.read()
 const attempt=randomUUID()
 let gate=databaseGate(channel,owner,sid,id,revision,attempt)
 let ready=await gate('check')
 const prepare=ready?.state==='unmapped'&&action!=='approve-once'
 if(prepare){
   gate=databaseGate(channel,owner,sid,id,revision,attempt,true)
   ready=await gate('check')
   if(ready?.state==='visited')return {state:'visited',stage:ready.stage,available:ready.available===true}
   if(ready?.state!=='continuable')return blocked(ready)
 }else{
   if(action==='continue')return {state:'changed'}
   if(ready?.state!=='ready')return blocked(ready)
 }
 need(ready.email===email&&ready.account&&ready.generation&&data.applicationEmail===email&&data.automatedSubmissionsPaused===false,'owner')
 const job={id:'private-'+id,company:m.company,title:m.title,reqId:m.reqId,url:m.url,status:'Saved',versions:[]}
 const current=()=>expires>now()&&!signal.aborted
 if(!current()||expires-now()<=270000)return {state:'session'}
 const inventory={...data,jobs:[...data.jobs,job]}
 const items=await store.history()
 bindHistory(inventory,{owner,session:sid,revision,items,count:ready.count,complete:true,current})
 if(priorIssue(inventory,job)||matchJob(job,data.jobs).kind==='duplicate')return {state:'history'}
 const validUntil=Math.min(expires-270000,now()+300000)
 if(!current()||validUntil<=now())return {state:'session'}
 const seal=(until,snapshot)=>createHmac('sha256',key).update(JSON.stringify([prepare?'draft-view-v2':'one-browser-v1',owner,sid,id,revision,
   snapshot.shape,snapshot.account,snapshot.generation,until])).digest('hex')
 if(action==='check')return {state:ready.state,...(prepare?{stage:ready.stage}:{}),ticket:{until:validUntil,seal:seal(validUntil,ready)}}

 // A stale ticket identifies what was reviewed. Only this explicit request
 // can refresh readiness, after repeating all checks for that exact snapshot.
 const matches=snapshot=>ticket.seal===seal(ticket.until,snapshot)
 if(prepare&&(!ticket||ticket.until<=now()))return {state:'expired'}
 if(!Number.isSafeInteger(ticket?.until)||!matches(ready))return {state:'expired'}
 const claim=await gate('claim',ready.generation,latest=>current()&&now()<validUntil&&
   latest.email===email&&latest.count===ready.count&&matches(latest))
 if(claim?.state!=='claimed')return {state:claim?.state||'locked'}
 let phase='login',proof,reason
 try{
  const scope={applicant:owner,session:attempt,account:ready.account,mailbox:email,mode:'login',purpose:'draft',
    packet:id,portal,home,tenant,posting:m.url,title:m.title,reqId:m.reqId,approved:true,delivery:!prepare,
    ...(prepare?{draftVisit:true,instructions:true,signOut:true,controlUntil:Math.min(claim.until||0,expires-10000)}:{}),expires:Math.min(now()+265000,expires)}
  const check=()=>current()&&now()<scope.expires
  const release=async()=>{
    need(phase==='login'&&check(),'session')
    const result=await gate('release',ready.generation)
    need(result?.state==='released'&&check(),'account')
    phase='form'
    return result
  }
  const authorize=async name=>{
    need(check()&&((name==='upload'&&phase==='form')||(!prepare&&name==='final'&&phase==='upload')),'order')
    need((await gate(name,ready.generation))?.state==='allowed'&&check(),'session')
    phase=name
    return true
  }
  proof=await execute({packet,scope,release,authorize,current:check})
 }catch(error){
  reason=stopCode(error instanceof Halt?error.message:null,phase==='login'?'login':'connection')
 }
 if(prepare){
   const stage=['assessment','instructions','review'].includes(proof?.stage)?proof.stage:'stopped'
   const recorded=await gate('finish',stage)
   if(recorded?.state!==stage)return {state:'interrupted'}
   const instructions=['instructions','assessment'].includes(stage)&&typeof proof.instructions==='string'?proof.instructions.slice(0,3600):undefined
   return {state:'visited',stage,phase,instructions,reason,available:proof?.available===true,detail:proof?.detail}
 }
 const stopped=state=>{
   const code=reason||(phase==='final'?'receipt':'connection')
   console.warn('Reviewed browser stopped',phase,code)
   return {state,phase,reason:code}
 }
 try{
  if(phase==='final'&&/^[0-9a-f]{64}$/.test(proof))return {state:(await gate('confirmed',proof))?.state||'unknown'}
  const result=await gate('stop')
  return stopped(result?.state||'unknown')
 }catch{return stopped('unknown')}
}
