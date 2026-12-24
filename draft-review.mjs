import {inheritHistory,requireClear} from './history-check.mjs'
import {restoreReview} from './approved-answers.mjs'
import {accepts,privateStep,screenStatus} from './screening.mjs'
import {destination,emailIn,lockedRun} from './delivery.mjs'
import {isSubmitted,saveJob} from './workflow.mjs'
import {reviewRow} from './daily.mjs'

const norm=s=>String(s??'').trim().replace(/\s+/g,' ').toLowerCase()
// Older imports use captions instead of the full question. Only translate
// complete known prompts. Never match by order, keywords or employer.
const captions=new Map([
  ['phone country code','Phone country'],
  ['location (city)','City'],
  ['linkedin profile','LinkedIn'],
  ['describe your experience translating complex business processes or operational needs into functional system requirements. what types of documentation have you created (e.g., user stories, workflows, data mappings, acceptance criteria)?','Translating workflows into requirements and documentation'],
  ['describe your hands-on experience using sql to investigate data discrepancies, validate system outputs, or troubleshoot application issues.','Investigating discrepancies with SQL'],
  ['are you legally authorized to work in the united states without sponsorship?','Authorized to work in the US without sponsorship']
])
export const identity=j=>JSON.stringify([j.id,j.company,j.title,j.reqId,j.url,j.location,j.country])
export function directDraft(j){
  return !!(j?.id&&j.versions?.at(-1)?.number&&destination(j)&&!isSubmitted(j)&&
    ['Preparing','Saved'].includes(j.status)&&!j.dispatch&&!j.attemptIds?.length&&!lockedRun(j)&&
    !j.versions.some(v=>v.dispatch||v.attemptIds?.length||v.submittedAt||v.appliedOn))
}
// A failed public read or a personal step can prevent form review. The
// existing materials approval still permits PDF export, never form proof.
export function materialsFallback(check){
  if(!check||check.liveTitle||['expired','stale','changed'].includes(check.reason))return false
  return !!(check.reason||check.blocked||!check.screen||
    check.questions?.some(q=>q.personal||q.blocked||privateStep(q.label)))
}
const marker='----- Employer answers -----'
const label=q=>norm(q.label)
function key(q){
  if(q.kind==='dial')return 'Phone country'
  if(q.kind==='city')return 'City'
  return captions.get(label(q))||q.label.trim().replace(/\s+/g,' ')
}
const eligible=q=>!q.personal&&!q.blocked&&!privateStep(q.label)&&!!label(q)
// The readable format indents every line of an answer. A blank line
// between entries is distinct from a paragraph break inside an answer.
function parse(job,fields){
  const text=(job.answers||'').replace(/\r\n/g,'\n')
  const split=text.split(/^----- Employer answers -----\n/m)
  if(split.length>2)return null
  const encoded=split.length===2
  const parts=encoded?split[1].split('\n\n'):text.trim().split(/\n\n(?=[^\n]+\n(?!\n))/)
  const names=fields.map(q=>new Set([label(q),...(!encoded?[norm(key(q))]:[])]))
  const values=new Map()
  for(const item of parts){
    const cut=item.indexOf('\n')
    if(cut<1)return null
    const title=norm(item.slice(0,cut))
    const matches=names.flatMap((s,i)=>s.has(title)?[i]:[])
    if(matches.length!==1||values.has(matches[0]))return null
    const lines=item.slice(cut+1).split('\n')
    if(encoded&&lines.some(line=>!line.startsWith('  ')))return null
    values.set(matches[0],encoded?lines.map(line=>line.slice(2)).join('\n'):lines.join('\n').trim())
  }
  if(values.size!==fields.filter(eligible).length||[...values.keys()].some(i=>!eligible(fields[i])))return null
  return {values,prefix:encoded?split[0].trim():'',encoded}
}
export function prepareSaved(job,report){
  if(!report?.screen||report.reason||report.liveTitle)return report
  const approved=job.status==='Approved'&&directDraft({...job,status:'Preparing'})&&
    job.versions.at(-1).approvedAt&&job.versions.at(-1).approvedBy
  if(approved&&job.versions.at(-1).reviewedForm)return restoreReview(job,report)
  // Earlier approvals have only saved text. Match the whole set as
  // suggestions, without claiming the current form was approved.
  if(!job.answers||(!directDraft(job)&&!approved)||approved&&report.blocked)return report
  const v=job.versions.at(-1)
  if(['url','company','title','reqId','answers'].some(k=>job[k]!==v[k]))return report
  if(job.versions.some(old=>old.answers===v.answers&&['url','company','title','reqId'].some(k=>old[k]!==v[k])))return report
  const saved=parse(job,report.questions)
  if(!saved||report.blocked&&!saved.encoded)return report
  const answers=[...report.answers],origins={...report.origins},edited={...report.edited}
  for(const [i,value] of saved.values){
    const q=report.questions[i]
    if(edited[i]||!approved&&report.restored?.[i])continue
    if(saved.encoded&&!value){
      answers[i]=''
      edited[i]=true
      origins[i]='Saved blank'
    }else if(accepts(q,value)){
      answers[i]=value
      origins[i]=approved?'Saved materials':'This draft'
    }
  }
  return {...report,answers,origins,edited,confirmed:false}
}
export function answerText(job,check){
  if(!check?.questions?.length||check.liveTitle)return job.answers
  const saved=parse(job,check.questions)
  const fields=check.questions.flatMap((q,i)=>eligible(q)?[i]:[])
  if(!fields.length||saved&&fields.every(i=>saved.values.get(i)===check.answers[i]))return job.answers
  const prefix=saved?saved.prefix:(job.answers||'').split(/^----- Employer answers -----\n/m)[0].trim()
  const entries=fields.map(i=>check.questions[i].label.trim().replace(/\s+/g,' ')+'\n'+
    check.answers[i].split('\n').map(line=>'  '+line).join('\n'))
  return (prefix?prefix+'\n\n':'')+marker+'\n'+entries.join('\n\n')
}
// Only an untouched materials-only approval may enter this path. Reuse
// the existing draft and approval transitions entirely in memory, so an
// unchanged answer set still previews the exact next version and PDF name.
export function canReviewAgain(job,check,actor){
  const v=job?.versions?.at(-1)
  return !!(job?.status==='Approved'&&actor&&v?.approvedBy===actor&&v.approvedAt&&!v.reviewedForm&&
    !job.externalSubmission&&!job.historyDuplicate&&!job.priorFlag&&directDraft({...job,status:'Preparing'})&&
    destination(job)?.provider==='greenhouse'&&check?.screen&&check.questions?.length&&
    !check.liveTitle&&!check.reason&&!check.blocked&&!check.reviewOnly&&!check.preview&&
    ['url','company','title','reqId','resume','coverLetter','answers'].every(k=>(job[k]??'')===(v[k]??'')))
}
export function renewedApproval(data,draft,actor,check){
  const old=data.jobs.find(j=>j.id===draft.id)
  if(!canReviewAgain(old,check,actor)||!screenStatus(check).proof||!check.confirmed||
    identity(old)!==identity(draft)||old.versions.at(-1).number!==draft.versions.at(-1).number||
    old.resume!==draft.resume||old.coverLetter!==draft.coverLetter||draft.answers!==answerText(old,check))
    throw Error('Reopen this application and review the current version.')
  requireClear(data,old)
  const staged=saveJob(data,{...old,answers:draft.answers,status:'Preparing'},actor)
  return saveJob(staged,staged.jobs.find(j=>j.id===old.id),actor,'approve')
}
// Local projection only. Never expose the queue's send input to a click handler.
export function previewDraft(data,original,job,check,actor){
  const renewing=canReviewAgain(original,check,actor)
  if((!directDraft(original)&&!renewing)||identity(job)!==identity(original)||job.status==='Closed'||
    !!job.coverLetter!==!!original.coverLetter||
    check?.liveTitle||!check?.confirmed||!screenStatus(check).proof)return {issue:'Check the current questions and review each answer.'}
  try{
    const draft={...job,answers:answerText(original,check)}
    requireClear(data,draft)
    const next=inheritHistory(data,renewing?renewedApproval(data,draft,actor,check):saveJob(data,draft,actor))
    const staged=next.jobs.find(j=>j.id===draft.id)
    const row=reviewRow(next,staged,emailIn(staged.resume),check)
    if(!row.input||!row.docs)return {issue:row.issue||'Review the posting and materials.'}
    if(typeof check.letter!=='boolean')return {issue:'Check the form again to verify attachments.'}
    return {row,draft}
  }catch(e){return {issue:e.message}}
}
