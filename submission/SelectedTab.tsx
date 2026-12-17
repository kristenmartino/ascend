import {useEffect,useRef,useState} from 'react'
import {companionId,eligibleTab,observeTab} from './selected-tab.mjs'
import m from '../SignedMaterials.module.css'

const copy={
  idle:'Open the blank application in a separate Chrome window. Select the Ascend helper there, then check the address here within two minutes.',
  checking:'Checking the selected tab…',
  matched:'The selected tab matches this application address. No answers or files were shared. Sending is paused.',
  expired:'The check expired. Select the tab again to check its address.',
  unavailable:'No current match. Check that the exact application is open in a separate window and select it again.'
}

export default function SelectedTab({listing,destination}:{listing:string,destination:string}){
  const [state,setState]=useState<keyof typeof copy>('idle')
  const current=useRef<null|(()=>void)>(null)
  function clear(){
    current.current?.()
    current.current=null
    setState('idle')
  }
  useEffect(()=>{
    const end=()=>clear()
    const hide=()=>{if(document.hidden)end()}
    document.addEventListener('visibilitychange',hide)
    window.addEventListener('pagehide',end)
    window.addEventListener('ascend-leave-review',end)
    window.addEventListener('hashchange',end)
    window.addEventListener('popstate',end)
    return ()=>{
      document.removeEventListener('visibilitychange',hide)
      window.removeEventListener('pagehide',end)
      window.removeEventListener('ascend-leave-review',end)
      window.removeEventListener('hashchange',end)
      window.removeEventListener('popstate',end)
      current.current?.()
      current.current=null
    }
  },[listing,destination])
  if(!companionId||!eligibleTab(listing,destination))return null
  const active=()=>window===window.top&&!document.hidden&&document.hasFocus()&&
    location.href==='https://ascend.kristenmartino.ai/#review'
  const busy=state==='checking'||state==='matched'
  return <section className={m.card} aria-label="Lever tab check">
    <h2>Lever tab</h2>
    <small>{destination}</small>
    <p role="status">{copy[state]}</p>
    <button type="button" className={m.secondary} onClick={e=>{
      if(busy){clear();return}
      if(!e.nativeEvent.isTrusted||e.detail>1||current.current)return
      if(!active()){setState('unavailable');return}
      setState('checking')
      const runtime=(window as any).chrome?.runtime
      let settled=false
      const close=observeTab({id:companionId,listing,destination,active,
        connect:(id,options)=>{
          const port=runtime.connect(id,options)
          port.onDisconnect.addListener(()=>{void runtime.lastError})
          return port
        },
        show:next=>{
          if(next!=='matched'){settled=true;current.current=null}
          setState(next)
        }})
      if(!settled)current.current=close
    }}>{busy?'Disconnect':'Check selected tab'}</button>
  </section>
}
