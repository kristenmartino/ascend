import {currentProof,screenStatus,privateStep,accepts} from './screening.mjs'

const same=(xs,ys)=>Array.isArray(xs)&&Array.isArray(ys)&&xs.length===ys.length&&xs.every((x,i)=>x===ys[i])
const matches=(job,v)=>job?.status==='Approved'&&v?.approvedAt&&v.approvedBy&&!v.submittedAt&&
  ['url','company','title','reqId','resume','coverLetter','answers'].every(k=>(job[k]??'')===(v[k]??''))
const message='The form or answers differ from your approval. Review a new version before applying.'

// Store the reviewed content, never an authorization, session, or transferable proof.
export function bindReview(data,id,review){
  const job=data.jobs.find(j=>j.id===id),v=job?.versions.at(-1)
  const check=review?.row?.check, proof=screenStatus(check).proof
  const screen=(review?.row?.preview??review?.row?.input)?.screen
  if(!proof||!matches(job,v)||review.row.version!==v.number||review.draft.id!==id||
    review.draft.answers!==job.answers||check.liveTitle||typeof check.letter!=='boolean'||
    check.questions.some(q=>q.personal||q.blocked||privateStep(q.label))||
    !same(proof.answers,screen?.answers)||proof.digest!==screen.digest||screen.letter!==check.letter)
    throw Error(message)
  const reviewedForm={jobId:id,version:v.number,digest:proof.digest,letter:check.letter,answers:[...proof.answers]}
  return {...data,jobs:data.jobs.map(j=>j!==job?j:{...j,versions:j.versions.with(-1,{...v,reviewedForm})})}
}

// Run on both the review projection and the actual reservation, including
// requests that use an already approved version without combined approval.
export function assertReviewedForm(job,proof){
  const v=job?.versions?.at(-1),stored=v?.reviewedForm
  if(!stored)return
  if(!matches(job,v)||stored.jobId!==job.id||stored.version!==v.number||
    !currentProof(proof)||proof.digest!==stored.digest||!same(stored.answers,proof.answers))throw Error(message)
}

export function restoreReview(job,report){
  const v=job.versions.at(-1),stored=v.reviewedForm
  const {questions,answers}=report
  // Never partially restore an approved set. Keep edits in this window, but
  // a different set cannot be delivered against the old approval.
  if(report.blocked||report.reason||report.liveTitle)return report
  const stop=()=>({...report,blocked:message,confirmed:false})
  if(!Array.isArray(questions)||questions.length!==stored?.answers?.length||
    report.letter!==stored.letter||questions.some((q,i)=>q.personal||q.blocked||privateStep(q.label)||!accepts(q,stored.answers[i])))return stop()
  try{assertReviewedForm(job,{digest:report.digest,at:report.at,answers:stored.answers})}catch{return stop()}
  const origins={...report.origins}
  const restored=stored.answers.map((value,i)=>{
    if(report.edited?.[i])return answers[i]
    origins[i]='Approved version '+v.number
    return value
  })
  return {...report,answers:restored,origins,restored:{},confirmed:false}
}

// A checked form with no screening fields has no answers to confirm.
// Opening a packet never selects it or confirms a submission.
export function canOpenPacket(row){
  if(!row?.input?.screen||!row.job?.versions?.at(-1)?.reviewedForm)return false
  return !!screenStatus(row.check).proof
}
