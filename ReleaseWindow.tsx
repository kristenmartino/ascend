import CompletionView,{type Step} from './CompletionView'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {matchingReview,matchingBoard} from './release-window.mjs'
import {verificationNotice} from './review-transport.mjs'
import {currentProof} from './screening.mjs'
import s from './Workspace.module.css'

export default function ReleaseWindow({row,action,busy,done}:any){
  const [available,show]=useState(false)
  const [allowed,permit]=useState<any>(null)
  const [selected,select]=useState(false)
  const [message,note]=useState('')
  const [step,display]=useState<Step|null>(null)
  const [waiting,wait]=useState(false)
  const active=useRef(false),spent=useRef(false)
  const input=row.input
  const visible=useRef<any>(null)
  useLayoutEffect(()=>{
    const view={row,packet:JSON.stringify(row.input)}
    visible.current=view
    return ()=>{visible.current=null}
  },[row])
  useEffect(()=>{
    let alive=true
    permit(null);select(false);show(false);note('');display(null)
    if(matchingReview(input)&&currentProof(input.screen))
      void matchingBoard(input.destination).then(ok=>{if(alive)show(ok)}).catch(()=>{})
    return ()=>{alive=false}
  },[row])
  if(!available||!matchingReview(input))return null
  const armed=allowed?.row===row
  async function invoke(send:boolean){
    if(active.current||spent.current||busy||send&&(!armed||!selected))return
    const view=visible.current
    const current=()=>!!view&&visible.current===view&&view.row===row&&view.packet===JSON.stringify(input)
    if(!current()||!currentProof(input.screen)){
      select(false);permit(null);note('Recheck the form and review the answers again. Nothing was sent.')
      return
    }
    active.current=true;wait(true);note('')
    if(send)spent.current=true
    try{
      const outcome=await action(input,send?'send':'check',(frame:Step)=>{
        if(send&&active.current)display(old=>({...frame,image:frame.image||old?.image}))
      },current,allowed?.digest)
      if(outcome?.stoppedBeforeRequest){
        permit(null);select(false);spent.current=false
        note(outcome.stoppedBeforeRequest==='history'
          ?'Stopped before sending. Ascend could not verify the same account, workspace and prior applications. Refresh the workspace and review again. Nothing was uploaded or submitted.'
          :'Stopped before sending. Recheck the exact form, answers and documents. Nothing was uploaded or submitted.')
        return
      }
      const result=outcome.result
      if(!send){
        if(!current())return
        if(result?.ready===true&&outcome.digest)permit({row,digest:outcome.digest})
        else note('Prior attempts could not be verified. Nothing was sent.')
      }else if(result?.status===422&&result.preclaim===true){
        permit(null);select(false)
        if(result.verificationRequired){
          note('Stopped before upload. No application was sent. '+verificationNotice)
          return
        }
        spent.current=false
        note('Verification stopped before upload. No application was sent. Check the form and prior attempts again before deciding whether to submit.')
      }else{
        const ok=result?.reason==='confirmed'
        done(ok?'Employer acceptance verified.':'Stopped. Check the original application record. Do not resend.',ok?'Pipeline':'Today')
      }
    }catch{
      note(send?'Outcome unverified. Do not resend. Check the original application record.':'Could not verify prior attempts. Refresh the workspace and check your sign-in. Nothing was sent.')
    }finally{active.current=false;wait(false);display(null)}
  }
  return <div className={s.posting}>
    <b>One application only · {row.job.company} · Version 2</b>
    {!armed?<button className={s.btn} disabled={busy||waiting||spent.current} onClick={()=>invoke(false)}>Check prior attempts</button>:
      <><p>Only this reviewed application can be sent. Link this review to the eight prior attempts only if you found no receipt. Stay on this tab for the private browser. Greenhouse may ask you to complete a visual check. Approval covers one send only.</p>
        <label><input type="checkbox" checked={selected} disabled={waiting||busy||spent.current} onChange={e=>select(e.target.checked)}/>I reviewed this exact version and authorize one submission.</label>
        <button className={s.primary} disabled={!selected||waiting||busy||spent.current} onClick={()=>invoke(true)}>Submit this application once</button></>}
    {waiting&&!step&&<p role="status">Checking the reviewed application and prior submissions…</p>}
    {waiting&&step&&<CompletionView step={step}/>}
    {message&&<p role="status">{message}</p>}
  </div>
}
