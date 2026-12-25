// Observe the original Ascend record. A tab change can request a read, never
// assert that an employer prompt was seen, answered or cleared.
export function watchAttempt({read,show,view=document,clock=globalThis}){
  const controller=new AbortController()
  let started=false,pending=false,away=view.hidden,returned=false,timer
  let tracking='',polls=5,returnAvailable=true
  function schedule(){
    if(away||pending||controller.signal.aborted||tracking!=='waiting')return
    if(returned&&returnAvailable){
      returned=false
      returnAvailable=false
      void refresh()
    }else if(polls>0){
      timer=clock.setTimeout(()=>{
        if(view.hidden||controller.signal.aborted||pending)return
        polls--
        void refresh()
      },5000)
    }
  }
  async function refresh(inspect=false){
    if(controller.signal.aborted||pending||view.hidden||inspect&&tracking!=='unverified')return
    clock.clearTimeout(timer)
    pending=true
    started=true
    show({loading:inspect?'form':'journal'})
    try{
      const state=await read(inspect,controller.signal)
      if(controller.signal.aborted)return
      if(state?.status!==200||state.held!==true||state.receiptPaused!==true||state.prior!==true||
        !['waiting','confirmed','unverified'].includes(state.tracking)||
        inspect&&(state.tracking!=='unverified'||!['matched','changed','verification','login','human','email','unavailable'].includes(state.inspection))||
        !inspect&&Object.hasOwn(state,'inspection'))throw Error()
      tracking=state.tracking
      show({tracking,inspection:inspect?state.inspection:''})
      return tracking
    }catch{
      if(controller.signal.aborted)return
      tracking=''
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
