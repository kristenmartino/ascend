import {focusAction,validWindow} from './attended-state.mjs'
import {browserAction,browserResult} from './browser-state.mjs'
// Observe the original Ascend record. A tab change can request a read, never
// assert that an employer prompt was seen, answered or cleared.
export function watchAttempt({read,show,view=document,clock=globalThis}){
  const controller=new AbortController()
  let started=false,pending=false,away=view.hidden,returned=false,timer
  let tracking='',polls=5,returnAvailable=true,promptId,attended=false,remaining=180
  function schedule(){
    if(away||pending||controller.signal.aborted||tracking!=='waiting')return
    if(returned&&(returnAvailable||attended&&remaining>0)){
      returned=false
      if(attended)remaining--
      returnAvailable=false
      void refresh()
    }else if(attended?remaining>0:polls>0){
      timer=clock.setTimeout(()=>{
        if(view.hidden||controller.signal.aborted||pending)return
        if(attended)remaining--
        else polls--
        void refresh()
      },5000)
    }
  }
  /** @param {boolean|string} [action] */
  async function refresh(action=false){
    const browser=browserAction(action),inspect=action===true
    const focus=focusAction(action)
    if(focus&&(tracking!=='waiting'||action!=='focus:'+promptId))return
    if(!browser&&!focus&&typeof action!=='boolean')return
    if(controller.signal.aborted||pending||view.hidden||(inspect||browser)&&tracking!=='unverified')return
    clock.clearTimeout(timer)
    pending=true
    if(focus)promptId=undefined
    started=true
    show({loading:focus?'focus':browser?'browser':inspect?'form':'journal'})
    try{
      const state=await read(action,controller.signal)
      if(controller.signal.aborted)return
      if(state?.status!==200||state.held!==true||state.receiptPaused!==true||state.prior!==true||
        !['waiting','confirmed','unverified'].includes(state.tracking)||
        inspect&&(state.tracking!=='unverified'||!['matched','changed','verification','login','human','email','unavailable'].includes(state.inspection))||
        !inspect&&Object.hasOwn(state,'inspection')||
        browser&&(state.tracking!=='unverified'||!browserResult(action,state.browser))||
        !browser&&Object.hasOwn(state,'browser')||
        Object.hasOwn(state,'attended')&&(state.tracking!=='waiting'||!validWindow(state.attended)))throw Error()
      attended=!!state.attended
      promptId=state.attended?.promptId
      tracking=state.tracking
      show({tracking,inspection:inspect?state.inspection:'',...(browser?{browser:state.browser}:{}),...(attended?{attended:state.attended}:{})})
      return tracking
    }catch{
      if(controller.signal.aborted)return
      tracking=''
      attended=false
      promptId=undefined
      show({error:true})
    }finally{
      pending=false
      schedule()
    }
  }
  function visibility(){
    if(controller.signal.aborted||view.hidden===away)return
    away=view.hidden
    if(away){clock.clearTimeout(timer);return}
    if(!started){void refresh();return}
    // If a read was in flight, let its outcome settle first. Never poll a
    // stopped attempt, duplicate an inspection or start parallel requests.
    if(pending||tracking==='waiting'){returned=true;schedule()}
  }
  view.addEventListener('visibilitychange',visibility)
  return {
    refresh,
    stop(){
      controller.abort()
      clock.clearTimeout(timer)
      view.removeEventListener('visibilitychange',visibility)
    }
  }
}
