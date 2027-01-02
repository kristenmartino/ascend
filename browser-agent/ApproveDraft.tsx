import {explanation} from '../executor/browser-stop.mjs'
import {useRef,useState} from 'react'
import s from './DraftLibrary.module.css'

const labels:Record<string,string>={
 checking:'Checking the signed-in account, saved version and prior applications…',
 ready:'Ready for your decision. Ascend rechecks this version when you click Approve & Submit. The browser will also compare the live form before submitting.',
 held:'Individual delivery is unavailable. Keep this draft for review.',
 unmapped:'This version has no verified form match. Review the current employer form before submitting.',
 changed:'The account, profile, pause or latest draft changed. Refresh and review the latest version.',
 history:'Check the tracker, prior applications and any active account task before proceeding.',
 unavailable:'Ascend couldn’t complete the readiness check. Nothing was sent. Reopen the draft to check again.',
 session:'Sign in again to check this draft. A recent login is required.',
 expired:'Ascend couldn’t verify the original review. Nothing was sent. Reopen the draft and check the latest version.',
 locked:'An approval already exists. Check the original application before taking any action.',
 working:'Rechecking your review and starting the private browser. Keep this page open. Do not submit separately.',
 recorded:'This posting already has a confirmed application. Check your tracker. Nothing new was sent.',
 confirmed:'Employer confirmation verified. Refresh the tracker to see the recorded application.',
 receipt:'Employer confirmation verified. Tracking needs reconciliation. Do not resubmit.',
 stopped:'Stopped before final submission. This approval is closed. Check the employer draft before making changes.',
 unknown:'Outcome unverified. Check the original application and inbox. Do not resubmit.'
}
export default function ApproveDraft({item,access,disabled,onBusy}:any){
 const [result,set]=useState<any>({}),[consent,check]=useState(false)
 const lock=useRef(false)
 async function run(action:string){
  const send=action==='approve-once'
  if(lock.current||disabled||send&&(!consent||result.state!=='ready'))return
  lock.current=true
  onBusy(true)
  set({state:send?'working':'checking'})
  try{
   const reply=await access('approval',{action,id:item.id,...(send?{ticket:result.ticket}:{})})
   set(reply)
  }catch{set({state:send?'unknown':'unavailable'})}
  finally{check(false);lock.current=false;onBusy(false)}
 }
 const state=result.state
 return <section aria-label="Review submission" className={s.approval}>
  <strong>One application · {item.materials.company}</strong>
  <p>{item.materials.url}</p>
  {!state&&<button disabled={disabled} onClick={()=>run('check')}>Check submission readiness</button>}
  <p role="status">{labels[state]}</p>
  {['stopped','unknown'].includes(state)&&explanation(result.reason)&&<p>{explanation(result.reason)}</p>}
  {state==='stopped'&&result.phase&&<p>{result.phase==='upload'?'The employer may have stored the résumé.':'This run stopped before file selection.'}</p>}
  {state==='ready'&&<>
   <p>Send the résumé and {item.answers.length} reviewed entries. {item.materials.documents.coverLetter&&'The cover letter stays in Ascend. This form has no cover letter field.'}</p>
   <p>Ascend will sign in once using the saved employer login. Browser and visual AI usage may incur charges. The employer may retain entries and uploads even if submission stops.</p>
   <label><input type="checkbox" checked={consent} onChange={e=>check(e.target.checked)}/> I reviewed this version, including the answers and terms, and authorize one submission.</label>
   <button disabled={disabled||!consent} onClick={()=>run('approve-once')}>Approve &amp; Submit</button>
  </>}
 </section>
}
