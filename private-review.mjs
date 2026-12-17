import {readReview,saveReview} from './private-review-store.mjs'
import {validDraft,formIssue,parsePreview} from './question-review.mjs'
import {destination,packet,emailIn} from './delivery.mjs'

const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const requireCurrent=ok=>{if(!ok)throw Error('Reopen the current application and check it again.')}
const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))),v=>v.toString(16).padStart(2,'0')).join('')
export const reviewEmail=(data,job)=>data.applicationEmail||emailIn(job.resume)

// A review is a personal record tied to exact files, never a submission permission.
async function attachmentProof(job,email,letter){
  const docs=packet(job,email)
  const {makePdf}=await import('./application-pdf.mjs')
  return Promise.all((letter?['resume','coverLetter']:['resume']).map(async kind=>{
    const bytes=await makePdf(docs,kind)
    const digest=await crypto.subtle.digest('SHA-256',bytes)
    return {kind,sha256:Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join(''),size:bytes.byteLength}
  }))
}

export async function privateReview({config,auth,snapshot,scan,latest,active,request=fetch},jobId,version,action,change){
  const owner=auth.user.id
  // Freeze the revision inspected by check-form. Never refresh it to retry a write.
  const screenRevision=snapshot.revision
  requireCurrent(Number.isSafeInteger(screenRevision)&&screenRevision>=0&&screenRevision<=2147483647)
  const job=snapshot.data.jobs.find(j=>j.id===jobId)
  const v=job?.versions?.at(-1)
  const target=job&&destination(job)
  requireCurrent(active()&&v?.number===version&&job.status==='Approved'&&['greenhouse','lever'].includes(target?.provider))
  const email=reviewEmail(snapshot.data,job)
  const check=async()=>{
    requireCurrent(active())
    const row=await latest()
    requireCurrent(active()&&snapshot.revision===screenRevision&&row.revision===screenRevision&&equal(row.data.jobs.find(j=>j.id===jobId),job)&&reviewEmail(row.data,job)===email)
  }
  const report=await scan()
  await check()
  const view=parsePreview(report)
  if(view.kind!=='other'){
    const partial=target.provider==='lever'&&view.kind==='partial'
    return {report:partial?report:{reason:'questions'},answers:null,revision:0}
  }
  if(formIssue(job,report))return {report,answers:null,revision:0}
  requireCurrent(typeof report.letter==='boolean'&&(!report.letter||(target.provider==='greenhouse'&&job.coverLetter)))
  const materialDigest=await hash([target,v,job.location,job.country,email,report.letter])
  const binding={jobId,version,digest:report.digest,materialDigest}
  const scoped=(url,init)=>{requireCurrent(active());return request(url,init)}
  const args=[{...config,owner,screenRevision},auth,binding]
  let row=await readReview(...args,scoped)
  requireCurrent(active())
  // Keep saved answers available across unrelated shared edits. Reconfirm the
  // personal marker after any shared revision, including on a fresh sign-in.
  const seal=async (revision,answers,files)=>hash(['review-v2',owner,binding,screenRevision,revision,answers,files])
  if(action!=='read'){
    requireCurrent(['save','confirm','approve'].includes(action)&&change?.digest===report.digest&&
      change.revision===row.revision&&validDraft(job,report,change.answers,action!=='save'))
    if(action!=='save')requireCurrent(row.revision>0&&equal(change.answers,row.answers))
    if(action==='save'||action==='approve'){
      const update={revision:row.revision,answers:change.answers}
      if(action==='approve'){
        const files=await attachmentProof(job,email,report.letter)
        requireCurrent(equal(files,change.files))
        update.approval={digest:await seal(row.revision,row.answers,files),at:Date.now()}
      }
      await check()
      requireCurrent(!formIssue(job,report)&&(action!=='approve'||change.until>Date.now()))
      row=await saveReview(...args,update,scoped)
      requireCurrent(equal(row.answers,change.answers)&&row.revision===change.revision+1&&equal(row.approval,update.approval))
    }
  }
  if(row.answers!==null)requireCurrent(validDraft(job,report,row.answers,!!row.approval))
  let reviewedAt
  if(row.approval){
    const files=await attachmentProof(job,email,report.letter)
    if(row.approval.digest===await seal(row.revision-1,row.answers,files))reviewedAt=row.approval.at
    else requireCurrent(action!=='approve')
  }
  await check()
  return {report,answers:row.answers,revision:row.revision,reviewedAt}
}
