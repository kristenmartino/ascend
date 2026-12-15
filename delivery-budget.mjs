// pages/api/apply.ts runs for at most 90s. Leave 3s for response serialization.
// At the last guard reserve 15s for browser work, 24s for up to three
// insert/readback pairs, and 3s of slack. Pipeline sync can continue later.
export function requestBudget(clock=()=>performance.now()){
  const end=clock()+87000
  const left=()=>end-clock()
  return {
    canSend:()=>left()>=42000,
    canObserve:()=>left()>26000,
    timeout(max){
      const ms=Math.min(max,Math.floor(left()))
      if(ms<=0)throw Error('Request deadline reached')
      return ms
    }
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
