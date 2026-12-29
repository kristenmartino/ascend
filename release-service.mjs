import {afterEight} from './release-window.mjs'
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
  return !submissionHold&&receiptSyncHold&&['check','send'].includes(phase)&&
    input?.scope==='single'&&afterEight(input.revision)&&matchingReview(input)&&boardMatches(input.destination)&&
    typeof input.id==='string'&&input.id.length>0&&input.id.length<=128&&
    typeof input.email==='string'&&typeof input.reviewDigest==='string'&&/^[0-9a-f]{64}$/.test(input.reviewDigest)&&
    Object.keys(input).length===10&&Object.keys(input.screen).length===4&&
    Number.isSafeInteger(input.screen.at)&&currentProof(input.screen)
}
export async function releaseStore(store,input,phase,actor,channel,budget){
  if(store.held!==false||channel.mode!=='delivery'||!Number.isSafeInteger(channel.expires)||
     channel.expires<=Date.now()+135000||!windowRequest(input,phase)||actor!==input.email)deny()
  const member_id=store.owner()
  if(!member_id||!store.candidate(member_id)||await store.account()!==actor)deny()
  const control=action=>channel.call('eighth_window',{member_id,job_key:input.id,expected:input.revision,
    commitment:input.reviewDigest,action,screen_at:input.screen.at},budget.timeout(4000))
  const row=await store.read()
  const job=row?.data?.jobs?.find(j=>j.id===input.id)
  if(row?.revision!==input.revision||row.data.automatedSubmissionsPaused!==false||
    !boundaryReview(job,actor,input.revision)||job.attemptIds.length!==8)deny()
  const items=await store.history()
  bindHistory(row.data,{owner:member_id,session:'check',revision:row.revision,items,complete:true,current:()=>store.candidate(member_id)})
  const {view,packet}=reviewedPacket(row.data,job,actor,input.revision)
  if((await singleApproval(packet,input)).reviewDigest!==input.reviewDigest)deny()
  requireClear(view,packet,{destination:input.destination})
  const live=await control(phase==='check'?'check':'prepare')
  if(!live?.eligible||live.ready!==true)deny()
  if(phase==='check')return {ready:true}
  // The read above issues nothing. Only the upload transaction may
  // append a decision and its one successor to the proven history.
  const bounded={mode:'delivery',expires:channel.expires,async call(op,args,ms,mark){
    if(member_id!==args.member_id)deny()
    if(op==='deferred_start'&&args.expected===input.revision&&args.entry.payload.reviewDigest===input.reviewDigest&&
       args.entry.payload.id===input.id)return channel.call('eighth_start',args,ms,mark)
    if(op==='delivery_result')return channel.call('eighth_result',args,ms)
    if(op==='project_reserved')return channel.call('project_eighth',args,ms)
    if(['delivery_head','delivery_start'].includes(op))return channel.call(op,args,ms)
    deny()
  }}
  const log=journal('','server',bounded,fetch,()=>budget.timeout(4000),()=>store.candidate(member_id)?member_id:null)
  return {...store,log,deferred:true,
    async viewerOwner(initial){
      if(phase!=='send'||!store.candidate(member_id)||await store.account()!==actor)return false
      if(initial&&(await control('prepare'))?.ready!==true)return false
      return store.candidate(member_id)
    },
    boundaryRun:job.dispatch.id,
    write:(rev,data,event)=>log.project(member_id,rev,data,event),
    async beforeApplication(){
      if((await control('finish-upload'))?.ready!==true)deny()
    },
    reserveStart:deny}
}
