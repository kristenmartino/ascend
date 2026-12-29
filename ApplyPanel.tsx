import SupervisedPanel from './SupervisedPanel'
import {boundaryReview,reviewedPacket} from './boundary-review.mjs'
import ReleaseWindow from './ReleaseWindow'
import {canOpenPacket} from './approved-answers.mjs'
import {canReviewAgain} from './draft-review.mjs'
import AttemptRecovery from './AttemptRecovery'
import {formKey} from './release-window.mjs'
import {manualFinish} from './review-transport.mjs'
import {openAttempt,hasAttempt} from './attempt-hold.mjs'
import {safeUrl} from './workflow.mjs'
import {submissionsPaused,pauseMessage} from './submission-pause.mjs'
import {SavedAnswers} from './SavedAnswers'
import {Questions} from './Questions'
import {requiresApplicant} from './helper-access.mjs'
import {needsScreen,recoverable} from './screening.mjs'
import {FormAssist,useFormChecks} from './FormAssist'
import {reviewRow} from './daily.mjs'
import {browserPath} from './assist.mjs'
import {Packet} from './FinalView'
import {expiredHistory} from './history-check.mjs'
import {useEffect,useMemo,useRef,useState} from 'react'
import {destination,packet,emailIn,validEmail,lockedRun,reasons} from './delivery.mjs'
import s from './Workspace.module.css'

import ReviewPanel from './review/ReviewPanel'

// Mutually exclusive with legacy delivery. A failed review must never
// expose an old version's send control as a fallback.
export default function ApplyPanel(props:any){
  if(props.reviewEndpoint){
    if(props.reviewRole==='helper'||props.busy||props.dirty)return <p>Open the saved application as the applicant to review changes.</p>
    return <ReviewPanel key={props.job.id} id={props.job.id} endpoint={props.reviewEndpoint}/>
  }
  return <LegacyPanel {...props}/>
}
function LegacyPanel({practice,supervisedStatus,oneReview,reviewRole,beginReview,recoverAttempt,readPosting,job,profile,data,busy,dirty,applyNow,checkForm,move,done,save,actor}:any){
  const run=job.dispatch
  const paused=submissionsPaused(data)
  const locked=lockedRun(job)
  const direct=destination(job)
  const email=emailIn(job.resume)
  const forms=useFormChecks(data,checkForm,profile,save)
  const route=direct?null:browserPath(job)
  const priorManual=run?.state==='manual'||job.versions.some((v:any)=>v.dispatch?.state==='manual')
  const personal=priorManual&&!locked&&!direct&&(!route||route.provider==='dice')
  const listing=personal&&safeUrl(route?.url||job.url)
  const boundary=!!oneReview&&reviewRole==='applicant'&&!paused&&!dirty&&boundaryReview(job,actor,oneReview.revision)
  const check=forms.report(boundary?{...job,dispatch:undefined,attemptIds:undefined}:job)
  const screen=needsScreen(direct)
  const manual=manualFinish(direct,check)
  const [renewed,updateHistory]=useState<any>(null)
  const renewal=renewed?.source===data&&renewed.id===job.id?renewed:null
  const display=renewal?.data??data
  const row:any=useMemo(()=>{
    if(!boundary)return (route||screen)&&reviewRow(data,job,email,check)
    try{
      const saved=display.jobs.find(j=>j.id===job.id)
      if(dirty||saved?.dispatch?.id!==job.dispatch.id||JSON.stringify(saved.versions)!==JSON.stringify(job.versions))
        throw Error('Check the original version.')
      const {view,packet}=reviewedPacket(display,saved,actor,oneReview.revision)
      return reviewRow(view,packet,email,check)
    }catch{return {job,issue:'Refresh the workspace to check prior applications.',input:null,expired:expiredHistory(display)}}
  },[boundary,oneReview?.revision,data,display,job,actor,email,check,dirty])
  // Renew only when reconstructing an expired held review. A timer or
  // unrelated render must never replace the packet during a submission.
  useEffect(()=>{
    if(!boundary||!row?.expired||renewal?.failed||busy||forms.reading)return
    let active=true
    oneReview.renew().then(fresh=>{
      if(active)updateHistory({source:data,id:job.id,data:fresh})
    }).catch(()=>{
      if(active)updateHistory({source:data,id:job.id,data:display,failed:true})
    })
    return ()=>{active=false}
  },[row?.expired,boundary,data,job.id,display,renewal?.failed,busy,forms.reading])
  const [shown,rendered]=useState<any>(null)
  const [selected,select]=useState<any>(null)
  const showQuestions=screen&&(boundary||(!locked&&!hasAttempt(job)))
  const final=!dirty&&canOpenPacket(row)
  const helper=reviewRole==='helper'
  const applicantStep=(helper||job.versions.at(-1)?.approvedBy!==actor)&&check?.questions?.some(requiresApplicant)
  const target=hasAttempt(job)&&!boundary?null:screen?(row?.input?row.target:null):direct||(row?.input?row.target:null)
  const [error,warn]=useState('')
  const [sending,wait]=useState(false)
  const prior=openAttempt(job)
  const running=useRef(false)
  let docs,problem=''
  try{docs=packet(job,email)}catch(e){problem=e.message}
  async function download(kind){
    try{
      warn('')
      const {makePdf,filename}=await import('./application-pdf.mjs')
      const bytes=await makePdf(docs,kind)
      const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/pdf'}))
      const a=document.createElement('a')
      a.href=url;a.download=filename(docs,kind)
      document.body.appendChild(a);a.click();a.remove()
      setTimeout(()=>URL.revokeObjectURL(url),30000)
    }catch{warn('Check for unsupported characters or an unusually long document before exporting.')}
  }
  async function start(){
    if(!final||shown!==row||selected!==row||manual||!row?.input||paused||forms.reading||running.current||!applyNow||!docs||busy||dirty||locked||!target)return
    running.current=true;wait(true);warn('')
    try{
      const reason=await applyNow(row.input)
      if(reason)done(reason==='pending'?'Receipt saved. Workspace update pending. Do not resend.':reasons[reason]||reasons.uncertain,reason==='confirmed'?'Pipeline':'Today')
    }finally{running.current=false;wait(false)}
  }
  return <section className={s.sendPanel} aria-label="Application delivery">
    <div className={s.eyebrow}>Approved · Version {job.versions.at(-1)?.number}</div>
    <h3>{job.company} · {job.title}</h3>
    {supervisedStatus&&reviewRole==='applicant'&&paused&&data.automatedSubmissionsPaused===true&&!dirty&&
      direct?.provider==='greenhouse'&&job.versions.at(-1)?.approvedBy===actor&&job.status==='Approved'&&
      run?.id&&run.by===actor&&!run.initiatedBy&&run.version===2&&run.screenDigest===formKey&&
      job.versions.at(-1)?.reviewedForm?.digest===formKey&&job.versions.at(-1)?.number===run.version&&
      <SupervisedPanel fiveStopReview={boundary} practice={practice} key={job.id+':'+run.id+':'+run.state} check={supervisedStatus} job={job} busy={busy}/>}
    {run&&!boundary&&!locked&&!personal&&!(screen&&recoverable(job))&&run.state==='manual'&&<p className={s.caution} role="status">{reasons[run.reason||run.state]}</p>}
    {prior&&<div className={s.caution} role="status">
      <strong>Application outcome unresolved</strong>
      <p>Version {prior.version??'unknown'} · {prior.at||'Time unavailable'} · Reference {prior.id||'unavailable'}</p>
      {locked&&direct?.provider==='greenhouse'&&prior.state==='uncertain'&&prior.screenDigest===formKey&&
        (boundary?<p>The original attempt stays locked. Ascend checks all eight records automatically. Only approve if you found no receipt in MyGreenhouse or your email.</p>:<p>Check MyGreenhouse and your confirmation email for this job. A résumé upload alone does not confirm an application. Ascend cannot complete an employer verification challenge for you. Keep this application on hold while its status is unclear. Do not resend.</p>)}
      <AttemptRecovery key={prior.id} job={job} data={data} busy={busy||dirty} recover={recoverAttempt}/>
      <p>Refresh the workspace to check for a recorded receipt. A missing email does not rule out delivery.</p>
    </div>}
    {personal?<div className={s.notice}>
      <b>Check your previous attempt{route?' on Dice':''}</b>
      <p>Continue personally only if you confirm the application was never received. If it was received, record it once in Submission.</p>
      {route&&<p>{route.text}</p>}
      {!dirty&&!busy&&docs&&listing&&<a className={s.link} href={listing} target="_blank" rel="noopener noreferrer">Open the saved {route?'Dice ':''}posting</a>}
    </div>:boundary?<p>Eight prior attempts remain on file. Greenhouse may have kept an earlier résumé.</p>:locked?<p>Check for confirmation before continuing. Do not resend.</p>:target?<p>Destination · <a className={s.link} href={target.url} target="_blank" rel="noopener noreferrer">{new URL(target.url).hostname}</a></p>:
      (route||screen)&&!locked?<p>{row?.issue||route?.text}</p>:<p>Use the approved files to finish on the employer site.</p>}
    {showQuestions&&<>
      {boundary&&!row.target&&<p role="status">{row.expired&&!renewal?.failed?'Checking for prior applications…':row.issue}</p>}
      {target&&<p>{row.issue}</p>}
      <SavedAnswers forms={forms} disabled={!!forms.reading||dirty||busy||sending}/>
      <Questions {...{readPosting,row,forms}} disabled={!!forms.reading||dirty||busy||sending} inspect={()=>forms.inspect?.([row.job])}/>
      {!boundary&&beginReview&&!dirty&&canReviewAgain(job,check,actor)&&
        <button className={s.primary} disabled={busy||sending||!!forms.reading} onClick={()=>beginReview(check)}>Review answers for a new version</button>}
    </>}
    {route&&!locked&&!personal&&<FormAssist {...{job,route,check}} approved={!!docs} disabled={!!forms.reading||dirty||busy||sending}
      running={!!forms.reading} inspect={forms.inspect&&run?.state!=='manual'?()=>forms.inspect([job]):null}/>}
    <p>Application email · <strong>{email||'Missing from résumé'}</strong></p>
    {data.applicationEmail&&data.applicationEmail!==email&&<p className={s.notice}>The workspace default differs from this résumé.</p>}
    <p>To change this address, edit your materials and approve a new version.</p>
    {problem&&<p className={s.caution}>{problem}</p>}
    {docs&&<>
      <p>{docs.first} {docs.last} · {docs.phone.replace(/(\d{3})(\d{3})(\d{4})/,'($1) $2-$3')}</p>
      <div className={s.downloads}><button className={s.btn} disabled={busy||dirty} onClick={()=>download('resume')}>Résumé PDF</button>
        {docs.coverLetter&&<button className={s.btn} disabled={busy||dirty} onClick={()=>download('coverLetter')}>Cover letter PDF</button>}
        <button className={s.link} disabled={busy} onClick={()=>move('Materials')}>Review text</button></div>
    </>}
    {dirty&&<p className={s.caution}>Save your edits and reopen the role before applying.</p>}
    {error&&<p className={s.caution} role="alert">{error}</p>}
    {paused&&applyNow&&!locked&&<p className={s.notice}>{pauseMessage} You can download your files and record an application you completed on the employer’s site.</p>}
    {final&&<Packet row={row} paused={paused} onRendered={rendered} withQuestions={showQuestions}/>}
    {boundary&&oneReview&&reviewRole==='applicant'&&!paused&&target&&final&&shown===row&&!manual&&!applicantStep&&
      !forms.reading&&job.versions.at(-1)?.approvedBy===actor&&<ReleaseWindow row={row} action={oneReview.action} busy={busy} done={done}/>}
    {applicantStep&&<p className={s.caution}>Only the applicant can complete this step.</p>}
    {reviewRole!=='member'&&!applicantStep&&target&&final&&!manual&&!locked&&!paused&&applyNow&&<div className={s.posting}>
      <b>Submit this application</b>
      <p>Approved by {job.versions.at(-1)?.approvedBy}. {actor} will start delivery using the applicant’s details above.</p>
      <label><input type="checkbox" disabled={shown!==row||busy||sending} checked={selected===row} onChange={e=>select(e.target.checked?row:null)}/>I reviewed this version and authorize one submission to {job.company}.</label>
      <button className={s.primary} onClick={start} disabled={shown!==row||selected!==row||!!forms.reading||busy||dirty||!docs||!validEmail(email)||sending}>{sending?'Applying…':helper?'Submit once for applicant':'Apply now'}</button>
    </div>}
    <div className={s.downloads}>
      {!personal&&!locked&&!route&&!screen&&!target&&/^https?:\/\//i.test(job.url)&&<a className={s.link} target="_blank" rel="noopener noreferrer" href={job.url}>Open posting</a>}
      {!locked&&<button className={s.link} disabled={busy} onClick={()=>move('Submission')}>Already applied? Mark as Applied</button>}
    </div>
  </section>
}
