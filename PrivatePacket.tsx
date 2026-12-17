import {useEffect, useRef, useState} from 'react'
import {destination, packet} from './delivery.mjs'
import {accepts, privateStep, screenTime} from './screening.mjs'
import s from './PrivatePacket.module.css'

type Kind = 'resume' | 'coverLetter'
export type PrivateFile = {kind:Kind,sha256:string,size:number}
type DocumentLink = PrivateFile & {name:string,url:string}
type Props = {
  job:any, email:string, report:any, answers:string[],
  onApprove?:(files:PrivateFile[])=>unknown, approved?:boolean, busy?:boolean
}

function validate({job,email,report,answers}:Props) {
  const target=job && destination(job)
  if(!target || !['lever','greenhouse'].includes(target.provider) || !job.id ||
     job.dispatch || job.attemptIds?.length || job.submittedAt || job.appliedOn || job.externalSubmission ||
     job.priorFlag || job.historyDuplicate)
    throw Error('Check the current role and its application history first.')
  const docs=packet(job,email)
  if(report?.screen!==true || report.reason || report.liveTitle || report.blocked ||
     typeof report.digest!=='string' || !/^[a-f0-9]{64}$/.test(report.digest) ||
     !Number.isSafeInteger(report.at) || report.at>Date.now()+30000 ||
     !Array.isArray(report.questions) || report.questions.length>40 ||
     report.questions.some(q=>!q || typeof q.label!=='string' || !q.label.trim() ||
        q.personal || q.blocked || privateStep(q.label)))
    throw Error('Recheck the employer form. A complete, current check is required.')
  if((report.letter!=null && typeof report.letter!=='boolean') ||
     (report.letter && (target.provider!=='greenhouse'||!docs.coverLetter)) ||
     (target.provider==='greenhouse' && docs.coverLetter && typeof report.letter!=='boolean'))
    throw Error('Recheck whether this form accepts your cover letter before approving.')
  if(!Array.isArray(answers) || answers.length!==report.questions.length ||
     report.questions.some((q,i)=>!accepts(q,answers[i])))
    throw Error('Complete the employer questions and save your answers before approving.')
  return {docs,target}
}

export default function PrivatePacket(props:Props) {
  let view:ReturnType<typeof validate>
  try {view=validate(props)}
  catch(error) {
    return <p role="alert" className={s.warning}>{error instanceof Error?error.message:'Check the current materials and answers.'}</p>
  }
  const {job,report,answers}=props
  // Remount before painting changed content so stale downloads never sit beside a new packet.
  const key=JSON.stringify([job.id,job.url,job.reqId,job.versions.at(-1).approvedAt,view.docs,
    report.at,report.digest,report.letter,report.questions,answers])
  return <Review key={key} {...props} {...view}/>
}

function Review({job,docs,target,report,answers,onApprove,busy,approved}:Props & ReturnType<typeof validate>) {
  const [files,setFiles]=useState<DocumentLink[]>([])
  const [error,setError]=useState('')
  const [pending,setPending]=useState(false)
  const [expired,setExpired]=useState(false)
  const inFlight=useRef(false)
  const expires=report.at+screenTime
  const stale=expired || Date.now()>=expires

  useEffect(()=>{
    const check=()=>{if(Date.now()>=expires)setExpired(true)}
    const timer=setTimeout(check,Math.max(0,expires-Date.now())+1)
    document.addEventListener('visibilitychange',check)
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',check)}
  },[expires])

  useEffect(()=>{
    let closed=false
    const links:DocumentLink[]=[]
    async function render(){
      const {makePdf,filename}=await import('./application-pdf.mjs')
      const kinds:Kind[]=report.letter?['resume','coverLetter']:['resume']
      for(const kind of kinds){
        const bytes=new Uint8Array(await makePdf(docs,kind))
        const hash=await crypto.subtle.digest('SHA-256',bytes)
        if(closed)return
        const sha256=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
        const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}))
        links.push({kind,url,name:filename(docs,kind),sha256,size:bytes.byteLength})
      }
      if(!closed)setFiles(links)
    }
    render().catch(()=>{if(!closed)setError('Could not create the PDFs. Check the length and characters in Materials.')})
    return ()=>{closed=true;links.forEach(file=>URL.revokeObjectURL(file.url))}
  },[]) // Review is keyed by the complete snapshot.

  const ready=files.length>0 && !error && !busy && !pending && !approved && !stale && typeof onApprove==='function'
  async function record(){
    if(!ready || inFlight.current || Date.now()>=expires)return
    inFlight.current=true
    setPending(true)
    setError('')
    try {await onApprove(files.map(({kind,sha256,size})=>({kind,sha256,size})))}
    catch {setError('Approval could not be verified. Reopen the saved record before trying again.')}
    finally {inFlight.current=false;setPending(false)}
  }

  return <section aria-label="Private application review" className={s.packet}>
    <header>
      <span className={s.kicker}>Private review · Version {docs.version}</span>
      <h3>{job.title}</h3>
      <strong>{job.company}</strong>{job.reqId && <> · Requisition {job.reqId}</>}
    </header>
    <dl className={s.facts}>
      {job.url!==target.url && <><dt>Posting</dt><dd>{job.url}</dd></>}
      <dt>Application URL</dt><dd>{target.url}</dd>
      <dt>Contact</dt><dd>{docs.first} {docs.last}<br/>{docs.email}<br/>{docs.phone}</dd>
    </dl>
    {docs.originalEmail!==docs.email && <p className={s.warning}>
      These files use {docs.email} in place of {docs.originalEmail}. Your saved materials stay unchanged.
    </p>}
    <div className={s.group}>
      <strong>Documents</strong>
      {!files.length && !error && <p role="status">Preparing PDFs…</p>}
      {files.map(file=>{
        const name=file.kind==='resume'?'Résumé PDF':'Cover letter PDF'
        return <div key={file.kind} className={s.file}>
          <span>{name}</span>
          <a href={file.url} target="_blank" rel="noopener noreferrer" aria-label={'View '+name+' in a new tab'}>View</a>
          <a href={file.url} download={file.name} aria-label={'Download '+name}>Download</a>
        </div>
      })}
      {!report.letter && <p>Résumé only. The cover letter is not included.</p>}
    </div>
    <div className={s.group}>
      <strong>Employer questions ({answers.length})</strong>
      {!answers.length && <p>The form check found no required screening questions.</p>}
      <ol className={s.answers}>
        {report.questions.map((q,i)=><li key={i}><b>{q.label}</b><div>{answers[i]}</div></li>)}
      </ol>
    </div>
    <div className={s.record}>
      {error && <p className={s.warning} role="alert">{error}</p>}
      <p role="status">{stale?'The form check expired. Recheck the employer questions.':
        error?'Nothing was sent.':approved?'Approved for your records. Nothing was sent.':
        'This saves your private approval only. It does not send or schedule an application.'}</p>
      {!approved && <button type="button" disabled={!ready} onClick={record}>
        {pending?'Saving approval…':'Approve for my records'}
      </button>}
    </div>
  </section>
}
