import {useEffect,useRef,useState} from 'react'
import {viewerMessage,viewerParent,viewerReply} from './viewer-state.mjs'
import s from './Workspace.module.css'
import css from './PrivatePractice.module.css'

type Reply={status:number,held:boolean,receiptPaused:boolean,prior:boolean,tracking:string,current:()=>boolean,viewer:any}
type Request=(command:{action:string},signal:AbortSignal)=>Promise<Reply>
const failure='Viewer access stopped. No application was submitted from this view.'
const labels={
  changed:'The public page changed. The viewer stopped.',
  verification:'The page could not be verified. The viewer stopped.',
  human:'A verification step could not be displayed. The viewer stopped.',
  login:'This page requires sign-in. The viewer stopped.',
  email:'This page requires email verification. The viewer stopped.',
  inactive:'No temporary viewer is active.',
  closed:'Temporary viewer closed.'
}
function checked(reply:Reply,mode:string){
  if(!reply.current()||reply.status!==200||reply.held!==true||reply.receiptPaused!==true||
     reply.tracking!=='unverified'||reply.prior!==true||!viewerReply(reply.viewer,mode))throw Error()
  return reply.viewer
}

// A ticket stays inside this closure until delivery. Never persist it, put it in the iframe
// URL, or accept an address from the frame. Only the server can select the viewer origin.
export default function TemporaryViewer({request}:{request:Request}){
  const frame=useRef<HTMLIFrameElement>(null)
  const active=useRef<{loaded:()=>void,check:()=>void,stop:(manual:boolean)=>void}|null>(null)
  const [checking,mark]=useState(false)
  const [result,report]=useState('')
  const [note,say]=useState('')
  const [src,mount]=useState('')
  const [busy,setBusy]=useState(false)
  const [closing,closingNow]=useState(false)
  const [connected,show]=useState(false)
  useEffect(()=>()=>active.current?.stop(false),[])
  function open(){
    if(active.current||document.hidden||closing)return
    if(window.top!==window||location.origin!==viewerParent){
      say('Open the signed-in Ascend site in its own tab to use the viewer.')
      return
    }
    const controller=new AbortController()
    let origin='',pending='',sentAt=0,deadline=Date.now()+118000,lastCheck=()=>true
    let testing=false
    let waiting=false,renewing=false,loaded=false,ended=false
    const timer=setInterval(tick,250)
    const hide=()=>{if(document.hidden)stop(false)}
    const leave=()=>stop(false)
    function clear(){
      ended=true
      active.current=null
      pending=''
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange',hide)
      window.removeEventListener('message',message)
      window.removeEventListener('pagehide',leave)
      report('')
      mark(false)
      show(false)
      mount('')
      setBusy(false)
    }
    function stop(manual:boolean,reason=failure){
      if(ended)return
      clear()
      closingNow(true)
      say(manual?'Closing temporary viewer…':reason)
      // Access also expires independently at the host if shutdown cannot be confirmed.
      void request({action:'viewer-close'},AbortSignal.timeout(25000)).then(r=>{
        const v=checked(r,'close')
        if(v.state!=='closed'&&v.state!=='inactive')throw Error()
        if(manual)say(labels.closed)
      }).catch(()=>say('Viewer disconnected. Shutdown could not be confirmed. Access expires automatically.'))
        .finally(()=>closingNow(false))
    }
    function valid(){
      return !ended&&!document.hidden&&lastCheck()&&Date.now()<deadline
    }
    function send(){
      if(!valid()||!pending||!frame.current?.contentWindow||frame.current.src!==origin+'/')return stop(false)
      waiting=true
      sentAt=Date.now()
      deadline=sentAt+8000
      frame.current.contentWindow.postMessage({type:'ascend-viewer-ticket',ticket:pending},origin)
      pending=''
    }
    function message(event:MessageEvent){
      const type=viewerMessage(event,frame.current?.contentWindow,origin)
      if(!type)return
      if(type==='stopped'||!waiting||!valid())return stop(false)
      waiting=false
      deadline=sentAt+22000
      show(true)
      say('Temporary viewer connected.')
    }
    async function obtain(mode:'open'|'renew'){
      renewing=true
      try{
        const r=await request({action:'viewer-'+mode},controller.signal)
        if(ended)return
        const v=checked(r,mode)
        if(!valid())return stop(false)
        if(v.state!=='ready'){
          const reason=labels[v.state]||failure
          if(v.state==='inactive'||v.state==='closed'){clear();say(reason);return}
          return stop(false,reason)
        }
        if(origin&&v.origin!==origin)return stop(false)
        lastCheck=r.current
        pending=v.ticket
        if(mode==='renew')send()
        else{
          origin=v.origin
          deadline=Date.now()+10000
          mount(origin+'/')
        }
      }catch{stop(false)}
      finally{renewing=false}
    }
    async function check(){
      if(testing||!loaded||!valid()||!sentAt||!origin||frame.current?.src!==origin+'/')return
      testing=true
      mark(true)
      report('Checking the connection to this form…')
      try{
        const r=await request({action:'viewer-check'},AbortSignal.any([controller.signal,AbortSignal.timeout(14000)]))
        if(ended)return
        const v=checked(r,'check')
        if(!valid()||frame.current?.src!==origin+'/'||v.state==='held'&&v.origin!==origin)return stop(false)
        report(v.state==='held'
          ?'Connected to this form. Both submission holds stopped automatic completion before any details were entered.'
          :'The connection could not be verified. No details were entered.')
      }catch{if(!ended)stop(false)}
      finally{testing=false;if(!ended)mark(false)}
    }
    function tick(){
      if(!valid())return stop(false)
      if(!renewing&&!waiting&&sentAt&&Date.now()-sentAt>=10000)void obtain('renew')
    }
    active.current={stop,check,loaded(){
      if(loaded)return stop(false)
      loaded=true
      send()
    }}
    document.addEventListener('visibilitychange',hide)
    window.addEventListener('pagehide',leave)
    window.addEventListener('message',message)
    say('Opening temporary viewer…')
    setBusy(true)
    void obtain('open')
  }
  return <section className={css.panel} aria-label="Temporary Greenhouse viewer">
    <strong>Temporary viewer · Submissions paused</strong>
    <p>Open the blank public page in a private browser for up to 15 minutes of metered time.
      If a visual check appears, only you can respond inside the viewer. Sign-in and email codes are unavailable here.</p>
    <p>Switching tabs or leaving this review disconnects the viewer. The earlier attempt stays locked.
      This viewer cannot enter your details, upload files or submit.</p>
    <div className={css.tools}>
      {busy?<button type="button" className={s.btn} onClick={e=>{if(e.isTrusted)active.current?.stop(true)}}>Close temporary viewer</button>
        :<button type="button" className={s.btn} disabled={closing} onClick={e=>{if(e.isTrusted)open()}}>Open temporary viewer</button>}
      {connected&&<button type="button" className={s.btn} disabled={checking}
        onClick={e=>{if(e.isTrusted)active.current?.check()}}>Check automatic completion</button>}
    </div>
    <p role="status">{note}</p>
    {connected&&<p role="status">{result||'Check whether the submission service can reach this blank form. This does not confirm verification or delivery.'}</p>}
    {src&&<iframe title="Private Greenhouse viewer" ref={frame} src={src} referrerPolicy="no-referrer"
      sandbox="allow-scripts allow-same-origin" allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; display-capture 'none'"
      onLoad={()=>active.current?.loaded()} onError={()=>active.current?.stop(false)}
      style={{display:'block',width:'100%',height:connected?'clamp(320px,65vh,680px)':0,
        border:0,visibility:connected?'visible':'hidden'}}/>}
  </section>
}
