import {manualFinish,twoStepReview} from './review-transport.mjs'
import {orderedCandidates} from './job-links.mjs'
import {submissionsPaused,pauseMessage} from './submission-pause.mjs'
import ApplicationChat from './ApplicationChat'
import ReviewAI from './ReviewAI'
import {SavedAnswers,SaveAnswers} from './SavedAnswers'
import c from './ReviewTools.module.css'
import {Questions} from './Questions'
import FinalView from './FinalView'
import {recoverable} from './screening.mjs'
import {FormAssist,useFormChecks} from './FormAssist'
import {browserPath} from './assist.mjs'
import {useEffect,useMemo,useRef,useState} from 'react'
import {candidates,prepareDay,reviewRow,dailyCount,hasDraft,batchLimit} from './daily.mjs'
import {emailIn,validEmail,reasons,lockedRun} from './delivery.mjs'
import {checkProfile} from './tailor.mjs'
import {isSubmitted,weekCount} from './workflow.mjs'
import {descriptionKind} from './posting.mjs'
import PostingRecovery from './PostingRecovery'
import s from './Workspace.module.css'
import q from './DailyQueue.module.css'

const applicationAddress=(data,profile,job?)=>emailIn(job?.resume)||data.applicationEmail||emailIn(profile?.contact)
const receipt=(job)=>job.dispatch?.state==='confirmed'?'Receipt confirmed':isSubmitted(job)?'Submitted':
  job.dispatch?.state==='uncertain'?'Check receipt':job.dispatch?.state==='running'?'In progress':
  job.dispatch?.state==='manual'?'Finish manually':''
const sendLabel=(row)=>row.job.status==='Approved'?'Apply now':'Approve & apply'

function Destination({row}:any){
  if(!row.target)return null
  return <a className={s.link} href={row.target.url} target="_blank" rel="noopener noreferrer">{new URL(row.target.url).hostname} ↗</a>
}
function Copies({row}:any){
  const {docs,target}=row
  if(!docs)return null
  return <span>{docs.first} {docs.last} · {docs.phone} · {docs.email} · Résumé{target.letter?' + cover letter':target.provider==='greenhouse'&&docs.coverLetter?' + letter if accepted':''}</span>
}
export function SingleDelivery({job,data,profile,applyNow,busy,done}:any){
  const email=applicationAddress(data,profile,job)
  const row=useMemo(()=>reviewRow(data,job,email),[data,job,email])
  const active=useRef(false)
  if(submissionsPaused(data))return null
  if(row.screen&&job.status!=='Approved')return <p className={s.notice}>Save changes, then check the live employer questions in Review before applying.</p>
  if(job.status==='Approved'||!row.input)return null
  async function start(){
    if(busy||active.current)return
    active.current=true
    try{
      const result=await applyNow(row.input)
      if(result)done(reasons[result]||reasons.uncertain,result==='confirmed'?'Pipeline':'Review')
    }finally{active.current=false}
  }
  return <div className={q.single}>
    <b>Send version {row.version} to {job.company}</b> · <Destination row={row}/>
    <p><Copies row={row}/></p>
    <p>This starts one employer submission and remembers this email for future applications. Additional questions may need your input. Keep this tab open.</p>
    <button className={s.primary} disabled={busy} onClick={start}>{sendLabel(row)}</button>
  </div>
}

function ReviewItem({threads,setThreads,setProfile,readPosting,row,checked,toggle,paused,disabled,open,note,step,forms,inspect}:any){
  const {job,docs,version}=row
  const manual=manualFinish(row.target,row.check)
  const status=row.screen&&recoverable(job)?'':receipt(job)
  const issue=step?.error||reasons[step?.state]||(!isSubmitted(job)&&(status?reasons[job.dispatch?.reason]:row.issue))
  const screening=!!row.screen&&!!version&&!status
  const reading=forms.reading===job.id
  const resumeReview=screening&&row.input?.screen&&row.target.provider==='greenhouse'&&
    row.check.confirmed&&row.check.letter===false&&!row.check.liveTitle&&!job.dispatch
  const checkable=(screening||!!row.route?.scan)&&!row.check
  const pending=row.check?.reason
  const label=reading?'Checking…':step?.state==='running'?'Applying…':status||(manual?'Manual finish required':row.input?(paused?'Paused':'Ready'):
    !version?'Needs materials':screening?(row.check?.liveTitle?'Verify job':row.check?.blocked?'Finish on site':pending?'Recheck':row.check?.questions?.length?(Object.keys(row.check.origins||{}).length?'Review answers':'Answers needed'):!row.check?'Check questions':'Review draft'):pending==='consent'?'Review consent':pending==='login'?'Sign in':
    ['verification','questions','assessment','steps'].includes(pending)?'Your input':
    pending?'On site':row.target?'Review draft':row.route?.label||'On site')
  const caution=!!row.checks.length||!!note
  return <article className={q.item} data-selected={checked}>
    <div className={q.itemHead}>
      <input type="checkbox" checked={checked} disabled={manual||twoStepReview(row.check)||paused||disabled||!row.input}
        aria-label={'Select '+job.company+' · '+job.title} onChange={toggle}/>
      <div className={q.name}><b>{job.title}</b><span>{job.company}{version?' · v'+version:''} · {descriptionKind(job)==='full'?'Full posting':'Check posting'}</span></div>
      <span className={q.pill} data-kind={checkable?'check':''} data-good={!manual&&!paused&&!!row.input||isSubmitted(job)}>{label}</span>
      <button className={s.link} disabled={disabled} onClick={()=>open(job)}>{isSubmitted(job)?'View Application':job.status==='Approved'?'Review Application':'Edit Draft'}</button>
    </div>
    <div className={q.itemBody}>
      {issue&&<p className={isSubmitted(job)?q.good:q.warn}>{issue}</p>}
      {note&&!isSubmitted(job)&&!row.input&&<p>{note}</p>}
      {row.input&&<div className={q.meta}><Destination row={row}/><span>{row.target.letter?'Résumé + cover letter':!resumeReview&&row.target.provider==='greenhouse'&&docs.coverLetter?'Résumé + letter if accepted':'Résumé only'}</span></div>}
      {!isSubmitted(job)&&!lockedRun(job)&&job.status!=='Closed'&&(job.resume||job.coverLetter)&&
        <ApplicationChat {...{job,threads,setThreads,setProfile,readPosting,disabled}} profile={forms.profile} check={row.check}
          stage onUse={patch=>open(job,patch)}/>}
      {screening&&<Questions {...{readPosting,row,forms,disabled}} inspect={()=>inspect([job])}/>}
      {resumeReview&&!reading&&!disabled&&<FinalView row={row} paused={paused}/>}
      {row.route&&!status&&<FormAssist job={job} route={row.route} check={row.check} eligible={!!row.input}
        inspect={forms.inspect?()=>inspect([job]):null} disabled={disabled} running={reading}/>}
      {caution&&!isSubmitted(job)&&row.checks.length>0&&<div className={q.warn}>{row.checks.map((c,i)=><p key={i}>{c}</p>)}</div>}
      {(job.resume||job.coverLetter||job.answers)&&<details>
        <summary>Review materials{job.tailoring?.family?' · '+job.tailoring.family:''}</summary>
        {docs&&<p><Copies row={row}/></p>}
        {Object.entries({resume:'Résumé',coverLetter:'Cover letter',answers:'Saved answers'}).map(([field,label])=>job[field]&&<div key={field}>
          <b>{label}{field==='answers'||field==='coverLetter'&&!row.target?.letter&&row.target?.provider!=='greenhouse'?' · for manual use':''}</b>
          <div className={q.paper}>{docs?.[field]||job[field]}</div>
          {!isSubmitted(job)&&!lockedRun(job)&&job.status!=='Closed'&&
            <ReviewAI {...{readPosting,job,field,label,disabled}} value={job[field]} profile={forms.profile} stage
              onUse={text=>open(job,{[field]:text})}/>}
        </div>)}
      </details>}
    </div>
  </article>
}

export default function DailyQueue({linkIds,threads,setThreads,data,actor,profile,setProfile,day,open,save,readPosting,applySelected,checkForm,busy,prepare}:any){
  const paused=submissionsPaused(data)
  const pool=useMemo(()=>candidates(data),[data])
  const pace=dailyCount(data,day)
  const batch=data.dailyBatch?.date===day?data.dailyBatch:null
  const [size,resize]=useState(String(Math.min(pool.length,pace)))
  const [custom,choose]=useState<string[]|null>(null)
  const [edit,configure]=useState(!batch)
  const picker=useRef<HTMLDetailsElement>(null)
  const [byFit,sortFit]=useState(false)
  useEffect(()=>{
    if(!linkIds?.length)return
    choose(linkIds);resize(String(linkIds.length));configure(true);sortFit(true)
    const frame=requestAnimationFrame(()=>{
      if(picker.current)picker.current.open=true
      picker.current?.scrollIntoView({block:'nearest'})
    })
    return ()=>cancelAnimationFrame(frame)
  },[linkIds])
  const [address,changeAddress]=useState<string|null>(null)
  const [selected,select]=useState<string[]>([])
  const [progress,report]=useState('')
  const [note,tell]=useState('')
  const [error,warn]=useState('')
  const [sending,setSending]=useState(false)
  const [steps,update]=useState<any>({})
  const [stopping,setStopping]=useState(false)
  const cancel=useRef<AbortController|null>(null)
  const stop=useRef(false)
  const running=useRef(false)
  const forms=useFormChecks(data,checkForm,profile,save)
  const working=!!progress||sending||busy||!!forms.reading
  const limit=Math.min(batchLimit,pool.length)
  const ordered=useMemo(()=>orderedCandidates(pool,byFit),[pool,byFit])
  const picked=custom??ordered.slice(0,Math.max(0,Math.min(Number(size)||0,limit))).map(r=>r.job.id)
  const needsProfile=pool.some(x=>picked.includes(x.job.id)&&!hasDraft(x.job)&&x.job.status!=='Approved')
  const jobs=useMemo(()=>{
    if(batch){
      const index=new Map(data.jobs.map(j=>[j.id,j]))
      return batch.ids.map(id=>index.get(id)).filter(Boolean)
    }
    return pool.filter(c=>hasDraft(c.job)).slice(0,batchLimit).map(c=>c.job)
  },[batch,data,pool])
  const email=address??applicationAddress(data,profile,jobs.find(j=>j.resume))
  const checked=jobs.map(j=>forms.report(j))
  const reportKey=JSON.stringify(checked)
  const rows=useMemo(()=>jobs.map((j,i)=>reviewRow(data,j,email,checked[i])),[jobs,email,data,reportKey])
  const scans=rows.filter(r=>(r.route?.scan||r.screen)&&r.version&&(!receipt(r.job)||r.screen&&recoverable(r.job))&&(!r.check||r.check.reason==='expired'))
  const retryChecks=scans.filter(r=>r.screen&&recoverable(r.job))
  const draftable=rows.filter(r=>r.screen&&r.check?.screen&&!r.check.reason&&!r.check.liveTitle&&!r.check.confirmed&&r.check.questions?.length&&(!receipt(r.job)||recoverable(r.job)))
  const saveable=rows.filter(r=>r.screen&&r.check?.screen&&!r.check.reason&&!r.check.liveTitle&&r.check.questions?.length&&(!receipt(r.job)||recoverable(r.job)))
  const toAnswer=draftable.filter(r=>!r.check.blocked)
  const onSite=draftable.filter(r=>r.check.blocked)
  const hold=rows.filter(r=>r.check?.liveTitle)
  const suggestions=draftable.reduce((total,r)=>total+Object.keys(r.check.origins||{}).length,0)
  const personal=rows.filter(r=>!r.input&&!receipt(r.job)&&!!r.route&&!scans.includes(r)&&!r.target&&r.version)
  async function inspect(jobs){
    if(working||running.current||!forms.inspect)return
    running.current=true
    prepare(true);warn('');tell('')
    const ids=new Set(jobs.map(j=>j.id))
    select(old=>old.filter(sig=>rows.some(r=>r.signature===sig&&!ids.has(r.job.id))))
    try{await forms.inspect(jobs)}
    finally{prepare(false);running.current=false}
  }
  const ready=rows.filter(r=>r.input&&!twoStepReview(r.check)&&!manualFinish(r.target,r.check))
  useEffect(()=>{
    select(old=>{
      const keep=old.filter(sig=>rows.some(r=>r.input&&r.signature===sig))
      return old.length===keep.length?old:keep
    })
  },[rows])
  const chosen=ready.filter(r=>selected.includes(r.signature))
  const finished=jobs.filter(isSubmitted).length
  const notices=new Map((batch?.notes||[]).map(n=>[n.id,n.text]))
  useEffect(()=>()=>{cancel.current?.abort();stop.current=true},[])
  useEffect(()=>{
    if(!sending&&!progress)return
    const warnLeave=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',warnLeave)
    return ()=>window.removeEventListener('beforeunload',warnLeave)
  },[sending,progress])
  useEffect(()=>{if(!sending){select([]);update({})}},[data,profile])
  function togglePick(id){
    const ids=picked.includes(id)?picked.filter(x=>x!==id):[...picked,id]
    choose(ids);resize(String(ids.length))
  }
  async function connect(file){
    if(!file)return
    warn('')
    try{
      if(file.size>1000000)throw Error('Choose a profile smaller than 1 MB.')
      const connected=checkProfile(JSON.parse(await file.text()))
      setProfile(connected)
      if(draftable.length&&forms.inspect){
        prepare(true)
        try{await forms.inspect(draftable.map(r=>r.job),true,connected)}
        finally{prepare(false)}
      }
    }catch{warn('Choose a valid Ascend-Profile.json file.')}
  }
  async function build(){
    if(working||running.current||!picked.length||picked.length>limit)return
    running.current=true
    const controller=new AbortController()
    cancel.current=controller
    prepare(true);warn('');tell('');select([]);update({});report('Preparing your queue…')
    try{
      const next=await prepareDay(data,picked,profile,actor,{date:day,readPosting,signal:controller.signal,
        progress:(index,job)=>report((index+1)+' of '+picked.length+' · '+job.company)})
      cancel.current=null
      report('Saving drafts…')
      if(await save(next)){
        configure(false);choose(null)
        tell(next.dailyBatch.created+' new drafts saved. Existing materials were preserved. Nothing was sent.')
      }
    }catch(e){if(controller.signal.aborted)tell('Preparation cancelled. No changes saved.');else warn(e.message)}
    finally{report('');cancel.current=null;running.current=false;prepare(false)}
  }
  async function send(){
    if(paused||working||running.current||!applySelected||!chosen.length)return
    running.current=true;stop.current=false;setStopping(false)
    setSending(true);warn('');tell('');update({});select([])
    let confirmed=0,attempted=0
    try{
      const ok=await applySelected(chosen,{stop:()=>stop.current,onStep:(id,state,error)=>{
        if(state==='running')attempted++
        if(state==='confirmed')confirmed++
        update(prev=>({...prev,[id]:{state,error}}))
        tell('Processing '+attempted+' of '+chosen.length+' · '+confirmed+' confirmed')
      }})
      if(ok)tell(confirmed+' confirmed · '+(attempted-confirmed)+' need attention · '+(chosen.length-attempted)+' not started.')
      else warn('Delivery paused. Refresh the workspace to check results before continuing.')
    }catch{warn('Delivery paused. Check the latest results before continuing.')}
    finally{setSending(false);running.current=false}
  }
  return <section className={q.queue} aria-label="Daily applications">
    <div className={q.top}>
      <div><div className={s.eyebrow}>Daily applications</div>
        <h2>{batch?jobs.length+' in today’s set':pace?'Prepare today’s applications':'Choose a set for today'}</h2>
        <p>{weekCount(data.jobs,day)} submitted this week · Goal {data.goal.min}–{data.goal.max} · {pace?pace+' suggested today':'Optional today'}</p></div>
      {batch&&<button className={s.btn} disabled={working} onClick={()=>{configure(!edit);select([])}}>{edit?'Close setup':'Change set'}</button>}
    </div>
    {edit&&<div className={q.setup}>
      <div className={q.inputs}>
        <label>Daily count<input type="number" value={size} min="0" max={limit} step="1" disabled={working}
          onChange={e=>{resize(e.target.value);choose(null)}}/></label>
        <div>{profile?<><b>{profile.name}</b><p>{profile.items.length} examples · <button disabled={working} className={s.link} onClick={()=>setProfile(null)}>Disconnect profile</button></p></>:
          <label>Career profile · stays in this tab<input type="file" accept=".json" disabled={working} onChange={e=>{void connect(e.target.files?.[0]);e.target.value=''}}/></label>}</div>
        <button className={s.primary} disabled={working||!picked.length||!Number.isInteger(Number(size))||Number(size)>limit||Number(size)<1||needsProfile&&!profile}
          onClick={build}>{progress?'Preparing…':'Prepare '+picked.length+(picked.length===1?' application':' applications')}</button>
      </div>
      <details className={q.picker} ref={picker}>
        <summary>Choose roles · {picked.length} of {pool.length} selected</summary>
        <div className={q.line}>
          <p>{byFit?'Showing highest scores first.':'Suggested order favors drafts, priority and supported forms.'} Changing the daily count selects the first jobs in this order.</p>
          <button className={s.link} onClick={()=>sortFit(!byFit)}>{byFit?'Suggested order':'Highest score first'}</button>
        </div>
        {batch&&<p>Preparing a new set replaces today’s selection. Existing drafts stay saved.</p>}
        <div className={q.options}>{ordered.map(({job,score,target})=><label key={job.id}>
          <input type="checkbox" disabled={working||!picked.includes(job.id)&&picked.length>=batchLimit} checked={picked.includes(job.id)} onChange={()=>togglePick(job.id)}/>
          <span><b>{job.company}</b> · {job.title}<small>{job.priority?job.priority+' · ':''}{score==null?'No score':(job.autoFit?'Auto fit ':'Score ')+score.toFixed(1)} · {hasDraft(job)?'Keep version':'New draft'} · {target?'Browser supported':browserPath(job)?.label||'On site'}</small></span>
        </label>)}</div>
      </details>
      {Number(size)>limit&&<p className={q.warn}>Choose up to {limit} available roles.</p>}
      <p>{needsProfile&&!profile?'Choose Ascend-Profile.json to draft new materials. ':''}Ascend checks supported postings and uses your profile to draft a résumé and cover letter for each new role. Drafts are saved to the shared workspace. Existing materials stay intact. Nothing goes to employers.</p>
      {progress&&<div className={q.line}><span role="status">{progress}</span>{cancel.current&&<button className={s.link} onClick={()=>cancel.current?.abort()}>Cancel preparation</button>}</div>}
    </div>}
    <PostingRecovery {...{data,actor,readPosting,save}} busy={working}/>
    {!pool.length&&!rows.length&&<p className={q.message}>Add a role or import a shortlist to prepare applications.</p>}
    {error&&<p className={q.warn} role="alert">{error}</p>}
    {note&&<div className={q.message} role="status">{note}</div>}
    <SavedAnswers forms={forms} disabled={working}/>
    {!!rows.length&&<>
      <div className={q.line}>
        <div><h3>{batch?(paused?'Review applications':'Review & send'):'Saved applications'}</h3><p>{ready.length} ready{scans.length>0?' · '+scans.length+' to check':''}{personal.length>0?' · '+personal.length+' on site':''}{rows.length-ready.length-finished-scans.length-personal.length>0?' · '+(rows.length-ready.length-finished-scans.length-personal.length)+' to review':''} · {finished} submitted</p></div>
        <label>Application email<input type="email" value={email} maxLength={254} disabled={working} onChange={e=>{select([]);changeAddress(e.target.value.trim())}}/></label>
      </div>
      {forms.inspect&&!edit&&(scans.some(r=>r.screen)||draftable.length>0)&&<div className={q.assistant}>
        <div><b>Answer drafts</b>
          <p>{profile?'Using your career profile and saved materials.':'Using saved résumés. Add a career profile for more examples and job-specific answers.'} Check each suggestion. Pay, work eligibility and personal decisions stay yours.</p>
          {!!draftable.length&&<p role="status">{suggestions} suggestions · {toAnswer.length} to answer here · {onSite.length} to finish on site · {hold.length} to verify</p>}
        </div>
        {profile?<button disabled={working} className={s.link} onClick={()=>setProfile(null)}>Disconnect profile</button>:
          <label>Answer profile · stays in this tab<input type="file" accept=".json" disabled={working} onChange={e=>{void connect(e.target.files?.[0]);e.target.value=''}}/></label>}
      </div>}
      {forms.inspect&&(scans.length>0||forms.reading)&&<div className={q.scan}>
        {forms.reading?<><p role="status">Checking questions and drafting answers for {jobs.find(j=>j.id===forms.reading)?.company}… Nothing is being sent to the employer.</p>
          <button className={s.btn} onClick={forms.cancel}>Stop checks</button></>:
          <><p>Checking reads public forms and drafts answers in this tab. Open Review questions, fill any gaps and confirm your answers. Save answers before leaving Review to reuse them.</p>
          {retryChecks.length>0&&<button className={s.primary} disabled={working} onClick={()=>inspect(retryChecks.map(r=>r.job))}>Check {retryChecks.length} stopped {retryChecks.length===1?'application':'applications'}</button>}
              {retryChecks.length!==scans.length&&<button className={s.btn} disabled={working} onClick={()=>inspect(scans.map(r=>r.job))}>Check {scans.length} {scans.length===1?'form':'forms'}</button>}</>}
      </div>}
      {saveable.length>1&&<div className={c.batch}><SaveAnswers batch rows={saveable} forms={forms} disabled={working}/></div>}
      <div className={q.cards}>{rows.map(row=><ReviewItem key={row.job.id} {...{threads,setThreads,setProfile,readPosting,row,open,forms,inspect,paused}} step={steps[row.job.id]} note={notices.get(row.job.id)}
        disabled={working||!applySelected} checked={!paused&&!!row.input&&selected.includes(row.signature)}
        toggle={()=>select(v=>v.includes(row.signature)?v.filter(x=>x!==row.signature):[...v,row.signature])}/>)}</div>
      <div className={q.send}>
        {paused&&!sending?<p>{pauseMessage} You can still save answers and approve materials.</p>:applySelected?<><div className={q.line}>
          <label><input type="checkbox" checked={!!ready.length&&chosen.length===ready.length} disabled={!ready.length||working}
            onChange={e=>select(e.target.checked?ready.map(r=>r.signature):[])}/> Select all ready ({ready.length})</label>
          {sending?<button className={s.btn} disabled={stopping} onClick={()=>{stop.current=true;setStopping(true)}}>{stopping?'Stopping after this role…':'Stop after this role'}</button>:
            <button className={s.primary} disabled={!chosen.length||working||!validEmail(email)} onClick={send}>
              {chosen.length===1?sendLabel(chosen[0]):'Approve & apply to '+chosen.length}</button>}
        </div>
        {chosen.length>0&&<div className={q.manifest}>{chosen.map(r=><p key={r.job.id}><b>{r.job.company}</b> · {r.job.title} · v{r.version} · <Destination row={r}/><br/><Copies row={r}/>{r.check?.questions?.length>0&&<span> · {r.check.questions.length} confirmed answers</span>}</p>)}</div>}
        <p>{sending?'Keep this tab open. Each employer is processed once, in order.':'This sends your contact details, confirmed answers and files to the selected employers and saves this email for future applications. Keep this tab open. Extra questions or verification may require a manual finish.'}</p></>:<p>Sign in to enable browser delivery.</p>}
      </div>
    </>}
  </section>
}
