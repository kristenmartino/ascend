// Optional address-only selection. No application, session or receipt authority.
// Deliberately unconfigured until there is an independently reviewed release.
import {boardKey} from '../release-window.mjs'

export const greenhouseId='lkcajnojifngofammifhkonejnnhakoc'
const channel='ascend-greenhouse-observe-v1'
export const configured=()=>/^[a-p]{32}$/.test(greenhouseId)
const documentToken=s=>typeof s==='string'&&/^(?:[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(s)&&/[a-f1-9]/i.test(s)

// The caller pins the runtime. The companion pins the exact top document and
// handles its own navigation/expiry. No identifiers are saved across reviews.
export function observeGreenhouse({connect,read,active,show,signal}){
  let port,timer,until,started,elapsed,ended=false,stage='checking'
  const random=crypto.getRandomValues(new Uint8Array(32))
  const nonce=Array.from(random,b=>b.toString(16).padStart(2,'0')).join('')
  function stop(state){
    if(ended)return
    ended=true
    clearTimeout(timer)
    signal.removeEventListener('abort',close)
    try{port?.onMessage.removeListener(message)}catch{}
    try{port?.onDisconnect.removeListener(lost)}catch{}
    try{port?.disconnect()}catch{}
    port=null
    if(state)show(state)
  }
  function close(){stop()}
  function lost(){stop('unavailable')}
  function expires(){stop('expired')}
  function fresh(){
    return !ended&&!signal.aborted&&active()&&Date.now()>=started&&Date.now()<until&&
      performance.now()-elapsed<until-started
  }
  function message(row){
    if(ended)return
    try{
      if(stage!=='sent'||!fresh()||!row||Object.keys(row).sort().join()!=='boardKey,documentId,nonce,type,until'||
        row.type!=='selected'||row.nonce!==nonce||row.boardKey!==boardKey||!documentToken(row.documentId)||
        !Number.isSafeInteger(row.until)||row.until<=Date.now()||row.until>started+120000)return lost()
      clearTimeout(timer)
      until=row.until
      timer=setTimeout(expires,Math.min(until-Date.now(),until-started-(performance.now()-elapsed)))
      stage='selected'
      show(stage)
    }catch{lost()}
  }
  async function start(){
    if(signal.aborted)return close()
    signal.addEventListener('abort',close,{once:true})
    show('checking')
    try{
      if(!active()||await read()!==true||ended||signal.aborted||!active())return lost()
      started=Date.now()
      elapsed=performance.now()
      until=started+5000
      port=connect({name:channel})
      if(port?.name!==channel||!fresh())return lost()
      port.onDisconnect.addListener(lost)
      port.onMessage.addListener(message)
      timer=setTimeout(expires,5000)
      stage='sent'
      port.postMessage({type:'check',nonce})
    }catch{lost()}
  }
  async function focus(event){
    if(stage!=='selected'||ended||event?.type!=='click'||event.isTrusted!==true||event.detail>1)return
    // Spend this UI action before awaiting any check. Never try again after
    // a disconnect, stale return or unanswered focus request.
    stage='checking'
    show(stage)
    try{
      if(!fresh()||await read()!==true||!fresh())return lost()
      stage='requested'
      port.postMessage({type:'focus',nonce})
      if(!ended)show(stage)
    }catch{lost()}
  }
  void start()
  return {close,focus}
}
