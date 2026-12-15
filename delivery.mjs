import {publicPosting} from './posting.mjs'
import {today,isSubmitted,matchJob} from './workflow.mjs'

const mail=/[a-z0-9_+.-]+@[a-z0-9.-]+\.[a-z]{2,}/ig
export const emailIn=text=>String(text||'').match(mail)?.[0]||''
export const validEmail=s=>typeof s==='string'&&s.length<=254&&!!s&&emailIn(s)===s&&!s.includes('..')
const phonePattern=/(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/
const normalize=s=>String(s||'').trim().toLowerCase()
const brook='https://jobs.brooksource.com/jobs/job/'
// Provider crosswalk from the public listing to the employer's canonical job.
// Never use a title alone to infer which requisition should receive a résumé.
const direct={
  a1wcv000001eyypea0:{dice:'a98a9c57-ab79-4b95-951c-65653ba308eb',slug:'power-bi-developer-waukegan-illinois',number:'JN -112026-593681',title:'power bi developer'}
}
export function destination(job){
  const src=publicPosting(job.url)
  const req=normalize(job.reqId)
  const id=src?.provider==='dice'?Object.keys(direct).find(k=>direct[k].dice===src.id):req
  const entry=id&&Object.hasOwn(direct,id)&&direct[id]
  if(normalize(job.company)==='brooksource'&&entry&&entry.title===normalize(job.title)){
    const url=brook+id+'-'+entry.slug+'/'
    if((job.url===url||src?.provider==='dice')&&[id,entry.dice,''].includes(req))return {url,provider:'brooksource',number:entry.number}
  }
  if(src?.provider==='lever')return {url:src.url+'/apply',provider:'lever'}
  if(src?.provider==='greenhouse'&&src.host.startsWith('job-boards.'))return {url:src.url,provider:'greenhouse'}
  return null
}
export function packet(job,email){
  const v=job.versions?.at(-1)
  if(job.status!=='Approved'||isSubmitted(job)||!v?.approvedAt||!v.approvedBy||v.submittedAt||
    ['company','title','reqId','url','resume','coverLetter','answers'].some(k=>(job[k]??'')!==(v[k]??'')))
    throw Error('Save and approve the current version first.')
  if(!validEmail(email))throw Error('Enter a valid application email.')
  const lines=(v.resume||'').trim().split(/\r?\n/)
  const header=lines.slice(0,3).join('\n')
  const from=emailIn(header),phone=header.match(phonePattern)?.[0]
  const name=lines[0]?.trim().split(/\s+/)
  if(!from||!phone||name.length!==2||!name.every(x=>/^[\p{L}’'.-]{1,60}$/u.test(x))||
    (v.resume.match(mail)||[]).length!==1||v.resume.length<200)
    throw Error('Check the résumé header. Use a first and last name on line one, then one email and a US phone number.')
  const replace=s=>(s||'').split(from).join(email)
  const coverLetter=replace(v.coverLetter)
  if((coverLetter.match(mail)||[]).some(s=>s!==email))throw Error('Check the email in the approved cover letter.')
  const [first,last]=name.map(s=>s===s.toUpperCase()?s[0]+s.slice(1).toLowerCase():s)
  return {version:v.number,first,last,email,phone:phone.replace(/\D/g,'').slice(-10),
    company:v.company,title:v.title,resume:replace(v.resume),coverLetter,originalEmail:from}
}
export const lockedRun=j=>['running','uncertain'].includes(j?.dispatch?.state)
export function reserve(data,input,actor){
  const job=data.jobs.find(j=>j.id===input.id)
  if(!actor||!job||lockedRun(job)||input.intent!=='apply-now')throw Error('Check the existing application before trying again.')
  const target=destination(job)
  if(!target||target.url!==input.destination)throw Error('Check the application address again.')
  const docs=packet(job,input.email)
  if(input.version!==docs.version||matchJob(job,data.jobs).kind==='duplicate'||
    data.jobs.some(j=>j.id!==job.id&&destination(j)?.url===target.url&&(isSubmitted(j)||lockedRun(j))))
    throw Error('Check the version and possible duplicate applications before continuing.')
  if(job.postingInfo?.validThrough&&Date.parse(job.postingInfo.validThrough)<Date.now())throw Error('Check the posting deadline.')
  const run={id:crypto.randomUUID(),version:docs.version,by:actor,email:docs.email,at:new Date().toISOString(),state:'running',url:target.url}
  return {target,docs,run,data:{...data,applicationEmail:docs.email,jobs:data.jobs.map(j=>j===job?{...j,dispatch:run}:j)}}
}

export const reasons={
  running:'Checking the employer form. Refresh before taking any further action.',
  changed:'The employer, role or application form could not be verified. Check the original posting.',
  questions:'The form has additional required questions. Complete them on the employer’s site.',
  verification:'The site needs a personal verification step. Complete the application on the employer’s site.',
  unavailable:'The browser could not reach a usable form. You can finish on the employer’s site.',
  uncertain:'Submission was attempted, but receipt is unconfirmed. Check your inbox or applicant portal before applying again.',
  confirmed:'The employer site confirmed receipt.'
}
export function finish(data,run,outcome){
  const job=data.jobs.find(j=>j.dispatch?.id===run.id)
  if(job?.dispatch?.state!=='running'||job.versions.at(-1)?.number!==run.version||job.status!=='Approved')throw Error('Refresh to check this application.')
  const at=new Date().toISOString()
  const reason=Object.hasOwn(reasons,outcome.reason)&&outcome.reason!=='running'?outcome.reason:'uncertain'
  const state=reason==='confirmed'||reason==='uncertain'?reason:'manual'
  const dispatch={...run,state,reason,finishedAt:at,letter:!!outcome.letter}
  let next={...job,dispatch,updatedAt:at,updatedBy:run.by}
  if(state==='confirmed'){
    const submission={submittedAt:at,submittedBy:run.by,appliedOn:today()}
    const versions=[...job.versions]
    versions[versions.length-1]={...versions.at(-1),...submission,dispatch}
    next={...next,...submission,status:'Applied',versions}
  }
  return {...data,jobs:data.jobs.map(j=>j===job?next:j)}
}
