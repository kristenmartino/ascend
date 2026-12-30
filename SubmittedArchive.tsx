import {useMemo,useState,useEffect} from 'react'
import {archiveRows,findSubmissions} from './archive.mjs'
import {advice} from './mail/issues.mjs'
import {timeline,kinds} from './mail/timeline.mjs'
import {orderRows} from './table-order.mjs'
import s from './CareerHub.module.css'
// Keep the reader and reducer out of builds unless manual checks are enabled.
const manual=process.env.NEXT_PUBLIC_ASCEND_WORKDAY_MANUAL==='1'
  ? require('./workday/ManualPanel') : null

const fields={Company:x=>x.company,Role:x=>x.title,Applied:x=>x.applied,'Applied by':x=>x.appliedBy,Source:x=>x.source,Answers:x=>x.availability}
function Match({row,query}:any){
  if(!query.trim()||!row.response)return null
  const text=row.response.replace(/\s+/g,' '),lower=text.toLowerCase()
  const term=query.toLowerCase().trim().split(/\s+/).sort((a,b)=>b.length-a.length).find(t=>lower.includes(t))
  if(!term)return null
  const at=lower.indexOf(term),end=at+term.length
  return <small className={s.excerpt}>{at>35?'…':''}{text.slice(Math.max(0,at-35),at)}
    <mark>{text.slice(at,end)}</mark>{text.slice(end,end+52)}{end+52<text.length?'…':''}</small>
}
function Copy({label,text}:any){
  return text?<div className={s.copy}><h3>{label}</h3><p>{text}</p></div>:null
}
function Outlook({request,mail,update}:any){
  const [busy,setBusy]=useState(false),[message,say]=useState('')
  useEffect(()=>{
    let active=true
    request('status').then(x=>{if(active)update(x)}).catch(()=>{})
    return ()=>{active=false}
  },[])
  async function run(action:string){
    if(busy)return
    setBusy(true)
    say('')
    try{
      const response=await request(action)
      if(action==='connect'){
        const url=new URL(response.url)
        if(url.origin!=='https://login.microsoftonline.com')throw Error()
        say(url.href)
      }else{
        update(response)
        say(action==='disconnect'?'Removed saved access and email matches from Ascend.':action==='pause'?'Background checks paused.':action==='resume'?'Background checks resumed.':'Inbox checked.')
      }
    }catch(error){
      const key=error instanceof Error?error.message:''
      say(Object.hasOwn(advice,key)?advice[key]:'Outlook is temporarily unavailable. Try again shortly.')
      if(action==='check')request('status').then(update).catch(()=>{})
    }
    finally{setBusy(false)}
  }
  if(!mail)return null
  return <section className={s.panel}>
    <h2>Private Outlook connection</h2>
    <p>{mail.connected?'Connected. ':''}Read-only access. Check recent confirmations and employer replies without changing application status.</p>
    {mail.connected&&<p>{mail.paused?'Background checks paused.':'Cloud checks every 10 minutes.'}
      {mail.automatic&&<> Last automatic check {new Date(mail.automatic).toLocaleString()}.</>}</p>}
    {mail.problem&&Object.hasOwn(advice,mail.problem)&&<p role="alert">{advice[mail.problem]}</p>}
    {mail.scanned&&<p>Last checked {new Date(mail.scanned).toLocaleString()} · {mail.review} messages to verify in Outlook</p>}
    {!!mail.changed&&<p role="status">{mail.changed} changed records need review. Their original email matches are preserved separately.</p>}
    {!!mail.unassigned?.length&&<details><summary>Messages without a reliable match</summary>
      <ul>{mail.unassigned.map((m,i)=><li key={i}>{new Date(m.at).toLocaleDateString()} · {kinds[m.kind]}</li>)}</ul>
    </details>}
    <div className={s.bar}>
      <button className={s.btn} disabled={busy} onClick={()=>run('connect')}>{mail.connected?'Reconnect':'Connect Outlook'}</button>
      <button className={s.btn} disabled={busy} onClick={()=>run('check')}>Check email</button>
      {mail.connected&&<button className={s.link} disabled={busy} onClick={()=>run(mail.paused?'resume':'pause')}>{mail.paused?'Resume background checks':'Pause background checks'}</button>}
      {mail.connected&&<button className={s.link} disabled={busy} onClick={()=>run('disconnect')}>Disconnect and remove email matches</button>}
    </div>
    {message.startsWith('https://')?<p><a target="_blank" rel="noopener noreferrer" href={message}>Continue with Microsoft</a> · Return here and choose Check email after sign-in.</p>:<p role="status">{busy?'Checking connection…':message}</p>}
  </section>
}
function Submission({row:r,hub,ui,close,open,manualReview}:any){
  const {Modal,dateLabel,err}=ui
  const digest=r.job?.versions?.find(v=>v.submittedAt&&v.number===r.version)?.reviewDigest
  const [downloadError,report]=useState(false)
  async function download(){
    report(false)
    try{
      const data=await manualReview.request('submitted',r.job.id,{revision:r.version,digest},null,()=>true)
      const link=document.createElement('a')
      link.href='data:application/pdf;base64,'+data.resume
      link.download='submitted-resume-v'+r.version+'.pdf'
      link.click()
    }catch{report(true)}
  }
  const mail=timeline(hub,r)
  const model=manual?.manualModel(hub,r)
  const [text,set]=useState(''),[error,warn]=useState('')
  async function save(){
    try{
      await hub.save([hub.patch('n:reported:'+r.key,{text,recordedAt:new Date().toISOString()})])
      set('')
    }catch(e){warn(err(e))}
  }
  return <Modal title={r.company} close={close} busy={hub.saving}>
    <div className={s.copy}><h3>{r.title}</h3>
      <p>{[r.source,r.location,r.applied?dateLabel(r.applied):'Date unavailable',r.status].filter(Boolean).join(' · ')}</p>
      {r.receipt&&/^[0-9a-f]{64}$/.test(r.job?.privateDraft||'')&&
       <p>The applicant can reopen the submitted résumé and entries in Review → Open saved drafts, version {r.job.privateDraft.slice(0,10)}. The cover letter was kept private.</p>}
      <small>{r.evidence}{r.version?' · Version '+r.version:''}</small>
      {r.actorConflict?<p className={s.warn}>Conflicting submission records. Verify who applied.</p>:
        !r.job?.externalSubmission&&<p>Applied by {r.appliedBy||'Unknown'}{!r.receivedDecision&&r.recordedBy?' · Self-reported':''}</p>}
      {r.approvedBy&&<p>Approved by {r.approvedBy}</p>}
      {r.initiatedBy&&<p>Delivery started by {r.initiatedBy}</p>}
      {r.receivedDecision&&<p>Recorded by {r.recordedBy||'Unknown'}</p>}
      {r.ref&&<p>{r.ref}</p>}
      {r.receipt&&<p>{r.receipt.email} · {new Date(r.receipt.finishedAt).toLocaleString()}</p>}
    </div>
    {model&&<manual.ManualPanel key={JSON.stringify([hub.owner,model.key])} hub={hub} row={r} model={model}/>}
    {mail.length>0&&<section className={s.copy}>
      <h3>Private email history</h3>
      <p>Check the original messages in your mailbox. These matches leave your tracker status unchanged.</p>
      <ul>{mail.map((m,i)=><li key={i}>{dateLabel(m.date.slice(0,10))} · {m.label}</li>)}</ul>
    </section>}
    {r.incomplete&&<p className={s.warn}>Incomplete answer record. Check the original application for missing answers.</p>}
    {r.pairs.length>0&&<section className={s.copy}>
      <h3>{r.incomplete?'Partial submission record':'Submitted questions and answers'}</h3>
      {r.pairs.map(({question,answer},index)=><div key={index}>
        <p><b>{question}</b></p><p>{answer||<em>Left blank</em>}</p>
      </div>)}
    </section>}
    <Copy label="Recovered responses" text={r.source==='LinkedIn'?r.recorded.split(' | ').join('\n\n'):r.recorded}/>
    <Copy label="Recorded answers · Shared with workspace" text={r.sharedReport}/>
    <Copy label="Your private copy" text={r.privateReport}/>
    {!r.hasAnswers&&<p>{r.availability==='Unavailable'?
      'No copy of the screening answers was found. Current saved answers are excluded.':
      'Ascend found no additional screening questions on this form.'}</p>}
    <Copy label="Contact fields sent" text={r.contact}/>
    {digest&&manualReview?.ids.includes(r.job.id)&&<button className={s.btn} onClick={download}>Download submitted résumé PDF</button>}
    {downloadError&&<p role="alert">Could not verify the submitted file. Reopen your account.</p>}
    {r.docs.map(([label,text],i)=><details className={s.copy} key={label+i}><summary>{label}</summary><p>{text}</p></details>)}
    {!r.hasAnswers&&r.availability==='Unavailable'&&<details className={s.copy}><summary>Add a private copy</summary>
      <label>Questions and answers you submitted<textarea value={text} onChange={e=>set(e.target.value)} maxLength={30000} rows={5}/></label>
      <p>Use a copy of the submitted form. Omit sensitive identifiers. This stays separate from reusable answers.</p>
      {error&&<p role="alert">{error}</p>}
      <button className={s.btn} disabled={!text.trim()||!!hub.saving} onClick={save}>{hub.saving||'Save to archive'}</button>
    </details>}
    <div className={s.row}>
      {r.job&&<button className={s.btn} onClick={()=>{close();open(r.job)}}>Open role</button>}
      {r.url&&<a href={r.url} target="_blank" rel="noreferrer">Job posting ↗</a>}
    </div>
  </Modal>
}
export default function SubmittedArchive({manualReview,hub,go,open,upload,ui}:any){
  const {Filter,Paged,dateLabel,num}=ui
  const [q,search]=useState(''),[source,pick]=useState(''),[filter,limit]=useState(''),[key,select]=useState('')
  const [order,change]=useState('-Applied')
  const [inbox,update]=useState<any>(null)
  const privateHub={...hub,get:(k:string)=>inbox?.notes?.[k]??hub.get(k)}
  const all=useMemo(()=>archiveRows(hub),[hub.roles])
  const matches=orderRows(findSubmissions(all,q,filter,source),order,fields)
  const current=all.find(x=>x.key===key||x.historyKey===key)
  return <>
    <div className={s.head}>
      <div><button className={s.link} onClick={()=>go('Applications')}>← Applications</button>
        <h1>Submitted archive</h1>
        <p>{num(all.length)} applications · {num(all.filter(x=>x.hasAnswers).length)} with saved responses</p></div>
      <button className={s.btn} onClick={()=>upload('h')}>Import history</button>
    </div>
    {manualReview?.outlook&&<Outlook request={manualReview.outlook} mail={inbox} update={update}/>}
    <section className={s.panel}>
      <div className={s.bar}>
        <input type="search" aria-label="Search submitted applications" placeholder="Company, role, who applied, question or answer" value={q} onChange={e=>search(e.target.value)}/>
        <Filter label="All responses" value={filter} change={limit} options={['With answers','Captured','Partial','Recovered','Recorded','No screening questions','Unavailable']}/>
        <Filter label="All sources" value={source} change={pick} options={Array.from(new Set(all.map(x=>x.source))).sort()}/>
      </div>
      <p className={s.archiveHelp}>Open a company to see the submission. Captured answers come from a confirmed form. Recovered records may be partial. Recorded answers were entered manually.</p>
      <Paged key={JSON.stringify([q,filter,source])} rows={matches} headers={Object.keys(fields)} order={order} change={change}
        render={r=><tr key={r.key}>
          <td><button className={s.link} onClick={()=>select(r.key)}>{r.company}</button></td>
          <td>{r.title}{timeline(privateHub,r).length>0&&<small className={s.excerpt}>{timeline(privateHub,r).at(-1)?.label}</small>}{r.linkConflict&&<small className={s.warn}>Review matching ID</small>}{manual&&<manual.WorkdayLine model={manual.manualModel(hub,r)}/>}<Match row={r} query={q}/></td><td>{dateLabel(r.applied)}</td>
          <td>{r.actorConflict?'Verify submitter':r.appliedBy||'Unknown'}</td><td>{r.source}</td>
          <td>{r.hasAnswers?<span className={s.badge}>{r.availability}</span>:r.availability}</td>
        </tr>}/>
    </section>
    {current&&<Submission manualReview={manualReview} row={current} hub={privateHub} {...{ui,open}} close={()=>select('')}/>}
  </>
}
