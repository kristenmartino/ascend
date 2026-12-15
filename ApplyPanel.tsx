import {today} from './workflow.mjs'
import {SavedAnswers} from './SavedAnswers'
import {Questions} from './Questions'
import {needsScreen,recoverable} from './screening.mjs'
import {FormAssist,useFormChecks} from './FormAssist'
import {reviewRow} from './daily.mjs'
import {browserPath} from './assist.mjs'
import {useRef,useState} from 'react'
import {destination,packet,emailIn,validEmail,lockedRun,reasons} from './delivery.mjs'
import s from './Workspace.module.css'

export default function ApplyPanel({readPosting,job,profile,data,busy,dirty,applyNow,checkForm,move,done,save,actor}:any){
  const run=job.dispatch
  const locked=lockedRun(job)
  const direct=destination(job)
  const [email,change]=useState(()=>(locked&&run?.email)||data.applicationEmail||emailIn(profile?.contact)||emailIn(job.resume))
  const forms=useFormChecks(data,checkForm,profile,save)
  const route=direct?null:browserPath(job)
  const check=forms.report(job)
  const screen=needsScreen(direct)
  const row=(route||screen)&&reviewRow(data,job,email,check,true)
  const target=screen?(row?.input?row.target:null):direct||(row?.input?row.target:null)
  const [error,warn]=useState('')
  const [sending,wait]=useState(false)
  const [decision,choose]=useState('unresolved')
  const [date,setDate]=useState(today())
  const retry=run?.state==='undelivered'
  const running=useRef(false)
  let docs,problem=''
  try{docs=packet(job,email)}catch(e){problem=e.message}
  const oldEnough=run&&Date.now()-Date.parse(run.at)>120000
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
    if(forms.reading||running.current||!applyNow||!docs||busy||dirty||locked||!target)return
    running.current=true;wait(true);warn('')
    try{
      const input=row?.input||{id:job.id,version:docs.version,email:docs.email,destination:target.url,intent:'apply-now'}
      const reason=await applyNow(retry?{...input,retryRunId:run.id,decisionId:run.decisionId}:input)
      if(reason)done(reasons[reason]||reasons.uncertain,reason==='confirmed'?'Pipeline':'Today')
    }finally{running.current=false;wait(false)}
  }
  async function resolve(){
    if(!locked||!oldEnough||!applyNow||busy||dirty)return
    const result=await applyNow({intent:'resolve-attempt',id:job.id,runId:run.id,version:run.version,decision,appliedOn:date})
    if(result)done(reasons[result]||'Decision recorded. No new application was sent.',['received','confirmed'].includes(result)?'Pipeline':'Today')
  }
  return <section className={s.sendPanel} aria-label="Application delivery">
    <div className={s.eyebrow}>Approved · Version {job.versions.at(-1)?.number}</div>
    <h3>{job.company} · {job.title}</h3>
    {run&&!(screen&&recoverable(job))&&['manual','uncertain','running'].includes(run.state)&&<p className={s.caution} role="status">{run.state==='running'&&oldEnough?reasons.uncertain:reasons[run.reason||run.state]}</p>}
    {locked&&applyNow&&<button className={s.btn} disabled={busy||dirty} onClick={async()=>{
      const result=await applyNow({intent:'sync-receipt',id:job.id,runId:run.id})
      if(result)done(reasons[result]||reasons.uncertain,result==='confirmed'?'Pipeline':'Today')
    }}>Sync receipt</button>}
    {locked&&oldEnough&&applyNow&&<>
      <p>Attempt {run.id} · Version {run.version} · {new Date(run.at).toLocaleString()}</p>
      <label>Delivery outcome<select value={decision} onChange={e=>choose(e.target.value)}>
        <option value="unresolved">Unresolved — keep on hold</option>
        <option value="received">I verified receipt of this version in the portal or with the employer</option>
        <option value="undelivered">The employer or portal verified non-delivery</option>
      </select></label>
      {decision==='received'&&<label>Application date<input type="date" max={today()} value={date} onChange={e=>setDate(e.target.value)}/></label>}
      <p>A missing email is inconclusive. Recording this decision sends nothing.</p>
      <button className={s.btn} disabled={busy||dirty} onClick={resolve}>Record delivery decision</button>
    </>}
    {retry&&<p>Non-delivery verified for attempt {run.id}. Review version {job.versions.at(-1)?.number} before authorizing a new send.</p>}
    {target?<p>Destination · <a className={s.link} href={target.url} target="_blank" rel="noopener noreferrer">{new URL(target.url).hostname}</a></p>:
      (route||screen)&&!locked?<p>{row?.issue||route?.text}</p>:<p>Use the approved files to finish on the employer site.</p>}
    {screen&&!locked&&(!run||run.state!=='manual'||recoverable(job))&&<>
      {target&&<p>{row.issue}</p>}
      <SavedAnswers forms={forms} disabled={!!forms.reading||dirty||busy||sending}/>
      <Questions {...{readPosting,row,forms}} disabled={!!forms.reading||dirty||busy||sending} inspect={()=>forms.inspect?.([job])}/>
    </>}
    {route&&!locked&&<FormAssist {...{job,route,check}} approved={!!docs} disabled={!!forms.reading||dirty||busy||sending}
      running={!!forms.reading} inspect={forms.inspect&&run?.state!=='manual'?()=>forms.inspect([job]):null}/>}
    <label>Application email<input type="email" value={email} disabled={busy||locked} onChange={e=>change(e.target.value.trim())}/></label>
    {problem&&<p className={s.caution}>{problem}</p>}
    {docs&&<>
      <p>{docs.first} {docs.last} · {docs.phone.replace(/(\d{3})(\d{3})(\d{4})/,'($1) $2-$3')}</p>
      {docs.originalEmail!==email&&<p className={s.notice}>The application copies will use {email} in place of {docs.originalEmail}. The approved originals stay in Versions.</p>}
      <div className={s.downloads}><button className={s.btn} disabled={busy} onClick={()=>download('resume')}>Résumé PDF</button>
        {docs.coverLetter&&<button className={s.btn} disabled={busy} onClick={()=>download('coverLetter')}>Cover letter PDF</button>}
        <button className={s.link} disabled={busy} onClick={()=>move('Materials')}>Review text</button></div>
    </>}
    {dirty&&<p className={s.caution}>Save your edits and reopen the role before applying.</p>}
    {error&&<p className={s.caution} role="alert">{error}</p>}
    {target&&!locked&&<div className={s.posting}>
      <b>Submit this application</b>
      <p>Apply now authorizes one submission to {job.company}. Ascend opens a browser on its server and sends your contact details, any confirmed answers and résumé{target.letter?' and approved letter':target.provider==='greenhouse'&&job.coverLetter?' plus the approved letter if the form accepts it':''}. It remembers this email for future applications.</p>
      <p>Extra required questions or personal verification can require a manual finish.</p>
      {applyNow?<button className={s.primary} onClick={start} disabled={!!forms.reading||busy||dirty||!docs||!validEmail(email)||sending}>{sending?'Applying…':retry?'Authorize one new send':'Apply now'}</button>:<p>Sign in to the shared workspace to apply.</p>}
      {sending&&<p role="status">Waiting for the employer’s confirmation. Keep this window open.</p>}
    </div>}
    <div style={locked?{display:"none"}:undefined} className={s.downloads}>
      {!route&&!screen&&!target&&/^https?:\/\//i.test(job.url)&&<a className={s.link} target="_blank" rel="noopener noreferrer" href={job.url}>Open posting</a>}
      <button className={s.link} disabled={busy} onClick={()=>move('Submission')}>Already applied? Record submission</button>
    </div>
  </section>
}
