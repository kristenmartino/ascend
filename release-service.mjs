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
    input?.scope==='single'&&[64,66,68].includes(input.revision)&&matchingReview(input)&&boardMatches(input.destination)&&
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
  const verified=input.revision===68
  const repeat=verified||input.revision===66
  const control=(action)=>channel.call(verified?'verified_window':repeat?'boundary_window':'single_window',{member_id,job_key:input.id,commitment:input.reviewDigest,action},budget.timeout(4000))
  // A send burns the matching checked permission before preflight. Never
  // issue another pin, even on timeout, stale data, or a failed inspection.
  const grant=phase==='send'?await control('claim'):null
  if(phase==='send'&&!grant?.pin)deny()
  const row=await store.read()
  const job=row?.data?.jobs?.find(j=>j.id===input.id)
  if(row?.revision!==input.revision||row.data.automatedSubmissionsPaused!==true||job?.status!=='Approved'||
    job.versions.length!==2||job.versions.at(-1).approvedBy!==actor||
    job.versions.at(-1).reviewedForm?.digest!==input.screen.digest||
    (repeat&&(!boundaryReview(job,actor)||job.attemptIds.length!==(verified?2:1))))deny()
  if(repeat||phase==='check'){
    const items=await store.history()
    bindHistory(row.data,{owner:member_id,session:'check',revision:row.revision,items,complete:true,current:()=>store.candidate(member_id)})
  }
  const {view,packet}=repeat?reviewedPacket(row.data,job,actor):{view:row.data,packet:job}
  if((await singleApproval(packet,input)).reviewDigest!==input.reviewDigest)deny()
  if(phase==='check'){
    requireClear(view,packet,{destination:input.destination})
    const live=await control('check')
    if(!live?.eligible)deny()
    return {ready:live.ready===true}
  }
  let pin=grant.pin
  const bounded={mode:'delivery',expires:channel.expires,async call(op,args,ms){
    if(member_id!==args.member_id)deny()
    if(op==='delivery_pin'){
      if(!pin)deny()
      pin=null
      return {pin:grant.pin}
    }
    if(op==='reserve_delivery'&&args.pin===grant.pin)return channel.call(verified?'reserve_verified':repeat?'reserve_boundary':'reserve_single',args,ms)
    if(op==='authorize_delivery')return channel.call(verified?'dispatch_verified':repeat?'dispatch_boundary':'dispatch_single',args,ms)
    if(repeat&&op==='delivery_result')return channel.call(verified?'verified_result':'boundary_result',args,ms)
    if(repeat&&op==='project_reserved')return channel.call(verified?'project_verified':'project_boundary',args,ms)
    if(['delivery_head','delivery_start','delivery_result','project_reserved'].includes(op))
      return channel.call(op,args,ms)
    deny()
  }}
  const log=journal('','server',bounded,fetch,()=>budget.timeout(4000),()=>store.candidate(member_id)?member_id:null)
  return {...store,log,held:false,
    boundaryRun:repeat?job.dispatch.id:null,
    write:(rev,data,event)=>log.project(member_id,rev,data,event),
    async beforeApplication(){
      if((await control('finish-upload'))?.ready!==true)deny()
    },
    async reserveStart(revision,data,event,token,once){
      if(once||revision!==input.revision||data.automatedSubmissionsPaused!==true||event.payload.reviewDigest!==input.reviewDigest||
        event.payload.id!==input.id||token!==grant.pin)deny()
      return log.reserve(member_id,revision,data,event,token,false)
    }}
}
