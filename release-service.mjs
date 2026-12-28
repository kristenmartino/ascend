import {afterFive} from './release-window.mjs'
import {boundaryReview,reviewedPacket} from './boundary-review.mjs'
import {matchingReview} from './release-window.mjs'
import {boardMatches} from './greenhouse-menus.mjs'
import {singleApproval} from './delivery.mjs'
import {journal} from './attempt-journal.mjs'
import {currentProof} from './screening.mjs'
import {receiptSyncHold} from './recovery-policy.mjs'
import {submissionHold} from './submission-pause.mjs'
import {bindHistory,requireClear} from './history-check.mjs'

const deny=()=>{throw Error('Permission closed')}
export function windowRequest(input,phase){
  return submissionHold&&receiptSyncHold&&['check','send'].includes(phase)&&
    input?.scope==='single'&&([64,66,68,70,73].includes(input.revision)||afterFive(input.revision))&&matchingReview(input)&&boardMatches(input.destination)&&
    typeof input.id==='string'&&input.id.length>0&&input.id.length<=128&&
    typeof input.email==='string'&&typeof input.reviewDigest==='string'&&/^[0-9a-f]{64}$/.test(input.reviewDigest)&&
    Object.keys(input).length===10&&Object.keys(input.screen).length===4&&
    Number.isSafeInteger(input.screen.at)&&currentProof(input.screen)
}
export async function releaseStore(store,input,phase,actor,channel,budget){
  if(!store.held||channel.mode!=='delivery'||!Number.isSafeInteger(channel.expires)||
     channel.expires<=Date.now()+135000||!windowRequest(input,phase)||actor!==input.email)deny()
  const member_id=store.owner()
  if(!member_id||!store.candidate(member_id)||await store.account()!==actor)deny()
  const current=afterFive(input.revision)
  const supervised=current||input.revision===73
  const reconciled=supervised||input.revision===70
  const verified=reconciled||input.revision===68
  const repeat=verified||input.revision===66
  const control=(action)=>channel.call(current?'current_window':supervised?'supervised_window':reconciled?'reconciled_window':verified?'deferred_window':repeat?'boundary_window':'single_window',{member_id,job_key:input.id,...(current?{expected:input.revision}:{}),commitment:input.reviewDigest,action,...(verified?{screen_at:input.screen.at}:{})},budget.timeout(4000))
  // The older closed protocols are unchanged. The current review cannot
  // obtain a standalone pin. Only the upload boundary can start its journal.
  const grant=phase==='send'&&!verified?await control('claim'):null
  if(phase==='send'&&!verified&&!grant?.pin)deny()
  const row=await store.read()
  const job=row?.data?.jobs?.find(j=>j.id===input.id)
  if(row?.revision!==input.revision||row.data.automatedSubmissionsPaused!==true||job?.status!=='Approved'||
    job.versions.length!==2||job.versions.at(-1).approvedBy!==actor||
    job.versions.at(-1).reviewedForm?.digest!==input.screen.digest||
    (repeat&&(!boundaryReview(job,actor,input.revision)||job.attemptIds.length!==(current?5:supervised?4:reconciled?3:verified?2:1))))deny()
  if(repeat||phase==='check'){
    const items=await store.history()
    bindHistory(row.data,{owner:member_id,session:'check',revision:row.revision,items,complete:true,current:()=>store.candidate(member_id)})
  }
  const {view,packet}=repeat?reviewedPacket(row.data,job,actor,input.revision):{view:row.data,packet:job}
  if((await singleApproval(packet,input)).reviewDigest!==input.reviewDigest)deny()
  if(phase==='check'){
    requireClear(view,packet,{destination:input.destination})
    const live=await control('check')
    if(!live?.eligible)deny()
    return {ready:live.ready===true}
  }
  if(verified){
    requireClear(view,packet,{destination:input.destination})
    if((await control('prepare'))?.ready!==true)deny()
  }
  let pin=grant?.pin
  const bounded={mode:'delivery',expires:channel.expires,async call(op,args,ms){
    if(member_id!==args.member_id)deny()
    if(verified){
      if(op==='deferred_start'&&args.expected===input.revision&&args.entry.payload.reviewDigest===input.reviewDigest&&
        args.entry.payload.id===input.id)return channel.call(current?'current_start':supervised?'supervised_start':reconciled?'reconciled_start':op,args,ms)
      if(op==='delivery_result')return channel.call(current?'current_result':supervised?'supervised_result':reconciled?'reconciled_result':'deferred_result',args,ms)
      if(op==='project_reserved')return channel.call(current?'project_current':supervised?'project_supervised':reconciled?'project_reconciled':'project_deferred',args,ms)
      if(['delivery_head','delivery_start'].includes(op))return channel.call(op,args,ms)
      deny()
    }
    if(op==='delivery_pin'){
      if(!pin)deny()
      pin=null
      return {pin:grant.pin}
    }
    if(op==='reserve_delivery'&&args.pin===grant.pin)return channel.call(repeat?'reserve_boundary':'reserve_single',args,ms)
    if(op==='authorize_delivery')return channel.call(repeat?'dispatch_boundary':'dispatch_single',args,ms)
    if(repeat&&op==='delivery_result')return channel.call('boundary_result',args,ms)
    if(repeat&&op==='project_reserved')return channel.call('project_boundary',args,ms)
    if(['delivery_head','delivery_start','delivery_result','project_reserved'].includes(op))
      return channel.call(op,args,ms)
    deny()
  }}
  const log=journal('','server',bounded,fetch,()=>budget.timeout(4000),()=>store.candidate(member_id)?member_id:null)
  return {...store,log,held:false,deferred:verified,
    async viewerOwner(initial){
      if(!supervised||phase!=='send'||!store.candidate(member_id)||await store.account()!==actor)return false
      if(initial&&(await control('prepare'))?.ready!==true)return false
      return store.candidate(member_id)
    },
    boundaryRun:repeat?job.dispatch.id:null,
    write:(rev,data,event)=>log.project(member_id,rev,data,event),
    async beforeApplication(){
      if((await control('finish-upload'))?.ready!==true)deny()
    },
    async reserveStart(revision,data,event,token,once){
      if(verified||once||revision!==input.revision||data.automatedSubmissionsPaused!==true||event.payload.reviewDigest!==input.reviewDigest||
        event.payload.id!==input.id||token!==grant.pin)deny()
      return log.reserve(member_id,revision,data,event,token,false)
    }}
}
