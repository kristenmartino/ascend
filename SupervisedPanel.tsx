import TemporaryViewer from './TemporaryViewer'
import ReadingView from './ReadingView'
import PrivatePractice from './PrivatePractice'
import BlankSession from './BlankSession'
import {prepareWindow} from './blank-window.mjs'
import GreenhouseTab from './submission/GreenhouseTab'
import {configured} from './submission/greenhouse-tab.mjs'
import {useEffect,useRef,useState} from 'react'
import {watchAttempt} from './verification-return.mjs'
import s from './Workspace.module.css'

const messages={
  confirmed:'The Ascend journal records a confirmed employer receipt for this attempt. Do not resend.',
  waiting:'Waiting for a receipt for the original attempt. Do not resend.',
  unverified:'Prior activity is on hold. Do not resend. No confirmed receipt is recorded for this attempt.'
}
const blank={
  matched:'All six questions on the blank form match the approved review. This check cannot verify readiness to submit or confirm employer acceptance.',
  changed:'The blank form could not be matched to this review.',
  human:'The blank page displayed a human verification prompt. The check stopped and closed the page.',
  email:'The blank page displayed an email verification step. Ascend cannot receive or enter a code.',
  login:'The blank page requested sign-in. A Greenhouse sign-in would not confirm receipt.',
  verification:'The browser could not finish the verification check. No request for you to act was confirmed.',
  unavailable:'The blank form is unavailable.'
}

export default function SupervisedPanel({practice,check,job,busy,fiveStopReview=false}:any){
  const [state,setState]=useState<any>({})
  const [proof,allow]=useState<Awaited<ReturnType<typeof prepareWindow>>>(null)
  const [opened,mark]=useState(false)
  const currentProof=useRef<Awaited<ReturnType<typeof prepareWindow>>>(null)
  const latest=useRef(check),watch=useRef<ReturnType<typeof watchAttempt>|null>(null)
  latest.current=check
  const {id,dispatch}=job
  const {id:attemptId,version}=dispatch
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>
    function clear(){
      clearTimeout(timer)
      currentProof.current?.close()
      currentProof.current=null
      allow(null)
      mark(false)
    }
    clear()
    if(busy)return
    const observer=watchAttempt({
      read:async(inspect:boolean|string,signal:AbortSignal)=>{
        // A manual read also satisfies the one outstanding refresh. Cancel
        // the timer before awaiting authentication so it cannot race this read.
        if(inspect)clear()
        else currentProof.current?.cancelReturn()
        const status=await latest.current(id,version,attemptId,inspect,signal)
        if(inspect===true&&status?.inspection==='matched'){
          const next=await prepareWindow(job,status,signal)
          if(!next||signal.aborted)throw Error()
          currentProof.current=next
          allow(next)
          // Expire the launch capability without losing the return listener
          // if the applicant spends more than two minutes in another tab.
          timer=setTimeout(()=>allow(null),120000)
        }
        return status
      },
      show:next=>{
        if(!next.loading&&next.tracking!=='unverified')clear()
        const checkedAt=next.tracking?new Date().toLocaleTimeString():null
        setState(old=>next.loading?{...old,...next}:{...next,checkedAt})
      }
    })
    watch.current=observer
    void observer.refresh()
    return ()=>{clearTimeout(timer);currentProof.current=null;observer.stop();watch.current=null}
  },[id,version,attemptId,busy,dispatch.url])
  const canOpen=!!proof&&proof.fresh()&&state.tracking==='unverified'&&!busy
  const pending=dispatch.state==='running'&&state.tracking==='waiting'
  async function recheck(){
    const result=await watch.current?.refresh()
    return pending?result==='waiting':result==='unverified'&&currentProof.current?.fresh()===true
  }
  const canInspect=dispatch.state==='uncertain'&&(state.tracking==='unverified'||state.loading==='form')
  return <section className={s.posting} aria-label="Supervised browser">
    <strong>Supervised browser · On hold</strong>
    <p>Workspace and server submissions are paused. Receipt sync is off.</p>
    <p role="status">{state.loading==='browser'?'Rechecking access and the original record…':state.loading?'Checking the original record…':state.error?
      'Status refresh failed. Select Check Ascend status to try again. Do not resend.':
      fiveStopReview&&state.tracking==='unverified'?'The original attempt is locked. No confirmed receipt is recorded for this attempt.':
      messages[state.tracking as keyof typeof messages]}</p>
    {!busy&&!state.loading&&state.checkedAt&&<p role="status">Ascend status checked at {state.checkedAt}.</p>}
    {pending&&state.attended?.stage==='prompt'&&<div>
      <p role="status">Greenhouse needs your attention. Respond in the original application window.
        Ascend will keep checking for a receipt.</p>
      <button type="button" className={s.btn} disabled={busy||!!state.loading}
        onClick={event=>{if(event.isTrusted&&!busy&&!state.loading)
          void watch.current?.refresh('focus:'+state.attended.promptId)}}>Return to application window</button>
    </div>}
    {pending&&state.attended?.stage==='focused'&&<p>Continue in the original window. Completing verification does not confirm receipt.</p>}
    <button type="button" className={s.btn} disabled={busy||!!state.loading} onClick={()=>watch.current?.refresh()}>Check Ascend status</button>
    {canInspect&&<>
      {state.tracking==='unverified'&&!state.loading&&!busy&&<>
        <TemporaryViewer key={attemptId} request={(command,signal)=>latest.current(id,version,attemptId,command,signal)}/>
        <ReadingView live request={(command:object,signal:AbortSignal)=>latest.current(id,version,attemptId,command,signal)}/>
        <ReadingView request={(command:object,signal:AbortSignal)=>latest.current(id,version,attemptId,command,signal)}/>
      </>}
      {practice&&<PrivatePractice request={practice} busy={!!busy||!!state.loading}/>}
      <BlankSession state={state} busy={busy} request={(action:string)=>watch.current?.refresh(action)}/>
      <p>Check the six questions in a new, anonymous browser. It can load Greenhouse’s verification resources and report a visible prompt.
        The browser closes without entering your details, answering a prompt or reopening the previous attempt.</p>
      <button type="button" className={s.btn} disabled={busy||!!state.loading} onClick={()=>watch.current?.refresh(true)}>
        {state.loading==='form'?'Checking blank form…':'Check blank form'}</button>
      <p role="status">{blank[state.inspection as keyof typeof blank]}</p>
      {canOpen&&!opened&&<div>
        <p>Open the public posting in a new tab for viewing only. Your browser may autofill saved details.
          Do not enter information or submit the form.</p>
        <button type="button" className={s.btn} disabled={!!state.loading} onClick={e=>{
          if(!opened&&!state.loading&&proof?.open(e.nativeEvent,()=>watch.current?.refresh()))mark(true)
        }}>Open blank Greenhouse form</button>
      </div>}
      {opened&&state.inspection==='matched'&&!state.loading&&<p role="status">Tab requested. Ascend will check the original record automatically. If the tab was blocked, check the blank form again.</p>}
      {!opened&&!canOpen&&state.inspection==='matched'&&!state.loading&&<p>Check the blank form again to open a fresh preview.</p>}
    </>}
    {configured()&&!busy&&(!state.attended&&pending||canOpen)&&<details>
      <summary>Optional Chrome helper</summary>
      <GreenhouseTab key={attemptId} url={dispatch.url} busy={!!state.loading} read={recheck}/>
    </details>}
  </section>
}
