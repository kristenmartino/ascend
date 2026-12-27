// Server-only. The worker host, not a request handler, owns this capability.
// No start, delivery, page controls, credentials or receipt mutation.
import {randomUUID,createHash} from 'node:crypto'
export function attendedBinding({project,owner,id,version,revision,attemptId,start,digest}){
  if(![project,owner,id,attemptId,start,digest].every(s=>typeof s==='string'&&s.length)||
    version!==2||!Number.isSafeInteger(revision)||revision<0)throw Error('Missing review')
  return createHash('sha256').update(JSON.stringify(['ascend.attended.v1',project,owner,id,
    version,revision,attemptId,start,digest])).digest('hex')
}

export function attendedWindow({binding,current,focus,expires,now=Date.now}){
  if(typeof binding!=='string'||!/^[0-9a-f]{64}$/.test(binding)||typeof current!=='function'||
    typeof focus!=='function'||!Number.isSafeInteger(expires)||expires<=now()||expires-now()>900000)
    throw Error('Window unavailable')
  let closed=false,prompt=null,waiting=false,busy=false
  const close=()=>{closed=true;prompt=null;return false}
  function observe({type}={}){
    if(closed||now()>=expires)return close()
    if(type==='passive')return true
    if(type==='prompt'&&!prompt)prompt={id:randomUUID(),used:false}
    else if(type==='resumed'&&prompt)prompt=null
    else if(type==='waiting'&&!waiting)waiting=true
    else return close()
    return true
  }
  async function live(){
    if(closed||now()>=expires)return close()
    try{if(await current()===true&&!closed&&now()<expires)return true}catch{}
    return close()
  }
  async function read({binding:key,promptId}){
    if(key!==binding||!await live())return null
    if(promptId!==undefined){
      if(!prompt||busy||prompt.used||promptId!==prompt.id)return null
      const selected=prompt
      busy=true
      try{
        // The worker itself rechecks the visible step and original document.
        const ok=await focus()
        if(!await live())return null
        // A superseded prompt cannot report success for its replacement.
        if(prompt===selected){
          if(ok!==true){close();return null}
          selected.used=true
        }
      }catch{close();return null}
      finally{busy=false}
    }
    if(prompt)return prompt.used?{stage:'focused'}:{stage:'prompt',promptId:prompt.id}
    return {stage:waiting?'waiting':'monitoring'}
  }
  return {observe,read,close}
}
