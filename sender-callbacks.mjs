// Service process only. Keep the original callbacks private, recheck on both
// sides of each await and never reuse a failed or overlapping operation.
export function senderCallbacks(guard,current){
  const keys=['preparing','beforeFill','beforeUpload','beforeApplication','final']
  const calls=keys.map(key=>guard[key])
  const budget=guard.budget,canSend=budget?.canSend
  if(typeof guard!=='function'||typeof current!=='function'||typeof canSend!=='function'||
    calls.some(f=>typeof f!=='function'))throw Error('Delivery held')
  let stage=0,busy=false,stopped=false
  function connected(){
    if(stopped)return false
    try{
      if(current()===true&&budget===guard.budget&&budget.canSend===canSend&&
         keys.every((key,i)=>guard[key]===calls[i]))return true
    }catch{}
    stopped=true
    return false
  }
  function deny(){stopped=true;throw Error('Delivery held')}
  const preparing=()=>connected()&&guard.preparing()===true
  const authorized=()=>connected()&&budget.canSend()===true
  const step=(index,fn)=>async(...args)=>{
    if(busy||stage!==index-1||!connected())deny()
    busy=true
    try{
      if(!(index===3?authorized():preparing()))deny()
      const value=await fn.call(guard,...args)
      // Existing application guard succeeds by returning void after the
      // final journal recheck. Filling and upload require explicit true.
      if(value!==true&&!(index===3&&value===undefined))deny()
      if(!(index===1?preparing():authorized()))deny()
      stage=index
      return true
    }catch{deny()}
    finally{busy=false}
  }
  const bound=async()=>{
    if(!preparing())deny()
    try{await guard()}catch{deny()}
    if(!preparing())deny()
  }
  return {connected,guard:Object.freeze(Object.assign(bound,{budget,preparing,
    beforeFill:step(1,calls[1]),beforeUpload:step(2,calls[2]),beforeApplication:step(3,calls[3]),final:deny}))}
}
