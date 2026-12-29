import CompletionView,{type Step} from './CompletionView'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {matchingReview,matchingBoard} from './release-window.mjs'
import {singleApproval} from './delivery.mjs'
import {verificationNotice} from './review-transport.mjs'
import {currentProof} from './screening.mjs'
import s from './Workspace.module.css'

export default function ReleaseWindow({row,action,busy,done}:any){
  const [review,setReview]=useState<any>(null)
  const [message,note]=useState('')
  const [step,display]=useState<Step|null>(null)
  const [waiting,wait]=useState(false)
  const active=useRef(false),spent=useRef(false)
  const input=row.input
  const visible=useRef<any>(null)
  useLayoutEffect(()=>{
    visible.current=row
    return ()=>{visible.current=null}
  },[row])
  // Fingerprint only the displayed packet locally. Opening a review, changing
  // an answer or finishing PDF rendering must never start a browser or send.
  useEffect(()=>{
    let alive=true
    async function prepare(){
      if(!matchingReview(input)||!currentProof(input.screen)||!await matchingBoard(input.destination))return
      const frozen=JSON.stringify(input)
      const {reviewDigest}=await singleApproval(row.job,input)
      if(alive&&frozen===JSON.stringify(input))setReview({row,frozen,reviewDigest})
    }
    prepare().catch(()=>{if(alive)note('Reopen the approved version to check the résumé and answers.')})
    return ()=>{alive=false}
  },[row,input])
  async function submit(event:React.MouseEvent<HTMLButtonElement>){
    if(!event.isTrusted||active.current||spent.current||busy||review?.row!==row)return
    const current=()=>visible.current===row&&review.frozen===JSON.stringify(input)
    if(!current()||!currentProof(input.screen)){
      note('Recheck the form and review the answers again. Nothing was sent.')
      return
    }
    active.current=true
    spent.current=true
    wait(true);note('')
    try{
      const outcome=await action(input,'send',(frame:Step)=>{
        if(active.current)display(old=>({...frame,image:frame.image||old?.image}))
      },current,review.reviewDigest)
      if(outcome?.stoppedBeforeRequest){
        note(outcome.stoppedBeforeRequest==='history'
          ?'Stopped before sending. Ascend could not verify the same account, workspace and prior applications. Refresh the workspace and review again. Nothing was uploaded or submitted.'
          :'Stopped before sending. Recheck the exact form, answers and documents. Nothing was uploaded or submitted.')
        return
      }
      const result=outcome.result
      if(result?.status===422&&result.preclaim===true){
        note(result.verificationRequired?'Stopped before upload. No application was sent. '+verificationNotice:
          'Verification stopped before upload. No application was sent. Reopen the review to check the form and prior attempts.')
        return
      }
      const ok=result?.reason==='confirmed'
      done(ok?'Employer acceptance verified.':'Stopped. Check the original application record. Do not resend.',ok?'Pipeline':'Today')
    }catch{
      note('Outcome unverified. Do not resend. Check the original application record.')
    }finally{active.current=false;wait(false);display(null)}
  }
  if(review?.row!==row&&!message)return null
  return <div className={s.posting}>
    <b>One application only · {row.job.company} · Version 2</b>
    <p>Ascend will check for duplicates, fill in your six answers, upload your résumé and submit once. Stay on this tab in case Greenhouse asks you to complete a visual check.</p>
    <button type="button" className={s.primary} disabled={busy||waiting||spent.current||review?.row!==row} onClick={submit}>Approve and submit once</button>
    {waiting&&!step&&<p role="status">Checking the reviewed application and prior submissions…</p>}
    {waiting&&step&&<CompletionView step={step}/>}
    {message&&<p role="status">{message}</p>}
  </div>
}
