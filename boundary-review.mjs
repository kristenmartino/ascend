import {submissionHold} from './submission-pause.mjs'
import {afterSeven} from './release-window.mjs'
import {formKey} from './release-window.mjs'
import {currentProof} from './screening.mjs'
import {inheritHistory,requireSameHistory,requireClear} from './history-check.mjs'
import {requirePriorChecks} from './draft-review.mjs'
import {destination,singleApproval} from './delivery.mjs'

// Display eligibility only. The database must separately prove that no
// earlier request crossed the application boundary for this exact start.
export function boundaryReview(job,actor,revision=0){
  const run=job?.dispatch,v=job?.versions?.at(-1),form=v?.reviewedForm
  const ids=job?.attemptIds
  const seven=afterSeven(revision)
  const held=Array.isArray(ids)&&(seven?ids.length===7:revision!==73||ids.length===4)&&(
    (run?.state==='uncertain'&&run.reason==='uncertain'&&ids.length===1&&ids[0]===run.id)||
    (run?.state==='uncertain'&&run.reason==='uncertain'&&ids.length===(seven?7:revision===73?4:3)&&ids.at(-1)===run.id&&
      new Set(ids).size===ids.length&&ids.every(id=>typeof id==='string'&&id.length>0)&&run.letter===false&&!!run.finishedAt)||
    (run?.state==='manual'&&run.reason==='unverified'&&ids.length===2&&ids[1]===run.id&&
      typeof ids[0]==='string'&&ids[0].length>0&&ids[0]!==run.id&&run.letter===false&&!!run.finishedAt))
  return !!(held&&actor&&job?.status==='Approved'&&job.reqId==='105'&&job.versions?.length===2&&
    v.number===2&&v.approvedBy===actor&&form?.digest===formKey&&form.letter===false&&
    form.answers?.length===6&&form.jobId===job.id&&form.version===2&&
    run.version===2&&run.by===actor&&
    run.email===actor&&!('initiatedBy' in run)&&run.screenDigest===formKey&&run.answerCount===6&&
    run.id&&run.url===destination(job)?.url&&
    !job.submittedAt&&!job.appliedOn&&
    !job.externalSubmission&&!job.historyDuplicate&&!job.priorFlag&&
    !job.versions.some(x=>x.dispatch||x.submittedAt||x.externalSubmission||x.attemptIds?.length||x.appliedOn))
}

// Reconstruct only the packet. Never persist this view, use it in a queue,
// or use it as evidence of non-delivery. Retain the live history binding.
export function reviewedPacket(data,job,actor,revision=0){
  if(!boundaryReview(job,actor,revision)||data.automatedSubmissionsPaused!==submissionHold||!submissionHold&&!afterSeven(revision))throw Error('Review unavailable')
  requirePriorChecks(data,job,actor,2)
  const {dispatch,attemptIds,...packet}=job
  const view=inheritHistory(data,{...data,jobs:data.jobs.map(j=>j===job?packet:j)})
  return {view,packet}
}

// Rebuild the exact request for both phases. A failed read or comparison
// cannot consume permission. After fetch starts only the server can say.
export async function reviewedAction({snapshot,input,phase,live,renew,request,expected}){
  let started=false,stage='history'
  try{
    const {actor,revision}=snapshot
    if((revision!==73&&!afterSeven(revision))||!input||!['check','send'].includes(phase)||!live())throw Error()
    const frozen=JSON.stringify(input)
    const fresh=await renew(input)
    stage='review'
    const job=fresh.jobs.find(j=>j.id===input.id)
    const {view,packet}=reviewedPacket(fresh,job,actor,revision)
    requireClear(view,packet,{destination:input.destination})
    const body=await singleApproval(packet,{...JSON.parse(frozen),revision})
    if(phase==='send'&&(!expected||body.reviewDigest!==expected))throw Error()
    const beforeFetch=()=>{
      if(started||!live()||frozen!==JSON.stringify(input)||!currentProof(body.screen))throw Error()
      requireSameHistory(snapshot.data,fresh,revision,input)
      requireClear(view,packet,{destination:body.destination})
      started=true
    }
    const result=await request(body,beforeFetch)
    if(!started||!live())throw Error()
    return {result,digest:body.reviewDigest}
  }catch(error){
    if(started)throw error
    return {stoppedBeforeRequest:stage}
  }
}
