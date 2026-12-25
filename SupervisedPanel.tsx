import {useEffect,useRef,useState} from 'react'
import s from './Workspace.module.css'

const messages={
  confirmed:'The Ascend journal records a confirmed employer receipt for this attempt. Do not resend.',
  waiting:'Waiting for the original attempt to finish. Do not resend.',
  unverified:'Prior activity is on hold. Do not resend. No confirmed receipt is recorded for this attempt.'
}
const blank={
  matched:'All six questions on the blank form match the approved review. This does not confirm a submission.',
  changed:'The blank form could not be matched to this review.',
  verification:'The public page requires verification. The check stopped.',
  unavailable:'The blank form is unavailable.'
}

export default function SupervisedPanel({check,job,busy}:any){
  const [message,note]=useState(''),[form,report]=useState(''),[waiting,wait]=useState('')
  const latest=useRef(check),active=useRef(false),started=useRef(false)
  const pending=useRef(false),remaining=useRef(5),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  latest.current=check
  async function read(inspect=false){
    if(!active.current||pending.current)return
    clearTimeout(timer.current)
    pending.current=true
    wait(inspect?'form':'journal')
    note('')
    if(inspect)report('')
    try{
      const state=await latest.current(job.id,job.dispatch.version,inspect)
      if(!active.current)return
      if(state?.held!==true||state.receiptPaused!==true||!state.prior||
        !Object.hasOwn(messages,state.tracking)||inspect&&!Object.hasOwn(blank,state.inspection))throw Error()
      note(messages[state.tracking as keyof typeof messages])
      if(inspect)report(blank[state.inspection as keyof typeof blank])
      if(state.tracking==='waiting'&&remaining.current-->0)
        timer.current=setTimeout(()=>{if(!document.hidden)void read()},5000)
    }catch{
      if(active.current){report('');note('Status unavailable. Refresh Ascend to check the original record. Do not resend.')}
    }finally{pending.current=false;if(active.current)wait('')}
  }
  useEffect(()=>{
    active.current=true
    return ()=>{active.current=false;clearTimeout(timer.current)}
  },[])
  useEffect(()=>{
    if(!busy&&!started.current){started.current=true;void read()}
  },[busy])
  return <section className={s.posting} aria-label="Supervised browser">
    <strong>Supervised browser · On hold</strong>
    <p>Workspace and server submissions are paused. Receipt sync is off.</p>
    <p role="status">{waiting?'Checking the original record…':message}</p>
    <button type="button" className={s.btn} disabled={busy||!!waiting} onClick={()=>read()}>Check Ascend status</button>
    <p>The browser can check the blank employer form without sending your answers or documents.</p>
    <button type="button" className={s.btn} disabled={busy||!!waiting} onClick={()=>read(true)}>
      {waiting==='form'?'Checking blank form…':'Check blank form'}</button>
    <p role="status">{form}</p>
  </section>
}
