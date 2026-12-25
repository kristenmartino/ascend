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
  return {fresh,close(){closed=true;stop?.()},open(event,returned,win=window){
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

// A focus change can request a journal read only. Never read a window handle,
// accept postMessage data or infer any outcome from browser navigation.
function onReturn(win,signal,read){
  const doc=win.document
  let away=false,closed=false
  const leave=()=>{away=true}
  function back(){
    if(closed||!away||doc.hidden||!doc.hasFocus())return
    stop()
    if(!signal.aborted)void read()
  }
  function visible(){if(doc.hidden)leave();else back()}
  function stop(){
    closed=true
    win.removeEventListener('blur',leave)
    win.removeEventListener('focus',back)
    win.removeEventListener('pagehide',stop)
    doc.removeEventListener('visibilitychange',visible)
    signal.removeEventListener('abort',stop)
  }
  win.addEventListener('blur',leave)
  win.addEventListener('focus',back)
  win.addEventListener('pagehide',stop)
  doc.addEventListener('visibilitychange',visible)
  signal.addEventListener('abort',stop,{once:true})
  return stop
}
