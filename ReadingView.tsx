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
const liveLabels:Record<string,string>={
  ...labels,
  human:'Greenhouse displayed a human verification prompt. The view stopped before showing it.',
  login:'Greenhouse requested sign-in. The view stopped. Do not enter credentials here.',
  email:'Greenhouse requested email verification. The view stopped. Do not enter a code here.',
  verification:'The browser could not verify the public page. No action from you has been confirmed.',
  closed:'Live page closed.',
  inactive:'No live page is open for this sign-in and review.',
  expired:'The image expired. Refresh the live view to check the same page.'
}
type Reply={current:()=>boolean,view?:any,live?:any,status:number,held:boolean,receiptPaused:boolean,prior:boolean,tracking:string}
type Command={action:string,frame?:string,direction?:string}

export default function ReadingView({request,live=false}:{live?:boolean,request:(cmd:Command,signal:AbortSignal)=>Promise<Reply>}){
  const messages=live?liveLabels:labels
  const active=useRef<AbortController|null>(null)
  const [busy,wait]=useState('')
  const [page,show]=useState<Reply|null>(null)
  const [note,say]=useState('')
  const frame=live?page?.live:page?.view
  useEffect(()=>()=>{active.current?.abort();active.current=null},[])
  useEffect(()=>{
    if(!page)return
    const until=Date.now()+(live?30000:120000)
    const clear=()=>{
      if(document.hidden||!page.current()||Date.now()>=until){
        show(null)
        say(messages.expired)
      }
    }
    const timer=setInterval(clear,1000)
    document.addEventListener('visibilitychange',clear)
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',clear)}
  },[page,live,messages])
  async function run(trusted:boolean,mode:string,direction?:'up'|'down'){
    if(!trusted||active.current||document.hidden)return
    const command:Command={action:(live?'live-':'view-')+mode}
    if(mode==='scroll'){
      if(!page?.current()||(direction==='up'?frame.atTop:frame.atBottom))return
      command.frame=frame.frame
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
      const result=live?reply.live:reply.view
      if(document.hidden||!reply.current()||Object.hasOwn(reply,live?'view':'live')||reply.status!==200||reply.held!==true||reply.receiptPaused!==true||
        reply.prior!==true||reply.tracking!=='unverified'||!viewReply(result,mode,command.frame,live))throw Error()
      if(result.state==='ready'){
        show(reply)
        say((live?'Blank page captured at ':'All six questions match approved version 2. Checked at ')+new Date().toLocaleTimeString()+'.')
      }else say(messages[result.state])
    }catch{
      if(!controller.signal.aborted)say(messages.unavailable)
    }finally{
      if(active.current===controller){active.current=null;wait('')}
    }
  }
  return <section className={css.panel} aria-label={live?'Live Greenhouse page':'Greenhouse question review'}>
    {live?<><strong>Live Greenhouse page · Read only</strong>
      <p>View the public posting in a private browser for up to 15 minutes of metered time.
        Refresh reconnects to the same page. The earlier attempt stays locked.
        You can scroll only. The view stops at a verification prompt and cannot answer it or submit.</p>
    </>:<>
    <strong>Greenhouse questions · Read only</strong>
    <p>Read the six questions and choices from a blank copy of this posting. Your earlier attempt remains on hold.
      This view cannot resume it, enter answers or submit. Opening uses up to 15 minutes of metered browser time.</p></>}
    <div className={css.tools}>
      {!page&&<button type="button" className={s.btn} disabled={!!busy}
        onClick={e=>void run(e.isTrusted,'open')}>{live?'Open live page':'Open reading view'}</button>}
      <button type="button" className={s.btn} disabled={!!busy}
        onClick={e=>void run(e.isTrusted,'read')}>{live?'Refresh live view':'Check six questions'}</button>
      <button type="button" className={s.btn} disabled={!!busy}
        onClick={e=>void run(e.isTrusted,'close')}>{live?'Close live page':'Close reading view'}</button>
    </div>
    <p role="status">{busy?live?(busy==='close'?'Closing live page…':'Checking the live page and your access…'):(busy==='close'?'Closing reading view…':'Checking the questions and your access…'):note}</p>
    {page&&<>
      <div className={css.viewport}>
        <img draggable={false} width={960} height={600} src={'data:image/jpeg;base64,'+frame.image}
          alt={live?'Read-only view of the public Greenhouse posting.':'Read-only Greenhouse questions and choices. Your approved responses remain in the application review.'}/>
      </div>
      <div className={css.tools}>
        <button type="button" className={s.btn} disabled={frame.atTop}
          onClick={e=>void run(e.isTrusted,'scroll','up')}>{live?'Scroll page up':'Scroll up'}</button>
        <button type="button" className={s.btn} disabled={frame.atBottom}
          onClick={e=>void run(e.isTrusted,'scroll','down')}>{live?'Scroll page down':'Scroll down'}</button>
      </div>
    </>}
  </section>
}
