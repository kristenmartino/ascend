import {matchingBoard,formKey} from './release-window.mjs'

// Only the saved, canonical posting is eligible. A match is a short-lived
// display check, never a grant to populate, upload or submit anything.
export async function prepareWindow(job,status,signal,match=matchingBoard){
  const r=job?.dispatch,v=job?.versions?.at(-1)
  const url=r?.url
  if(!r?.id||r.state!=='uncertain'||r.version!==2||r.screenDigest!==formKey||
    v?.number!==2||v.reviewedForm?.digest!==formKey||!v.approvedBy||v.approvedBy!==r.by||
    job.status!=='Approved'||job.url!==url||v.url!==url||typeof url!=='string'||
    status?.status!==200||status.held!==true||status.receiptPaused!==true||status.prior!==true||
    status.tracking!=='unverified'||status.inspection!=='matched'||signal.aborted||
    !await match(url)||signal.aborted||status.current()!==true)return null
  const start=Date.now(),elapsed=performance.now(),id=r.id
  let used=false,closed=false,stop
  const fresh=()=>!closed&&!signal.aborted&&status.current()===true&&job.dispatch===r&&r.id===id&&
    job.url===url&&r.url===url&&v.url===url&&r.state==='uncertain'&&
    Date.now()>=start&&Date.now()-start<120000&&performance.now()-elapsed<120000
  return {fresh,cancelReturn(){stop?.()},close(){closed=true;stop?.()},open(event,returned,win=window){
    if(used||event?.type!=='click'||event.isTrusted!==true||event.detail>1||
      win!==win.top||win.document.hidden||!win.document.hasFocus()||!fresh())return false
    used=true
    stop=onReturn(win,signal,returned)
    try{
      // With noopener the return value cannot distinguish a popup block.
      win.open(url,'_blank','noopener,noreferrer')
      return true
    }catch{stop();return false}
  }}
}

// Tab events are hints only. Even if Chrome omits the entire event pair,
// one visible-page read is safe. It can never assert a receipt or reopen a tab.
function onReturn(win,signal,read){
  const doc=win.document
  let away=false,closed=false,timer,frame,checks=0
  function leave(){away=true}
  function back(){
    if(closed||doc.hidden||signal.aborted)return
    stop()
    void read()
  }
  function focus(event){
    if(away||event.isTrusted)back()
  }
  function visible(){
    if(doc.hidden)leave()
    else back() // hasFocus may still be false when the document becomes visible
  }
  function fallback(){
    if(closed||signal.aborted)return
    if(!doc.hidden){back();return}
    // Probe visibility only. Hidden pages never start a network request.
    leave()
    // A background tab can outlast all timers. Its next paint is also a
    // chance to check visibility, even if no browser events reach the page.
    if(checks===0)frame=win.requestAnimationFrame?.(back)
    if(++checks<3)timer=setTimeout(fallback,4000)
  }
  function stop(){
    closed=true
    clearTimeout(timer)
    if(frame!==undefined)win.cancelAnimationFrame(frame)
    win.removeEventListener('blur',leave)
    win.removeEventListener('focus',focus)
    win.removeEventListener('pagehide',stop)
    doc.removeEventListener('visibilitychange',visible)
    signal.removeEventListener('abort',stop)
  }
  win.addEventListener('blur',leave)
  win.addEventListener('focus',focus)
  win.addEventListener('pagehide',stop)
  doc.addEventListener('visibilitychange',visible)
  signal.addEventListener('abort',stop,{once:true})
  timer=setTimeout(fallback,4000)
  return stop
}
