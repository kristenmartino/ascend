import {useEffect,useRef,useState,type ReactNode} from 'react'
import {ModelContext} from './ModelContext'
import {createRouter,plan} from './models.mjs'
import {prepare,project,dollars,cap,clientWait} from './packet.mjs'
import s from './Hosted.module.css'

const pick:any=plan
const targets=[pick({task:'package',persona:'critic'}),pick({task:'answer',persona:'writer'}),pick({task:'answer',persona:'writer',complex:true}),pick({task:'answer',persona:'writer',limit:165})]
async function digest(text:string){
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map(n=>n.toString(16).padStart(2,'0')).join('')
}
function connector(send:Function,root:AbortSignal){
  let left=8
  function open(route:any,options:any){
    const session=new AbortController()
    let used=false
    return {
      destroy(){session.abort()},
      async prompt(input:string,opts:any={}){
        if(used||left<1)throw Error('Start a new drafting session.')
        used=true
        const signal=AbortSignal.any([root,session.signal,options.signal,opts.signal].filter(Boolean))
        signal.throwIfAborted()
        const packet=project(route,input)
        const spec=prepare(packet)
        if(spec.route.model!==route.model||spec.route.effort!==route.effort)throw Error('Selection changed.')
        const result=await send(spec,packet,signal,()=>{if(left<1)throw Error('Session complete.');left--})
        signal.throwIfAborted()
        return result
      }
    }
  }
  return createRouter({device:(window as any).LanguageModel,allows:(r:any)=>r.task!=='tailoring',
    connectors:targets.map(({model,effort})=>({model,effort,open}))})
}
type Props={children:ReactNode,session:()=>Promise<any>,actor:string}
export default function Hosted({children,session,actor}:Props){
  const [models,set]=useState<any>(null)
  const [notice,notify]=useState('')
  const [busy,wait]=useState(false)
  const [pending,show]=useState<any>(null)
  const [expired,setExpired]=useState(false)
  const controller=useRef<AbortController|null>(null)
  const active=useRef(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const current=useRef(session)
  current.current=session
  useEffect(()=>()=>controller.current?.abort(),[])
  useEffect(()=>{
    if(!pending)return
    const el=dialog.current!
    el.showModal()
    const timer=setTimeout(()=>setExpired(true),Math.max(0,pending.ticket.expires-Date.now()))
    return ()=>{clearTimeout(timer);el.close()}
  },[pending])
  async function request(body:any,signal:AbortSignal){
    const auth=await current.current()
    if(auth.user.id!==actor||!auth.access_token)throw Error()
    signal.throwIfAborted()
    const response=await fetch('/api/draft',{method:'POST',redirect:'error',cache:'no-store',credentials:'omit',
      signal:AbortSignal.any([signal,AbortSignal.timeout(clientWait(body))]),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token},body:JSON.stringify(body)})
    if(!response.ok){
      const failure=await response.json().catch(()=>null)
      const ref=failure?.id
      if(body.action==='dispatch'&&response.status===422&&ref===body.ticket.id&&failure.settled===true&&
        Number.isSafeInteger(failure.charge)&&failure.charge>0&&failure.charge<=body.ticket.reserve)
        throw Object.assign(Error('Draft withheld'),{metered:failure.charge,limited:failure.discard==='output-limit'})
      if(body.action==='dispatch'&&ref===body.ticket.id)
        throw Object.assign(Error('Check request'),{reference:ref})
      throw Error()
    }
    return response.json()
  }
  async function send(spec:any,packet:any,signal:AbortSignal,count:Function){
    if(active.current)throw Error('Finish the current request.')
    active.current=true
    let sent=false
    try{
      const {route,wire,reserve}=spec
      const hash=await digest(JSON.stringify([route,wire]))
      // Keep the in-memory stage while the user is away. Expiry grants no
      // consent. Only a separate user action can request a new quote.
      let ticket
      for(;;){
        const quote=await request({action:'quote',hash,reserve,model:route.model},signal)
        signal.throwIfAborted()
        ticket=quote.ticket
        if(ticket.actor!==actor||ticket.hash!==hash||ticket.model!==route.model||ticket.reserve!==reserve||
          !Number.isSafeInteger(ticket.expires)||ticket.expires<=Date.now())throw Error()
        const choice=await new Promise<'cancel'|'refresh'|'send'>(resolve=>{
          let done=false
          function finish(action:'cancel'|'refresh'|'send'){
            if(done)return
            // Background tabs can delay timers. Never spend a late click.
            if(action==='send'&&Date.now()>=ticket.expires){setExpired(true);return}
            done=true
            signal.removeEventListener('abort',cancel)
            show(null)
            resolve(action)
          }
          function cancel(){finish('cancel')}
          signal.addEventListener('abort',cancel,{once:true})
          setExpired(false)
          show({ticket,available:quote.available,route,wire,finish})
        })
        signal.throwIfAborted()
        if(choice==='cancel'){notify('Cancelled. Nothing sent to the provider.');throw Error('Cancelled')}
        if(choice==='send'&&Date.now()<ticket.expires)break
        if(choice!=='refresh')throw Error()
      }
      count()
      sent=true
      notify('Waiting for '+route.label+'…')
      const result=await request({action:'dispatch',consent:'send-once',ticket,packet},signal)
      signal.throwIfAborted()
      if(result.id!==ticket.id||typeof result.value!=='string'||!(result.charge>0&&result.charge<=reserve))throw Error()
      notify(route.label+' · '+dollars(result.charge)+' counted against the shared limit.')
      return result.value
    }catch(e:any){
      if(!signal.aborted&&e.metered)notify((e.limited?'The response reached its output limit. ':'The response was unusable. ')+
        'No draft was saved. '+(e.metered/10000000).toFixed(7).replace(/0+$/,'').replace(/\.$/,'')+' USD counted against the shared limit.')
      else if(!signal.aborted&&e.reference)notify('Check request '+e.reference+' before trying again. Uncertain charges stay reserved.')
      else if(!signal.aborted&&e.message!=='Cancelled')notify(sent?'Draft unavailable. Check usage before trying again. Uncertain charges stay reserved.':'Cannot reserve this request. Check permissions and budget.')
      throw e
    }finally{active.current=false}
  }
  async function toggle(){
    controller.current?.abort()
    if(models){set(null);notify('Hosted AI off.');return}
    const c=new AbortController()
    controller.current=c
    wait(true)
    try{
      const {available}=await request({action:'status'},c.signal)
      c.signal.throwIfAborted()
      if(!(available>0))throw Error()
      set(connector(send,c.signal))
      notify(dollars(available)+' available. Review each request before sending.')
    }catch{notify('Hosted drafting unavailable. Check your access and the shared spending limit.')}
    finally{wait(false)}
  }
  return <ModelContext.Provider value={models}>
    <section className={s.bar} aria-label="Drafting provider">
      <button type="button" onClick={toggle} disabled={busy} aria-pressed={!!models}>{models?'Use on-device AI':'Enable hosted drafting'}</button>
      <span role="status">{notice||'On-device AI · Hosted requests require separate approval.'}</span>
    </section>
    {children}
    <dialog ref={dialog} className={s.modal} aria-labelledby="draft-consent" onCancel={e=>{e.preventDefault();pending?.finish('cancel')}}>
      {pending&&<>
        <h2 id="draft-consent">Review before sending</h2>
        <p>{pending.route.provider==='google'?'Google':'OpenAI'} · {pending.route.model} · {pending.route.effort} · {pending.route.task} {pending.route.persona}</p>
        <p>One request, up to <b>{dollars(pending.ticket.reserve)}</b>. Shared balance {dollars(pending.available)} of {dollars(cap)}. No automatic refill.</p>
        <p>The provider receives the text below. Review it for private details. Storage is disabled for this request. Provider retention policies may still apply. No application will be submitted.</p>
        <pre dir="ltr" tabIndex={0} aria-label="Exact provider request">{pending.wire}</pre>
        {expired&&<p role="status">This quote expired. Your draft is still here. Refresh the quote, then review the request again before sending.</p>}
        <footer>
          {expired&&<button type="button" onClick={()=>pending.finish('refresh')}>Refresh quote</button>}
          <button type="button" autoFocus onClick={()=>pending.finish('cancel')}>Cancel</button>
          {!expired&&<button type="button" onClick={e=>{if(e.detail<2)pending.finish('send')}}>Send once</button>}
        </footer>
      </>}
    </dialog>
  </ModelContext.Provider>
}
