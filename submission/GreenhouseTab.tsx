import {companionId as leverId} from './selected-tab.mjs'
import {useEffect,useRef,useState} from 'react'
import {configured,greenhouseId,observeGreenhouse} from './greenhouse-tab.mjs'
import {matchingBoard} from '../release-window.mjs'
import s from '../Workspace.module.css'

const copy={
  idle:'Select the Greenhouse tab using Ascend · Greenhouse window in Chrome’s Extensions menu. Then return to Ascend.',
  checking:'Checking the selected tab and the original attempt…',
  selected:'The selected tab matches the posting address. This does not verify an application or receipt.',
  requested:'Tab switch requested. This checks only the address. Do not fill or submit the form.',
  expired:'The tab selection expired. No application action was taken.',
  unavailable:'No matching tab. Check that the helper is installed and you selected the exact posting. Do not resend.'
}

export default function GreenhouseTab({url,read,busy}:any){
  const [state,set]=useState<keyof typeof copy>('idle')
  const observer=useRef<ReturnType<typeof observeGreenhouse>|null>(null)
  const readCurrent=useRef(read)
  readCurrent.current=read
  const controller=useRef<AbortController|null>(null)
  const away=useRef(false),requested=useRef(false)
  function release(){
    observer.current?.close()
    observer.current=null
    controller.current?.abort()
    controller.current=null
    away.current=requested.current=false
  }
  useEffect(()=>{
    const stop=()=>{release();set('idle')}
    const hide=()=>{
      if(!document.hidden){back();return}
      if(requested.current)away.current=true
      else stop()
    }
    const leave=()=>{if(requested.current)away.current=true}
    const back=()=>{
      if(!away.current||!document.hasFocus()||document.hidden)return
      stop()
      void readCurrent.current()
    }
    const exits=['pagehide','ascend-leave-review','popstate','hashchange']
    exits.forEach(name=>window.addEventListener(name,stop))
    document.addEventListener('visibilitychange',hide)
    window.addEventListener('blur',leave)
    window.addEventListener('focus',back)
    return ()=>{
      exits.forEach(name=>window.removeEventListener(name,stop))
      document.removeEventListener('visibilitychange',hide)
      window.removeEventListener('blur',leave)
      window.removeEventListener('focus',back)
      release()
    }
  },[url])
  if(!configured()||Object.is(greenhouseId,leverId))return null
  function active(){
    return window===window.top&&location.href==='https://ascend.kristenmartino.ai/'&&
      !document.hidden&&document.hasFocus()
  }
  function select(event:any){
    if(!event.isTrusted||event.type!=='click'||event.detail>1||busy||!configured())return
    if(observer.current){release();set('idle');return}
    const runtime=(window as any).chrome?.runtime
    if(!active()||!runtime?.connect){set('unavailable');return}
    const guard=new AbortController()
    controller.current=guard
    const view=observeGreenhouse({
      signal:guard.signal,active,
      read:async()=>await matchingBoard(url)&&!guard.signal.aborted&&active()&&await readCurrent.current()===true,
      connect:options=>{
        const port=runtime.connect(greenhouseId,options)
        port.onDisconnect.addListener(()=>{void runtime.lastError})
        return port
      },
      show:next=>{
        if(next==='expired'||next==='unavailable')release()
        requested.current=next==='requested'
        set(next)
      }
    })
    if(!guard.signal.aborted)observer.current=view
  }
  return <section aria-label="Selected Greenhouse tab">
    <p role="status">{copy[state]}</p>
    <button type="button" className={s.btn} onClick={e=>select(e.nativeEvent)}
      disabled={busy||state==='checking'}>{['requested','selected'].includes(state)?'Disconnect tab':'Check selected Greenhouse tab'}</button>
    {state==='selected'&&<button type="button" className={s.btn} disabled={busy}
      onClick={e=>{if(!busy)void observer.current?.focus(e.nativeEvent)}}>Return to selected Greenhouse tab</button>}
  </section>
}
