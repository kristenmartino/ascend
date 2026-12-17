// Pure checks shared by the private question editor and its independent storage boundary.
// This module never issues a submission permission or derives an answer from job notes.
import {accepts,privateStep,screenTime} from './screening.mjs'
import {sponsorshipConflict} from './us-work.mjs'

const manual='This form requires a step on the employer site. No answers were saved.'
const typed=new Set(['text','textarea','number','tel','url','email'])
const choices=new Set(['select-one','radio'])
const clean=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
const literal=s=>typeof s==='string'&&s.trim()!==''&&!/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s)

export function formIssue(job,report){
  const v=job?.versions?.at(-1)
  if(!job?.id||job.status!=='Approved'||!v?.approvedBy||!v.approvedAt||
     !Number.isSafeInteger(v.number)||v.number<1||job.dispatch||job.attemptIds?.length||
     job.appliedOn||job.submittedAt||v.submittedAt||job.externalSubmission||job.historyDuplicate||job.priorFlag||
     !job.url||['company','title','url','reqId','resume','coverLetter','answers'].some(k=>(v[k]??'')!==(job[k]??'')))
    return 'Review and approve the current materials first.'
  if(report?.reason==='stale')return 'The workspace changed. Refresh and reopen this role.'
  if(report?.reason==='changed'||report?.liveTitle)return 'The posting details changed. Check the employer, role, requisition and link.'
  if(report?.reason==='closed')return 'This posting is closed.'
  if(report?.reason==='letter')return 'The employer requires a cover letter. Update and approve your materials first.'
  if(report?.blocked||['questions','prior','login','verification','consent'].includes(report?.reason))return manual
  if(report?.reason)return 'The employer form could not be verified. Check the posting or try again.'
  if(!report?.screen||report.reason||typeof report.digest!=='string'||!/^[0-9a-f]{64}$/.test(report.digest)||
    !Number.isFinite(report.at)||Date.now()-report.at>=screenTime||report.at>Date.now()+30000)
    return 'Check the current employer questions again.'
  const fields=report.questions
  if(!Array.isArray(fields)||fields.length>40)return manual
  if(!fields.length&&report.confirmedEmpty!==true)return 'No required screening questions could be verified.'
  const keys=new Set()
  for(const q of fields){
    if(!literal(q?.key)||q.key.length>700||keys.has(q.key)||!literal(q.label)||q.label.length>700||
       q.blocked||q.personal||privateStep(q.label)||!Array.isArray(q.choices)||
       (q.limit!=null&&(!Number.isInteger(q.limit)||q.limit<=0)))return manual
    keys.add(q.key)
    if(report.reviewOnly===true&&q.usPhoneOnly===true&&q.key==='country'&&q.kind==='select-one'&&
      q.choices.length===1&&/^United States\s*\+1$/.test(q.choices[0]))continue
    if(typed.has(q.kind)&&!q.choices.length)continue
    if(!choices.has(q.kind)||q.choices.length<2||q.choices.length>110||
      q.choices.some(v=>!literal(v)||v.length>400||privateStep(v))||new Set(q.choices.map(clean)).size!==q.choices.length)return manual
  }
  return ''
}

// Validate the literal value before storage. Native controls may normalize it on render.
function fieldIssue(q,v){
  if(!literal(v))return 'Enter an answer or clear the field.'
  if(q.kind!=='textarea'&&/[\r\n\t\u2028\u2029]/.test(v))return 'Keep this answer on one line.'
  if(q.kind==='email'){
    const [name,host,...extra]=v.split('@')
    if(extra.length||!name||name.length>64||v.length>254||!host||
      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(name)||name.startsWith('.')||name.endsWith('.')||
      name.includes('..')||!host.includes('.')||host.split('.').some(part=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part)))
      return 'Enter an email address with a complete domain.'
  }
  if(q.kind==='url'){
    try{
      const u=new URL(v)
      if(!/^https:\/\/[^/?#\s\\]/i.test(v)||/[\s\\]/.test(v)||u.protocol!=='https:'||
        !u.hostname||u.username||u.password||u.hostname.startsWith('.')||u.hostname.includes('..')||!/[a-z0-9]/i.test(u.hostname))
        return 'Enter a complete HTTPS link.'
    }catch{return 'Enter a complete HTTPS link.'}
  }
  if(q.kind==='tel'){
    const digits=v.replace(/\D/g,'').length
    if(v!==v.trim()||digits<7||digits>15||!/^\+?[0-9() .-]+$/.test(v)||
       !/^[^()]*?(?:\(\d+\)[^()]*)?$/.test(v))return 'Use 7 to 15 digits, with an optional country code.'
  }
  if(q.kind==='number'&&(v.trim()!==v||!Number.isFinite(Number(v))))return 'Enter a number.'
  if(!accepts(q,v))return 'Check this answer.'
  return ''
}

export function draftIssue(job,report,answers,complete=false){
  const issue=formIssue(job,report)
  if(issue)return issue
  const qs=report.questions
  if(!Array.isArray(answers)||answers.length!==qs.length)return 'Recheck the questions before saving.'
  for(let i=0;i<qs.length;i++){
    const v=answers[i],q=qs[i]
    if(v==='')continue
    const error=fieldIssue(q,v)
    if(error)return 'Question '+(i+1)+' · '+error
  }
  // Use the established same-form timing rule for plain Yes/No choices too.
  // Preserve the actual controls and all jurisdiction rules outside this comparison.
  const timing=qs.map(q=>choices.has(q.kind)&&q.choices.length===2&&
    q.choices.map(clean).sort().join('|')==='no|yes'?{...q,kind:'text'}:q)
  if(sponsorshipConflict(timing,answers,job))
    return 'Your sponsorship answers conflict. Check the current, future and combined answers.'
  if(new TextEncoder().encode(JSON.stringify(answers)).length>3000)return 'Shorten the answers before saving.'
  if(complete&&answers.includes(''))return 'Answer each required question before confirming.'
  return ''
}

export const validDraft=(job,report,answers,complete=false)=>!draftIssue(job,report,answers,complete)
