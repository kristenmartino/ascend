import {attempt,renewal} from './reconcile.mjs'
import {requirePriorChecks} from './draft-review.mjs'
import {singleApproval,destination,reviewDocuments} from './delivery.mjs'
import {accepts,currentProof,privateStep} from './screening.mjs'
import {manualFinish} from './review-transport.mjs'
import {sponsorshipConflict} from './us-work.mjs'

const stop=()=>{throw Error('Keep the earlier attempt on hold. Check the original approval and employer evidence.')}
export function approvedAgain(job,actor){
  const version=renewal(job)
  if(!version||version!==job.versions.at(-1)||job.status!=='Approved'||job.dispatch.version!==1||
     !attempt(job,actor)||!version.reviewedForm.answers?.length||job.priorFlag||job.historyDuplicate)stop()
  return version
}

// A temporary input to the ordinary packet checks. Never save this view.
// The original attempt is mandatory in the locked SQL source and archived
// verbatim in the proposed first version before the reservation can commit.
export function packetView(job,actor){
  approvedAgain(job,actor)
  const {dispatch,...copy}=job
  return copy
}
export async function authorizeOnce(job,actor,input){
  const version=approvedAgain(job,actor)
  if(input.email!==job.dispatch.email||input.version!==version.number||
     !(input.screen?.at>=Date.parse(version.approvedAt)))stop()
  const request=await singleApproval(packetView(job,actor),input)
  return {...request,scope:'rechecked'}
}

export function checkAgain(data,job,actor,version){
  if(approvedAgain(job,actor).number!==version)stop()
  requirePriorChecks(data,job,actor,version)
}
export function reviewAgain(data,job,actor,check){
  const v=approvedAgain(job,actor)
  checkAgain(data,job,actor,v.number)
  const target=destination(job)
  const email=job.dispatch.email
  const {digest,answers,letter}=v.reviewedForm
  const screen={at:check?.at,digest,answers,letter}
  if(!currentProof(screen)||!Number.isSafeInteger(screen.at)||screen.at<Date.parse(v.approvedAt)||
     check.screen!==true||check.reason||check.preview||check.liveTitle||check.reviewOnly||check.blocked||
     check.digest!==digest||check.letter!==letter||check.questions?.length!==answers.length||
     check.questions.some((q,i)=>!accepts(q,answers[i])||privateStep(q.label)||q.choices?.some(privateStep))||
     sponsorshipConflict(check.questions,answers,job))stop()
  if(manualFinish(target,check))throw Error('Manual finish required. Ascend cannot verify this form’s upload and delivery format.')
  const input={intent:'apply-now',approval:'approve-and-apply',id:job.id,version:v.number,
    destination:target.url,email,screen}
  return {target,input,check,docs:reviewDocuments(data,job,email,target)}
}
