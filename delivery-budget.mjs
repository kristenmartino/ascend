// pages/api/apply.ts allows 120s for the single-use window and 90s otherwise. Leave 3s for response serialization.
// At the last guard reserve 15s for browser work, 24s for up to three
// insert/readback pairs, and 3s of slack. Pipeline sync can continue later.
export function requestBudget(clock=()=>performance.now(),scoped=false){
  const end=clock()+(scoped===true?117000:87000)
  const left=()=>end-clock()
  return {
    canSend:()=>left()>=42000,
    canObserve:()=>left()>26000,
    observationMs:()=>Math.max(0,Math.floor(left()-26000)),
    timeout(max){
      const ms=Math.min(max,Math.floor(left()))
      if(ms<=0)throw Error('Request deadline reached')
      return ms
    }
  }
}

// A browser operation can stall inside an individual evaluation. Stop waiting
// before the journal reserve, even if the browser never resolves that promise.
// The driver closes the browser in finally. Its POST gate expires before this timer.
export async function observeReceipt(budget,observe){
  if(!budget?.observationMs)return observe(()=>true)
  const ms=budget.observationMs()
  const held={reason:'uncertain'}
  if(!Number.isFinite(ms)||ms<=0)return held
  let open=true,timer
  const active=()=>open&&budget.canObserve()
  try{
    const expiry=new Promise(resolve=>{
      timer=setTimeout(()=>{open=false;resolve(held)},ms)
    })
    const result=await Promise.race([observe(active),expiry])
    return active()?result:held
  }finally{
    open=false
    clearTimeout(timer)
  }
}

// A stalled shutdown must not hold a receipt in memory until function expiry.
export async function closeBrowser(browser){
  if(!browser)return
  let timer
  try{
    await Promise.race([browser.close(),new Promise(resolve=>{
      timer=setTimeout(()=>{try{browser.process()?.kill()}catch{}resolve()},1200)
    })])
  }catch{}finally{clearTimeout(timer)}
}

// Include browser startup, page evaluation and shutdown in the request clock.
// A late inspection cannot lead to a reservation. A late sender loses its
// POST gate and leaves 24 seconds for three journal insert/readback pairs.
export async function withinBrowserBudget(budget,reserveMs,operation,expired){
  const ms=budget.timeout(87000)-reserveMs
  if(ms<=0)return expired
  let timer
  try{
    const deadline=new Promise(resolve=>{timer=setTimeout(resolve,ms,expired)})
    return await Promise.race([operation(),deadline])
  }finally{clearTimeout(timer)}
}
