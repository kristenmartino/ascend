import {manualFinish,twoStepReview,reviewNotice} from './review-transport.mjs'
import {useEffect,useState} from 'react'
import {currentProof,screenTime} from './screening.mjs'
import s from './Workspace.module.css'
import q from './DailyQueue.module.css'

// Keep the review local to one confirmed, résumé-only row. It has no send callback.
export default function FinalView({row,paused}:any){
  const [opened,setOpened]=useState(null)
  const [expired,expire]=useState(false)
  const proof=row.input.screen
  const open=opened===row
  useEffect(()=>{
    setOpened(null)
    expire(false)
    const stop=()=>{if(!currentProof(proof))expire(true)}
    const timer=setTimeout(stop,Math.max(0,proof.at+screenTime-Date.now()))
    document.addEventListener('visibilitychange',stop)
    return ()=>{
      clearTimeout(timer)
      document.removeEventListener('visibilitychange',stop)
    }
  },[row])
  if(expired||!currentProof(proof))return <p className={q.warn}>Recheck the form to review this application again.</p>
  return <div className={q.review}>
    <button type="button" className={s.btn} aria-expanded={open} onClick={()=>setOpened(open?null:row)}>
      {open?'Close review':'Review exact application'}
    </button>
    {open&&<Packet row={row} paused={paused} withQuestions/>}
  </div>
}

export function Packet({row,paused,onRendered,withQuestions=false}:any){
  const {docs,check}=row
  const input=row.preview??row.input
  const [files,setFiles]=useState<any[]>([])
  const [failed,fail]=useState(false)
  useEffect(()=>{
    let active=true
    const urls:string[]=[]
    async function render(){
      const {filename,makePdf}=await import('./application-pdf.mjs')
      const parts=['resume']
      if(check.letter&&docs.coverLetter)parts.push('coverLetter')
      const next=[]
      for(const kind of parts){
        const bytes=await makePdf(docs,kind)
        if(!active||!currentProof(input.screen))return
        const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/pdf'}))
        urls.push(url)
        next.push({url,name:filename(docs,kind),kind})
      }
      setFiles(next)
      onRendered?.(row)
    }
    render().catch(()=>{if(active)fail(true)})
    return ()=>{active=false;urls.forEach(url=>URL.revokeObjectURL(url))}
  },[row])
  if(failed)return <p className={q.warn} role="alert">The application PDF could not be prepared. Close the review and check your materials.</p>
  if(!files.length)return <p role="status">Preparing the résumé PDF…</p>
  return <section aria-label="Application review" className={q.packet}>
    <header>
      <div><h3>{docs.title}</h3><p>{docs.company} · {docs.reqId&&<>Requisition {docs.reqId} · </>}Version {input.version}</p></div>
      <span className={q.pill}>{paused?'Submission paused':'Read only'}</span>
    </header>
    {!(withQuestions&&check?.verificationRequired)&&(!row.preview||check?.letter===true||check?.verificationRequired)&&(manualFinish(row.target,check)||twoStepReview(check))&&<p className={q.warn}>{reviewNotice(check)}</p>}
    <dl className={q.facts}>
      <div><dt>Destination</dt><dd>{input.destination}</dd></div>
      <div><dt>Contact</dt><dd>{docs.first} {docs.last}<br/>{docs.email} · {docs.phone}</dd></div>
    </dl>
    <div className={q.columns}>
      <div>
        <h4>Confirmed answers ({check.questions.length})</h4>
        <dl>{check.questions.map((field,i)=><div key={i}>
          <dt>{i+1}. {field.label}</dt><dd>{input.screen.answers[i]}</dd>
        </div>)}</dl>
      </div>
      <div>
        {files.map(file=><div key={file.kind}>
        <h4>{file.kind==='coverLetter'?'Cover letter':files.length===1?'Résumé only':'Résumé'}</h4>
        <a href={file.url} download={file.name}>{file.name}</a>
        <object data={file.url} type="application/pdf" aria-label={file.kind==='coverLetter'?'Cover letter PDF':'Résumé PDF'}>
          <div className={q.transcript}>
            <p>Download the PDF above to check the layout.</p>
            <div>{docs[file.kind]}</div>
          </div>
        </object></div>)}
      </div>
    </div>
  </section>
}
