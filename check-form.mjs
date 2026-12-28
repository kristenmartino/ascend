import {submissionHold} from './submission-pause.mjs'
import {afterSeven} from './release-window.mjs'
import {boundaryReview} from './boundary-review.mjs'
import {boardMatches} from './greenhouse-menus.mjs'
import {parsePreview} from './question-review.mjs'
import {privateInspection} from './public-questions.mjs'
import {needsScreen,recoverable} from './screening.mjs'
import {browserPath} from './assist.mjs'
import {workspaceStore} from './application-service.mjs'
import {destination,lockedRun} from './delivery.mjs'
import {isSubmitted} from './workflow.mjs'
import {visitForm} from './form-browser.mjs'
import {launchBrowser,inspectDirect,inspectAttended} from './employer-browser.mjs'

// Inspection is a read-only capability. The browser never receives the
// workspace record, actor, session, saved answers or application documents.
export async function inspectJob(store,input,visit=visitForm,directVisit=inspectDirect){
  if(typeof input?.id!=='string'||!Number.isInteger(input.revision)||!Number.isInteger(input.version)||
    Object.keys(input).some(k=>!['id','version','revision'].includes(k)))return {status:400}
  const row=await store.read()
  const job=row?.data.jobs.find(j=>j.id===input.id)
  if(!job||row.revision!==input.revision||job.versions?.at(-1)?.number!==input.version)return {status:409,reason:'stale'}
  const path=browserPath(job)
  const target=destination(job)
  const reviewing=((row.revision===66&&lockedRun(job))||
    (afterSeven(row.revision)&&lockedRun(job)&&job.attemptIds?.length===7)||
    (row.revision===73&&lockedRun(job)&&job.attemptIds?.length===4)||
    (row.revision===70&&lockedRun(job)&&job.attemptIds?.length===3)||
    (row.revision===68&&job.dispatch?.state==='manual'))&&row.data.automatedSubmissionsPaused===submissionHold&&(submissionHold||afterSeven(row.revision))&&
    directVisit!==privateInspection&&boardMatches(target?.url)&&typeof store.account==='function'&&
    boundaryReview(job,await store.account(),row.revision)
  if(isSubmitted(job)||job.dispatch?.state==='confirmed'||(lockedRun(job)&&!reviewing)||job.dispatch?.state==='manual'&&!reviewing&&!recoverable(job)||
    !['Saved','Preparing','Approved'].includes(job.status))return {status:422,reason:'unverified'}
  const {company,title,reqId}=job
  if(needsScreen(target)){
    const inspect=reviewing&&(row.revision===73||afterSeven(row.revision))&&directVisit===inspectDirect?inspectAttended:directVisit
    const result=await inspect(target,{company,title,reqId,hasLetter:!!job.coverLetter})
    if(result&&Object.hasOwn(result,'preview')){
      const report={status:200,...result}
      if(directVisit!==privateInspection||target.provider!=='lever'||Object.hasOwn(result,'status')||
        parsePreview(report).kind!=='partial')return {status:200,reason:'questions'}
      return report
    }
    return {status:200,...result}
  }
  if(!path?.scan||target||job.dispatch?.state==='manual')return {status:422,reason:'unverified'}
  const report=await visit(launchBrowser,path,{company,title,reqId})
  return {status:200,...report}
}
export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store')
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const auth=req.headers.authorization
  if(req.method!=='POST')return res.status(405).end()
  if(!base||!key||!/^Bearer [A-Za-z0-9_.-]+$/.test(auth||''))return res.status(401).end()
  if(!req.headers['content-type']?.startsWith('application/json')||req.headers['sec-fetch-site']==='cross-site')return res.status(400).end()
  const store=workspaceStore(base,key,auth)
  try{await store.account()}catch{return res.status(401).end()}
  try{
    const result=await inspectJob(store,req.body,visitForm,req.headers['x-ascend-review']==='private'?privateInspection:inspectDirect)
    return res.status(result.status).json(result)
  }catch{return res.status(503).json({reason:'unavailable'})}
}
