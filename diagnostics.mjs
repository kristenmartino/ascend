import {publicPosting} from './posting.mjs'
import {browserPath,formMessages,validCheck} from './assist.mjs'
import {destination,reasons} from './delivery.mjs'
import {needsScreen,recoverable} from './screening.mjs'
import {isSubmitted} from './workflow.mjs'

// Display only. Never supply these records to reviewRow, a form, or the sender.
const extra={
  matched:'Public fields matched. Recheck before relying on this result.',
  review:'Review the required answers and confirm them after a fresh check.',
  controls:'A required field needs manual entry on the employer site.',
  changed:'Verify the employer, requisition and destination before a fresh check.'
}
export const messages={...formMessages,...extra}
export function inspectionCode(report){
  if(report?.liveTitle)return 'changed'
  if(report?.reason)return Object.hasOwn(formMessages,report.reason)?report.reason:'unverified'
  if(report?.screen&&Array.isArray(report.questions)){
    if(report.questions.some(q=>q.personal))return 'consent'
    if(report.blocked||report.questions.some(q=>q.blocked))return 'controls'
    return report.questions.length?'review':'matched'
  }
  return validCheck(report)?'matched':'unverified'
}
export function diagnostic(job){
  const run=job.dispatch, target=destination(job), route=browserPath(job)
  const provider=target?.provider||route?.provider||publicPosting(job.url)?.provider||'other'
  const version=job.versions?.at(-1)?.number
  const off=message=>({message,version,provider,canCheck:false})
  if(isSubmitted(job)||job.status==='Closed'||job.versions?.some(v=>v.submittedAt))return off('Review the existing record.')
  if(run?.state==='confirmed')return off('Receipt confirmed. Check the tracker before taking any further action.')
  if(job.historyDuplicate||job.priorFlag)return off('Check application history before continuing.')
  if(run&&run.state!=='manual'&&run.state!=='paused')return off('Verify the previous attempt in Apply. Do not resend.')
  if(run?.state==='manual'&&!(needsScreen(target)&&recoverable(job)))
    return off(Object.hasOwn(formMessages,run.reason)?formMessages[run.reason]:'Review the earlier attempt in Apply.')
  if(!Number.isInteger(version)||version<1)return off('Save materials before checking the form.')
  if(!needsScreen(target)&&!route?.scan)return off(route?.text||formMessages.unsupported)
  if(job.postingInfo?.validThrough&&Date.parse(job.postingInfo.validThrough)<Date.now())return off(formMessages.closed)
  return {version,provider,canCheck:true,message:run?.reason==='questions'?
    'Earlier attempt required answers. Recheck the questions and confirm your responses.':
    run?.reason==='changed'?extra.changed:run?.state==='paused'?reasons.paused:'No delivery outcome recorded.'}
}

const ttl=7*86400000
const prefix='ascend.check.v1.'
async function hash(values){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(values)))
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}
async function keys(actor,job){
  if(!actor||!job.id)throw Error('Missing scope')
  const version=job.versions?.at(-1)
  return [prefix+await hash([actor,job.id]),await hash([actor,job.id,job.company,job.title,job.url,job.reqId,
    version?.number,version?.at,job.updatedAt,job.dispatch?.id,job.dispatch?.state])]
}
export async function rememberCheck(actor,job,report,storage=undefined,at=Date.now()){
  try{
    const [key,scope]=await keys(actor,job)
    const db=storage??window.localStorage
    const code=inspectionCode(report)
    // Clear expired entries here as well, even when their roles have left the queue.
    if(typeof db.key==='function'){
      for(let i=db.length-1;i>=0;i--){
        const old=db.key(i)
        if(!old?.startsWith(prefix))continue
        try{
          const stamp=JSON.parse(db.getItem(old))?.at
          if(!Number.isSafeInteger(stamp)||at-stamp>=ttl)db.removeItem(old)
        }catch{db.removeItem(old)}
      }
    }
    db.setItem(key,JSON.stringify({scope,code,at}))
    return true
  }catch{return false}
}
export async function lastCheck(actor,job,storage=undefined,now=Date.now()){
  try{
    const [key,scope]=await keys(actor,job)
    const db=storage??window.localStorage
    const item=JSON.parse(db.getItem(key)||'null')
    if(!item||item.scope!==scope||!Number.isSafeInteger(item.at)||item.at>now)return null
    if(now-item.at>=ttl){db.removeItem(key);return null}
    if(typeof item.code!=='string'||!Object.hasOwn(messages,item.code))return null
    return {at:item.at,code:item.code}
  }catch{return null}
}
