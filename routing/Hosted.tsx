import {useEffect,useRef,useState,type ReactNode} from 'react'
import {HostedContext,ModelContext} from './ModelContext'
import {createRouter,plan} from './models.mjs'
import {prepare,project,dollars,clientWait} from './packet.mjs'
import {summary,cost} from './spending.mjs'
import s from './Hosted.module.css'

const pick:any=plan
const targets=[pick({task:'package',persona:'writer'}),pick({task:'package',persona:'critic'}),pick({task:'answer',persona:'writer'}),pick({task:'answer',persona:'writer',complex:true}),pick({task:'answer',persona:'writer',limit:165})]
async function digest(text:string){
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map(n=>n.toString(16).padStart(2,'0')).join('')
}
function connector(send:Function,root:AbortSignal){
  function open(route:any,options:any){
    const session=new AbortController()
    let used=false
    return {
      destroy(){session.abort()},
      async prompt(input:string,opts:any={}){
        if(used)throw Error('Start a new drafting session.')
        used=true
        const signal=AbortSignal.any([root,session.signal,options.signal,opts.signal].filter(Boolean))
        signal.throwIfAborted()
        let packet,spec
        try{
          packet=project(route,input)
          spec=prepare(packet)
          if(spec.route.model!==route.model||spec.route.effort!==route.effort)throw Error('Selection changed.')
        }catch(error:any){
          if(error?.code==='HOSTED_SIZE')throw error
          throw Object.assign(Error('Hosted preflight failed.'),{code:'HOSTED_INPUT'})
        }
        const result=await send(spec,packet,signal)
        signal.throwIfAborted()
        return result
      }
    }
  }
  return createRouter({device:(window as any).LanguageModel,allows:(r:any)=>r.task!=='tailoring',
    connectors:targets.map(({model,effort})=>({model,effort,open}))})
}
type Props={children:ReactNode,session:()=>Promise<any>,actor:string,autoEnable:boolean}
export default function Hosted({children,session,actor,autoEnable}:Props){
  const [provider,set]=useState<{models:ReturnType<typeof connector>,automatic:boolean}|null>(null)
  const models=provider?.models??null
  const [ledger,update]=useState<ReturnType<typeof summary>>(null)
  const [saving,save]=useState(false)
  const [ackError,warn]=useState(false)
  const preference='ascend.deviceOnly.'+actor
  const [notice,notify]=useState('')
  const [busy,wait]=useState(false)
  const [pending,show]=useState<any>(null)
  const [expired,setExpired]=useState(false)
  const controller=useRef<AbortController|null>(null)
  const active=useRef(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const current=useRef(session)
  current.current=session
  useEffect(()=>{
    let deviceOnly=false
    try{deviceOnly=!!sessionStorage.getItem(preference)}catch{}
    // Read pending alerts on every sign-in, even with the device-only preference.
    void loadStatus(deviceOnly?'device':'startup')
    return ()=>controller.current?.abort()
  },[actor,autoEnable])
  function record(row:any){
    const next=summary(row)
    if(!next)throw Error('Usage unavailable')
    update(prev=>prev&&BigInt(prev.spent)>BigInt(next.spent)?prev:
      {...next,seen:Math.max(next.seen,prev?.seen??0)})
  }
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
        {
          record(failure.spending)
          throw Object.assign(Error('Draft withheld'),{metered:failure.charge,limited:failure.discard==='output-limit'})
        }
      if(body.action==='dispatch'&&ref===body.ticket.id)
        throw Object.assign(Error('Check request'),{reference:ref})
      throw Error()
    }
    return response.json()
  }
  async function send(automatic:boolean,spec:any,packet:any,signal:AbortSignal){
    const mode=automatic?{automatic:true}:{}
    if(active.current)throw Error('Finish the current request.')
    active.current=true
    let sent=false
    try{
      const {route,wire,reserve}=spec
      const hash=await digest(JSON.stringify([route,wire]))
      // Each stage uses its own short-lived signed quote. Only manual
      // requests can wait for a click or request a new quote.
      let ticket
      for(;;){
        const quote=await request({action:'quote',...mode,hash,reserve,model:route.model},signal)
        signal.throwIfAborted()
        record(quote.spending)
        ticket=quote.ticket
        if(ticket.actor!==actor||ticket.hash!==hash||ticket.model!==route.model||ticket.reserve!==reserve||
          !Number.isSafeInteger(ticket.expires)||ticket.expires<=Date.now())throw Error()
        if(automatic){
          if(ticket.automatic!==true)throw Error()
          break
        }
        if(ticket.automatic!==undefined)throw Error()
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
          show({ticket,route,wire,finish,hasCareer:!!(packet.input?.career||packet.input?.evidence?.career)})
        })
        signal.throwIfAborted()
        if(choice==='cancel'){notify('Cancelled. Nothing sent to the provider.');throw Error('Cancelled')}
        if(choice==='send'&&Date.now()<ticket.expires)break
        if(choice!=='refresh')throw Error()
      }
      sent=true
      notify('Waiting for '+route.label+'…')
      const authorization=automatic?mode:{consent:'send-once'}
      const result=await request({action:'dispatch',...authorization,ticket,packet},signal)
      signal.throwIfAborted()
      if(result.id!==ticket.id||typeof result.value!=='string'||!(result.charge>0&&result.charge<=reserve))throw Error()
      record(result.spending)
      notify(route.label+' · '+cost(result.charge)+' counted.')
      return result.value
    }catch(e:any){
      if(!signal.aborted&&e.metered)notify((e.limited?'The response reached its output limit. ':'The response was unusable. ')+
        'No draft was saved. '+cost(e.metered)+' counted.')
      else if(!signal.aborted&&e.reference)notify('Check request '+e.reference+' before trying again. Uncertain charges stay reserved.')
      else if(!signal.aborted&&e.message!=='Cancelled')notify(sent?'Draft unavailable. Check usage before trying again. Uncertain charges stay reserved.':'Cannot reserve this request. Check permissions and pending charges.')
      throw e
    }finally{active.current=false}
  }
  function toggle(){
    try{
      if(models)sessionStorage.setItem(preference,'1')
      else sessionStorage.removeItem(preference)
    }catch{}
    if(models){controller.current?.abort();set(null);notify('Hosted AI off.');return}
    void loadStatus('manual')
  }
  async function loadStatus(intent:'device'|'startup'|'manual'){
    const requireAutomatic=autoEnable&&intent!=='device'
    controller.current?.abort()
    const c=new AbortController()
    controller.current=c
    wait(intent!=='device')
    try{
      const result=await request(requireAutomatic?{action:'status',automatic:true}:{action:'status'},c.signal)
      c.signal.throwIfAborted()
      record(result.spending)
      const automatic=result.automatic===true
      if(requireAutomatic&&!automatic)throw Error()
      if(intent==='device'||(intent==='startup'&&!automatic))return
      set({models:connector(send.bind(null,automatic),c.signal),automatic})
      notify(automatic?'Hosted AI is automatic. Drafting can incur charges.':'Hosted AI on. Review each request before sending.')
    }catch{if((requireAutomatic||intent==='manual')&&!c.signal.aborted)notify('Hosted drafting unavailable. Check access and pending charges.')}
    finally{if(!c.signal.aborted)wait(false)}
  }
  async function acknowledge(step:number){
    save(true)
    warn(false)
    try{
      const result=await request({action:'ack',step},AbortSignal.timeout(15000))
      record(result.spending)
    }catch{warn(true)}
    finally{save(false)}
  }
  const total=ledger&&<>Shared usage {cost(ledger.spent)}{ledger.unverified!=='0'&&
    <> including {cost(ledger.unverified)} unverified</>}. No spending limit. Next alert at ${(ledger.reached+1)*10}.</>
  const alert=ledger&&ledger.reached>ledger.seen&&<div className={s.alert} role="alert">
    <strong>Hosted AI spending reached ${(ledger.seen+1)*10}.</strong>
    <button type="button" disabled={saving} onClick={()=>acknowledge(ledger.seen+1)}>Dismiss ${(ledger.seen+1)*10} alert</button>
    {ackError&&<span>Could not dismiss. Try again later.</span>}
  </div>
  return <ModelContext.Provider value={models}>
    <section className={s.bar} aria-label="Drafting provider">
      <button type="button" onClick={toggle} disabled={busy} aria-pressed={!!models}>{models?'Use on-device AI':'Enable hosted drafting'}</button>
      <span role="status">{busy?'Checking hosted AI…':notice||'On-device AI'}</span>
      {ledger&&<span>{total}</span>}
      {!pending&&alert}
    </section>
    <HostedContext.Provider value={{automatic:provider?.automatic??false,alert:pending?null:alert}}>
      {children}
    </HostedContext.Provider>
    <dialog ref={dialog} className={s.modal} aria-labelledby="draft-consent" onCancel={e=>{e.preventDefault();pending?.finish('cancel')}}>
      {pending&&<>
        <h2 id="draft-consent">Review before sending</h2>
        <p>{pending.route.provider==='google'?'Google':'OpenAI'} · {pending.route.model} · {pending.route.effort} · {pending.route.task} {pending.route.persona}</p>
        <p>One request, up to <b>{dollars(pending.ticket.reserve)}</b>. {total}</p>
        {alert}
        {pending.hasCareer&&<p>Includes selected career evidence, its limits and your writing preferences. Check the examples before sending.</p>}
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
