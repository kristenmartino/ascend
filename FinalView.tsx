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
    {open&&<Packet row={row} paused={paused}/>}
  </div>
}

function Packet({row,paused}:any){
  const {docs,input,check}=row
  const [file,setFile]=useState<{url:string,name:string}|null>(null)
  const [failed,fail]=useState(false)
  useEffect(()=>{
    let active=true,url=''
    async function render(){
      const {filename,makePdf}=await import('./application-pdf.mjs')
      const bytes=await makePdf(docs,'resume')
      if(!active||!currentProof(input.screen))return
      url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/pdf'}))
      setFile({url,name:filename(docs,'resume')})
    }
    render().catch(()=>{if(active)fail(true)})
    return ()=>{active=false;if(url)URL.revokeObjectURL(url)}
  },[row])
  if(failed)return <p className={q.warn} role="alert">The résumé PDF could not be prepared. Close the review and check your materials.</p>
  if(!file)return <p role="status">Preparing the résumé PDF…</p>
  return <section aria-label="Application review" className={q.packet}>
    <header>
      <div><h3>{docs.title}</h3><p>{docs.company} · {docs.reqId&&<>Requisition {docs.reqId} · </>}Version {input.version}</p></div>
      <span className={q.pill}>{paused?'Submission paused':'Read only'}</span>
    </header>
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
        <h4>Résumé only</h4>
        <a href={file.url} download={file.name}>{file.name}</a>
        <object data={file.url} type="application/pdf" aria-label="Résumé PDF">
          <div className={q.transcript}>
            <p>Résumé text · Download the PDF above to check the layout.</p>
            <div>{docs.resume}</div>
          </div>
        </object>
      </div>
    </div>
  </section>
}
