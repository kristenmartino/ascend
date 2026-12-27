import {coordinatedDraft} from './quality/application-plan.mjs'
import {originalDraft,availableWriter} from './quality/original.mjs'
import {researchFor} from './quality/automatic-research.mjs'
import {inheritHistory,rankGuard,priorIssue,requireClear,requireDistinct,rememberReview,requireReview} from './history-check.mjs'
import {needsScreen,screenStatus} from './screening.mjs'
import {hasAttempt} from './attempt-hold.mjs'
import {browserPath,assistedTarget,formMessages,validCheck} from './assist.mjs'
// The planner and the application queue use the same Eastern workday.
import {today,weekCount,scoreJob,saveJob,isSubmitted} from './workflow.mjs'
import {destination,reasons,lockedRun,emailIn,validEmail,reviewDelivery} from './delivery.mjs'
import {previewPlan} from './quality/selection.mjs'
import {checkProfile,chooseLearning} from './tailor.mjs'
import {publicPosting,descriptionKind,capturePosting} from './posting.mjs'

export const batchLimit=20
export function dailyCount(data,date=today()){
  const weekday=new Date(date+'T12:00:00Z').getUTCDay()
  const left=Math.max(0,data.goal.min-weekCount(data.jobs,date))
  return weekday===0||weekday===6?0:Math.min(batchLimit,Math.ceil(left/(6-weekday)))
}
export function hasDraft(job){
  return Boolean([job.resume,job.coverLetter,job.answers].some(t=>t?.trim())||job.versions?.length)
}
export function candidates(data,now=Date.now()){
  const eligible=rankGuard(data)
  const prior=new Set(),names=new Set(),seen=new Set()
  for(const j of data.jobs){
    if(isSubmitted(j)||hasAttempt(j)){
      const url=destination(j)?.url
      if(url)prior.add(url)
    }
  }
  const tier=j=>j.status==='Approved'?0:hasDraft(j)?1:2
  return data.jobs.filter(j=>['Approved','Preparing','Saved'].includes(j.status)&&!isSubmitted(j)&&!lockedRun(j)&&
    eligible(j)&&!j.historyDuplicate&&!hasAttempt(j)&&j.company?.trim()&&j.title?.trim()&&
    !(j.postingInfo?.validThrough&&Date.parse(j.postingInfo.validThrough)<now))
    .map(j=>({job:j,score:scoreJob(j,data.weights).score,target:destination(j)}))
    .sort((a,b)=>tier(a.job)-tier(b.job)||String(a.job.priority||'Z').localeCompare(String(b.job.priority||'Z'),'en',{numeric:true})||
      Number(!!b.target)-Number(!!a.target)||(b.score??-1)-(a.score??-1)||(a.job.batchOrder??Infinity)-(b.job.batchOrder??Infinity))
    .filter(({job,target})=>{
      const name=[job.company,job.title,job.reqId||''].map(t=>t.trim().toLowerCase()).join('\n')
      const key=target?.url||publicPosting(job.url)?.url||job.url||job.id
      if(prior.has(key)||seen.has(key)||names.has(name))return false
      seen.add(key);names.add(name)
      return true
    })
}
export function selectedJobs(data,ids){
  if(!Array.isArray(ids)||!ids.length||ids.length>batchLimit||new Set(ids).size!==ids.length)throw Error('Select 1–20 distinct roles.')
  const byId=new Map(data.jobs.map(j=>[j.id,j]))
  return ids.map(id=>{
    const job=byId.get(id)
    if(!job)throw Error('The role list changed. Reload before continuing.')
    return job
  })
}
export async function prepareDay(data,ids,profile,actor,{coordinator=undefined,generate=undefined,readPosting=undefined,signal=undefined,progress=(_index,_job)=>{},date=today()}={}){
  const jobs=selectedJobs(data,ids)
  requireDistinct(jobs)
  for(const job of jobs)requireClear(data,job)
  const allowed=new Set(candidates(data).map(x=>x.job.id))
  if(!actor||jobs.some(j=>!allowed.has(j.id)))throw Error('Check the selected jobs again. A role changed or may have already been submitted.')
  if(jobs.some(j=>!hasDraft(j)&&j.status!=='Approved'))checkProfile(profile)
  const oldEmail=emailIn(profile?.contact)
  const contact=oldEmail&&validEmail(data.applicationEmail)?profile.contact.replace(oldEmail,data.applicationEmail):profile?.contact
  const notes=[]
  const researchCache=new Map(),usedExamples=new Set(),starts=new Set()
  const writer=coordinator?undefined:generate||await availableWriter(globalThis.LanguageModel)
  let next=data,created=0
  for(const [index,job] of jobs.entries()){
    signal?.throwIfAborted()
    progress(index,job)
    requireClear(data,job)
    // No regeneration over hand edits, previous versions or approvals.
    if(hasDraft(job)||job.status==='Approved')continue
    let source=job,retrieved
    const posting=publicPosting(job.url)
    if(posting&&readPosting&&job.postingInfo?.kind!=='edited'&&['empty','short','summary'].includes(descriptionKind(job))){
      try{retrieved=await readPosting(posting.url,signal);source=capturePosting(job,retrieved)}
      catch{signal?.throwIfAborted();notes.push({id:job.id,text:'Could not verify the complete posting. Check the listing before applying.'})}
    }
    signal?.throwIfAborted()
    requireClear(data,source)
    try{
      if(profile.library&&descriptionKind(source)!=='full')
        throw Error('Add the full posting or review a preliminary draft in Tailor.')
      if(!source.description?.trim()||source.description.trim().length<40)throw Error('Add the full job description to prepare materials.')
      const plan=previewPlan(profile,source)
      if(plan.selected.length<2)throw Error('Choose at least two relevant examples in Tailor.')
      const research=await researchFor(source,readPosting,signal,{retrieved,cache:researchCache})
      signal?.throwIfAborted()
      requireClear(data,source)
      // A private operator can inject a paired writer and reviewer for rehearsal.
      // Never send library records through a browser or hosted model by default.
      const draft=coordinator?await coordinatedDraft({...profile,contact},source,{...plan,learning:chooseLearning(plan)},research,
        {write:coordinator.write,audit:coordinator.audit,signal}):await originalDraft({...profile,contact},source,{...plan,learning:chooseLearning(plan)},research,{generate:writer,signal,usedExamples,starts,concise:true})
      for(const key of draft.trace.letter[0]||draft.trace.summary)usedExamples.add(key)
      signal?.throwIfAborted()
      requireClear(data,source)
      if(draft.notice)notes.push({id:job.id,text:draft.notice})
      const tailoring={...draft.trace,sections:draft.coverLetter?['Résumé','Cover letter']:['Résumé']}
      next=saveJob(next,{...source,resume:draft.resume,coverLetter:draft.coverLetter,tailoring,status:'Preparing'},actor)
      created++
    }catch(e){signal?.throwIfAborted();notes.push({id:job.id,text:e.message||'Review this role individually.'})}
  }
  signal?.throwIfAborted()
  for(const job of jobs)requireClear(data,job)
  return inheritHistory(data,{...next,dailyBatch:{date,ids:[...ids],created,notes,by:actor,at:new Date().toISOString()}})
}

// The selection is bound to the exact version, address and visible documents.
// An unrelated edit while sending stops the sequence before its next request.
export function reviewRow(data,job,email,check=null){
  const direct=destination(job)
  const route=direct?null:browserPath(job)
  const target=direct||assistedTarget(job,check)
  const version=job.versions?.at(-1)?.number
  const state=job.dispatch?.state
  const screen=needsScreen(direct)
  const row={job,target,route,check,version,screen,checks:job.tailoring?.checks||[],issue:'',docs:null,input:null,signature:''}
  if(isSubmitted(job))return {...row,issue:'Already submitted.'}
  if(lockedRun(job))return {...row,issue:reasons[job.dispatch?.reason||state]||'Check the previous attempt in Apply.'}
  if(hasAttempt(job))return {...row,issue:'Previous attempt on file. Verify the requisition and check for a prior submission. Do not resend.'}
  const issue=priorIssue(data,job,{destination:target?.url})
  if(issue)return {...row,target:null,screen:false,route:null,check:null,issue}
  if(!target){
    const issue=check?.reason?formMessages[check.reason]:check&&!validCheck(check)?formMessages.expired:route?.text
    return {...row,issue:issue||formMessages.unsupported}
  }
  if(screen&&check?.reason)return {...row,issue:formMessages[check.reason]||formMessages.unverified}
  const result=screen?screenStatus(check):null
  if(screen&&!result.proof)return {...row,issue:result.issue}
  try{
    const checked=reviewDelivery(data,job,email,version,'preview',screen?{proof:result.proof}:check)
    const input={id:job.id,version,destination:target.url,email,intent:'apply-now',approval:'approve-and-apply',...(screen?{screen:{...result.proof,letter:check.letter}}:{}),...(target.assist?{assist:target.assist}:{})}
    rememberReview(data,input)
    if(new TextEncoder().encode(JSON.stringify(input)).length>3970)return {...row,issue:'Use the employer form for these longer responses.'}
    return rememberReview(data,{...row,docs:checked.docs,input,signature:JSON.stringify([input,checked.docs,job.answers,job.status,job.description,job.updatedAt])})
  }catch(e){return {...row,issue:e.message}}
}
export function checkSelection(data,rows){
  return checkedInputs(data,rows)
}
function checkedInputs(data,rows,initialRevision){
  const jobs=selectedJobs(data,rows.map(r=>r.input?.id))
  requireDistinct(jobs,rows.map(row=>row.input.destination))
  const destinations=new Set()
  return jobs.map((job,i)=>{
    requireReview(data,rows[i],undefined,initialRevision)
    const current=reviewRow(data,job,rows[i].input?.email,rows[i].check)
    if(!current.input||!current.signature||current.signature!==rows[i].signature||destinations.has(current.target.url))
      throw Error('Review these versions and destinations again. Nothing else was sent.')
    destinations.add(current.target.url)
    return current.input
  })
}
export async function sendInOrder(snapshot,rows,send,refresh,{stop=()=>false,onStep=()=>{}}={}){
  const inputs=checkSelection(snapshot.data,rows)
  for(const row of rows)requireReview(snapshot.data,row,snapshot.revision)
  let current=snapshot
  for(const [i,input] of inputs.entries()){
    if(stop())break
    checkedInputs(current.data,[rows[i]],snapshot.revision)
    onStep(input.id,'running')
    requireReview(current.data,rows[i],current.revision,snapshot.revision)
    requireClear(current.data,current.data.jobs.find(j=>j.id===input.id),{destination:input.destination})
    const result=await send(input,current.revision)
    if(result.status===422){
      onStep(input.id,'blocked',result.error)
      continue
    }
    if(result.status!==200)throw Error('Delivery paused. Refresh and check the latest result before trying again.')
    const fresh=await refresh()
    const record=fresh.data.jobs.find(j=>j.id===input.id)
    const run=record?.dispatch
    if(!run||run.reason!==result.reason||run.version!==input.version||run.url!==input.destination||
       run.email!==input.email||run.by!==snapshot.actor||!['manual','confirmed','uncertain'].includes(run.state)||
       (run.state==='confirmed'&&(!isSubmitted(record)||run.reason!=='confirmed')))
      throw Error('Delivery paused. Check the application record before continuing.')
    onStep(input.id,run.reason)
    if(fresh.revision!==current.revision+2&&i<inputs.length-1)
      throw Error('The workspace changed during delivery. Review the remaining roles again.')
    current=fresh
  }
  return current
}
