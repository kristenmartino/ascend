import {explanation} from '../executor/browser-stop.mjs'
import {useRef,useState} from 'react'
import BrowserControl from './BrowserControl'
import s from './DraftLibrary.module.css'

const labels:Record<string,string>={
 checking:'Checking the signed-in account, saved version and prior applications…',
 ready:'Ready for your decision. Ascend rechecks this version when you click Approve & Submit. The browser will also compare the live form before submitting.',
 held:'Individual delivery is unavailable. Keep this draft for review.',
 unmapped:'Your materials are saved. Ascend hasn’t verified this version against the employer form yet. The final review is needed before you can submit.',
 continuing:'The private browser is checking your account and filling the draft. Keep this page open. It will stop before an assessment or submission.',
 interrupted:'The draft connection ended. Check the employer account for saved changes. No submission was authorized.',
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
const progress:Record<string,string>={
 instructions:'The form reached Take Assessment, but the assessment page didn’t finish loading. Final review is still ahead.',
 assessment:'The employer requires your attention at the assessment step. Ascend stopped before starting the assessment.',
 review:'The browser reached the employer review page. The final answers and attachment still need verification before submission.',
 stopped:'Draft preparation stopped. Check your employer account for saved changes.',
 pending:'A draft visit has already started. Check the employer account before making changes.',
 incomplete:'Your saved materials are ready to use. The employer form still needs a final review.'
}
export default function ApproveDraft({item,access,disabled,onBusy}:any){
 const [result,set]=useState<any>({}),[consent,check]=useState(false)
 const lock=useRef(false)
 async function run(action:string){
  const send=action==='approve-once'
  const draft=action==='continue'
  if(draft&&(!consent||result.state!=='continuable'))return
  if(lock.current||disabled||send&&(!consent||result.state!=='ready'))return
  lock.current=true
  onBusy(true)
  set({state:draft?'continuing':send?'working':'checking'})
  try{
   const reply=await access('approval',{action,id:item.id,...(send||draft?{ticket:result.ticket}:{})})
   set(reply)
  }catch{set({state:draft?'interrupted':send?'unknown':'unavailable'})}
  finally{check(false);lock.current=false;onBusy(false)}
 }
 const state=result.state
 const home=item.materials.url.split('/job/')[0]
 const account=/^https:\/\/[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/en-US\/[\w-]+$/.test(home)?home+'/userHome':null
 return <section aria-label="Review submission" className={s.approval}>
  <strong>One application · {item.materials.company}</strong>
  <p>{item.materials.url}</p>
  {!state&&<button disabled={disabled} onClick={()=>run('check')}>Check submission readiness</button>}
  <p role="status">{['continuable','visited'].includes(state)?progress[result.stage]||progress.incomplete:labels[state]}</p>
  {state==='continuable'&&<>
   <p>Ascend will look for a saved draft. If none exists, it will refill the form with these entries and the résumé. The employer may retain another copy. The private browser can stay open for up to 30 minutes for you to take over. Browser and visual AI usage may incur charges.</p>
   <label><input type="checkbox" disabled={disabled} checked={consent} onChange={e=>check(e.target.checked)}/> Use my saved login and materials once. Stop before starting an assessment or submitting.</label>
   <button disabled={disabled||!consent} onClick={()=>run('continue')}>Continue application</button>
  </>}
  {state==='visited'&&<>
    {result.detail&&['instructions','assessment'].includes(result.stage)&&<p>Browser check · {result.detail}</p>}
   {result.instructions&&<div className={s.instructions}><strong>Employer instructions</strong><pre>{result.instructions}</pre></div>}
   {result.stage==='stopped'&&explanation(result.reason)&&<p>{explanation(result.reason)}</p>}
   <p>Nothing was submitted. Your materials remain saved in Ascend.</p>
   {result.available?<BrowserControl id={item.id} access={access} disabled={disabled}/>:account&&<a href={account} target="_blank" rel="noopener noreferrer">Open Candidate Home</a>}
  </>}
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
