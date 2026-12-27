import {useEffect,useRef,useState} from 'react'
import {validPractice,width,height} from './rehearsal-state.mjs'
import s from './Workspace.module.css'
import p from './PrivatePractice.module.css'

const labels={
  inactive:'No practice browser is running for this sign-in.',
  starting:'The browser is starting. Check again shortly.',
  prompt:'Choose Continue rehearsal in the image. Only that button is active.',
  complete:'Rehearsal complete. The fictional form finished automatically. No real application was sent.',
  unavailable:'The rehearsal could not be verified. Check its status or close it.',
  closed:'The practice browser is closed.'
}
const progress={open:'Starting the private browser…',read:'Checking the rehearsal…',
  click:'Waiting for the practice result…',close:'Closing the practice browser…'}
type Mode=keyof typeof progress
type State={state:keyof typeof labels,frame?:string,image?:string}
export default function PrivatePractice({request,busy}:{request:(body:object,signal:AbortSignal)=>Promise<unknown>,busy:boolean}){
  const [view,set]=useState<State>()
  const [mode,wait]=useState<Mode>()
  const ongoing=useRef<AbortController|null>(null)
  const active=useRef(true)
  const displayed=useRef<string|undefined>(undefined)
  const used=useRef<string|undefined>(undefined)
  const [loaded,ready]=useState(false)
  useEffect(()=>{
    active.current=true
    function hide(){
      if(document.hidden){
        displayed.current=undefined
        ready(false)
        set(undefined)
      }
    }
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      active.current=false
      ongoing.current?.abort()
      document.removeEventListener('visibilitychange',hide)
    }
  },[])
  const locked=busy||!!mode
  async function run(action:Mode,event:React.MouseEvent<HTMLButtonElement>){
    if(locked||!event.isTrusted||ongoing.current||!active.current||document.hidden)return
    let body:object={mode:action}
    if(action==='click'){
      if(!loaded||view?.state!=='prompt'||!view.frame||view.frame!==displayed.current||view.frame===used.current)return
      const r=event.currentTarget.parentElement?.getBoundingClientRect()
      if(!r||r.width<1||r.height<1)return
      const x=event.detail===0?480:Math.floor(width*(event.clientX-r.left)/r.width)
      const y=event.detail===0?390:Math.floor(height*(event.clientY-r.top)/r.height)
      if(x<260||x>=700||y<352||y>=428)return
      used.current=view.frame
      body={mode:action,frame:view.frame,x,y}
    }
    const token=new AbortController()
    ongoing.current=token
    wait(action)
    ready(false)
    set(undefined)
    displayed.current=undefined
    try{
      const result=await request(body,token.signal) as State
      if(!validPractice(result,action)||result.state==='prompt'&&result.frame===used.current)throw Error()
      if(active.current&&!document.hidden&&!token.signal.aborted){
        displayed.current=result.frame
        set(result)
      }
    }catch{
      if(active.current&&!token.signal.aborted)set({state:'unavailable'})
    }finally{
      ongoing.current=null
      if(active.current)wait(undefined)
    }
  }
  return <details className={p.panel} onToggle={e=>{
    if(!e.currentTarget.open){displayed.current=undefined;ready(false);set(undefined)}
  }}>
    <summary>Private browser rehearsal</summary>
    <p>Try a fictional form in an isolated browser. It cannot access your application or contact an employer.
      Browser time is metered for up to 15 minutes. Close the rehearsal when finished.</p>
    <div className={p.tools}>
      <button type="button" className={s.btn} disabled={locked||['prompt','complete','starting'].includes(view?.state||'')}
        onClick={e=>void run('open',e)}>Start rehearsal</button>
      <button type="button" className={s.btn} disabled={locked}
        onClick={e=>void run('read',e)}>Check rehearsal</button>
      <button type="button" className={s.btn} disabled={locked}
        onClick={e=>void run('close',e)}>Close rehearsal</button>
    </div>
    <p role="status" aria-live="polite">{mode?progress[mode]:view&&labels[view.state]}</p>
    {view?.state==='prompt'&&!locked&&<div className={p.display} key={view.frame}>
      <img width={width} height={height} alt="Fiction Labs practice form. Choose Continue rehearsal to finish the sample."
        draggable={false} src={'data:image/jpeg;base64,'+view.image}
        onLoad={e=>{
          if(e.currentTarget.naturalWidth===width&&e.currentTarget.naturalHeight===height&&displayed.current===view.frame)ready(true)
          else set({state:'unavailable'})
        }} onError={()=>set({state:'unavailable'})}/>
      <button type="button" aria-label="Continue rehearsal" disabled={!loaded} onClick={e=>void run('click',e)}/>
    </div>}
  </details>
}
