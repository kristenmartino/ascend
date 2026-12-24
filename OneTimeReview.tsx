import {useEffect,useRef,useState} from 'react'
import {Packet} from './FinalView'
import {reviewAgain} from './rechecked.mjs'
import {submissionsPaused} from './submission-pause.mjs'
import {currentProof} from './screening.mjs'
import {destination} from './delivery.mjs'
import s from './Workspace.module.css'

// Only reachable in the original reviewer's single saved role. No batch,
// automatic follow-up, or retry on uncertain delivery.
export default function OneTimeReview({job,data,note,actor,busy,checkForm,applyNow}:any){
  const [row,set]=useState<any>(null)
  const [rendered,show]=useState<any>(null)
  const [message,warn]=useState('')
  const [loading,wait]=useState(false)
  const [accepted,confirm]=useState(false)
  const sent=useRef(false)
  const checking=useRef<AbortController|null>(null)
  const paused=submissionsPaused(data)
  const version=job.versions.at(-1)
  useEffect(()=>()=>checking.current?.abort(),[job,data,note.record])
  useEffect(()=>{
    if(!row)return
    const timer=setInterval(()=>{
      if(!currentProof(row.input.screen)){set(null);warn('The check expired. Review the form again.')}
    },1000)
    return ()=>clearInterval(timer)
  },[row])
  if(!note.available||version!==note.renewed||job.status!=='Approved')return null
  if(paused)return <p>Automatic delivery is paused. Approval alone cannot clear the earlier attempt.
    {destination(job)?.provider==='greenhouse'&&version.reviewedForm.letter&&
      ' A separate Greenhouse upload with both a résumé and cover letter requires manual completion.'}</p>
  if(!applyNow||!checkForm||note.status!=='used'||note.waiting||note.issue)return null
  async function review(){
    if(loading||busy||sent.current)return
    checking.current?.abort()
    const ctrl=checking.current=new AbortController()
    set(null);show(null);confirm(false);wait(true);warn('')
    try{
      const check=await checkForm(job.id,version.number,ctrl.signal,false,true)
      if(!ctrl.signal.aborted)set({...reviewAgain(data,job,actor,check),data,record:note.record})
    }catch(e){if(!ctrl.signal.aborted)warn(e.message)}
    finally{if(checking.current===ctrl)wait(false)}
  }
  const valid=row&&row===rendered&&row.data===data&&row.record===note.record&&currentProof(row.input.screen)
  async function deliver(){
    if(!valid||!accepted||busy||sent.current||submissionsPaused(data))return
    sent.current=true
    set(null);warn('Checking independent confirmation and delivery status…')
    try{
      const result=await applyNow(row.input,row.check)
      if(result==='confirmed'){warn('Employer acceptance confirmed.');return}
    }catch{}
    warn('No confirmed delivery. Check the application record before taking any action. Do not resend.')
  }
  return <section aria-label="One-time delivery">
    <p>Requires independent employer confirmation of non-delivery. A private note alone cannot authorize sending.</p>
    {!sent.current&&<button type="button" className={s.btn} disabled={busy||loading} onClick={review}>
      {loading?'Checking…':'Review for one-time delivery'}</button>}
    {message&&<p role="status">{message}</p>}
    {row&&row.data===data&&row.record===note.record&&<div>
      <Packet key={row.input.screen.at} row={row} paused={false} onRendered={show}/>
      <label className={s.confirm}><input type="checkbox" checked={accepted} disabled={!valid||busy}
        onChange={e=>confirm(e.target.checked)}/>I checked the exact application and have not submitted it elsewhere.</label>
      <button type="button" className={s.primary} disabled={!valid||!accepted||busy} onClick={deliver}>Approve and apply once</button>
    </div>}
  </section>
}
