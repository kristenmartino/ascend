import CompletionView,{type Step} from './CompletionView'
import {useEffect,useRef,useState} from 'react'
import {matchingReview,matchingBoard} from './release-window.mjs'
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
  useEffect(()=>{
    let alive=true
    permit(null);select(false);show(false);note('');display(null)
    if(matchingReview(input)&&currentProof(input.screen))
      void matchingBoard(input.destination).then(ok=>{if(alive)show(ok)}).catch(()=>{})
    return ()=>{alive=false}
  },[row])
  if(!available||!matchingReview(input))return null
  const armed=allowed===row
  async function invoke(send:boolean){
    if(active.current||spent.current||busy||!currentProof(input.screen)||send&&(!armed||!selected))return
    active.current=true;wait(true);note('')
    if(send)spent.current=true
    try{
      const result=await action(input,send?'send':'check',(frame:Step)=>{
        if(send&&active.current)display(old=>({...frame,image:frame.image||old?.image}))
      })
      if(!send){
        if(result?.ready===true)permit(row)
        else note('Permission is closed. Nothing was sent.')
      }else if(result?.status===422&&result.preclaim===true){
        permit(null);select(false);spent.current=false
        note('Verification stopped before upload. This request did not use permission. Check the form and permission again before deciding whether to submit.')
      }else{
        const ok=result?.reason==='confirmed'
        done(ok?'Employer acceptance verified.':'Stopped. Check the original application record. Do not resend.',ok?'Pipeline':'Today')
      }
    }catch{
      note(send?'Outcome unverified. Do not resend. Check the original application record.':'Permission unavailable. Nothing was sent.')
    }finally{active.current=false;wait(false);display(null)}
  }
  return <div className={s.posting}>
    <b>One application only · {row.job.company} · Version 2</b>
    {!armed?<button className={s.btn} disabled={busy||waiting||spent.current} onClick={()=>invoke(false)}>Check one-time permission</button>:
      <><p>Only this reviewed application can be sent. All other submissions remain paused. Once the upload is authorized, this permission cannot be reused.</p>
        <label><input type="checkbox" checked={selected} disabled={waiting||busy||spent.current} onChange={e=>select(e.target.checked)}/>I reviewed this exact version and authorize one submission.</label>
        <button className={s.primary} disabled={!selected||waiting||busy||spent.current} onClick={()=>invoke(true)}>Submit this application once</button></>}
    {waiting&&step&&<CompletionView step={step}/>}
    {message&&<p role="status">{message}</p>}
  </div>
}
