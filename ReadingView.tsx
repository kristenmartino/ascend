import {useEffect,useRef,useState} from 'react'
import {viewReply} from './reading-state.mjs'
import s from './Workspace.module.css'
import css from './PrivatePractice.module.css'

const labels:Record<string,string>={
  changed:'The form no longer matches all six approved questions. Review is on hold.',
  verification:'Greenhouse requires a separate verification step. This view has stopped.',
  closed:'Private reading view closed.',
  inactive:'No reading view is open for this sign-in and review.',
  expired:'This view is out of date. Check the six questions again.',
  unavailable:'The private view could not be verified. Check the original record before continuing.'
}
type Reply={current:()=>boolean,view:any,status:number,held:boolean,receiptPaused:boolean,prior:boolean,tracking:string}
type Command={action:string,frame?:string,direction?:string}

export default function ReadingView({request}:{request:(cmd:Command,signal:AbortSignal)=>Promise<Reply>}){
  const active=useRef<AbortController|null>(null)
  const [busy,wait]=useState('')
  const [page,show]=useState<Reply|null>(null)
  const [note,say]=useState('')
  useEffect(()=>()=>{active.current?.abort();active.current=null},[])
  useEffect(()=>{
    if(!page)return
    const until=Date.now()+120000
    const clear=()=>{
      if(document.hidden||!page.current()||Date.now()>=until){
        show(null)
        say(labels.expired)
      }
    }
    const timer=setInterval(clear,1000)
    document.addEventListener('visibilitychange',clear)
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',clear)}
  },[page])
  async function run(trusted:boolean,mode:string,direction?:'up'|'down'){
    if(!trusted||active.current||document.hidden)return
    const command:Command={action:'view-'+mode}
    if(mode==='scroll'){
      if(!page?.current()||(direction==='up'?page.view.atTop:page.view.atBottom))return
      command.frame=page.view.frame
      command.direction=direction
    }
    const controller=new AbortController()
    active.current=controller
    wait(mode)
    show(null)
    say('')
    try{
      const reply=await request(command,controller.signal)
      if(controller.signal.aborted)return
      if(document.hidden||!reply.current()||reply.status!==200||reply.held!==true||reply.receiptPaused!==true||
        reply.prior!==true||reply.tracking!=='unverified'||!viewReply(reply.view,mode,command.frame))throw Error()
      if(reply.view.state==='ready'){
        show(reply)
        say('All six questions match approved version 2. Checked at '+new Date().toLocaleTimeString()+'.')
      }else say(labels[reply.view.state])
    }catch{
      if(!controller.signal.aborted)say(labels.unavailable)
    }finally{
      if(active.current===controller){active.current=null;wait('')}
    }
  }
  return <section className={css.panel} aria-label="Greenhouse question review">
    <strong>Greenhouse questions · Read only</strong>
    <p>Read the six questions and choices from a blank copy of this posting. Your earlier attempt remains on hold.
      This view cannot resume it, enter answers or submit. Opening uses up to 15 minutes of metered browser time.</p>
    <div className={css.tools}>
      {!page&&<button type="button" className={s.btn} disabled={!!busy}
        onClick={e=>void run(e.isTrusted,'open')}>Open reading view</button>}
      <button type="button" className={s.btn} disabled={!!busy}
        onClick={e=>void run(e.isTrusted,'read')}>Check six questions</button>
      <button type="button" className={s.btn} disabled={!!busy}
        onClick={e=>void run(e.isTrusted,'close')}>Close reading view</button>
    </div>
    <p role="status">{busy?(busy==='close'?'Closing reading view…':'Checking the questions and your access…'):note}</p>
    {page&&<>
      <div className={css.viewport}>
        <img draggable={false} width={960} height={600} src={'data:image/jpeg;base64,'+page.view.image}
          alt="Read-only Greenhouse questions and choices. Your approved responses remain in the application review."/>
      </div>
      <div className={css.tools}>
        <button type="button" className={s.btn} disabled={page.view.atTop}
          onClick={e=>void run(e.isTrusted,'scroll','up')}>Scroll up</button>
        <button type="button" className={s.btn} disabled={page.view.atBottom}
          onClick={e=>void run(e.isTrusted,'scroll','down')}>Scroll down</button>
      </div>
    </>}
  </section>
}
