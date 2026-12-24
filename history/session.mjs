// These views are advisory vetoes scoped to the current sign-in. They never
// supply dispatch authority. The server fences its own independent reads.
import {readHistory,bindHistory,invalidateHistory,unavailable} from './prior.mjs'

export function accountHistory(base,key,request=fetch){
  let epoch=0,login='',bound
  function clear(){
    ++epoch
    if(bound)invalidateHistory(bound)
    bound=undefined
  }
  return {
    clear,
    signIn(){clear();login=crypto.randomUUID()},
    async attach(snapshot,auth,current){
      clear()
      const start=epoch,owner=auth.user.id,revision=snapshot.revision
      const active=()=>!!login&&epoch===start&&current()===true&&snapshot.revision===revision
      if(!active())throw Error(unavailable)
      const authorization='Bearer '+auth.access_token
      try{
        const items=await readHistory(base,key,authorization,owner,request)
        if(!active())throw Error(unavailable)
        // An empty RLS response is also possible after membership loss.
        const res=await request(base+'/rest/v1/members?select=id&id=eq.'+encodeURIComponent(owner),{
          cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000),
          headers:{apikey:key,Authorization:authorization}})
        if(!res.ok||res.redirected)throw Error(unavailable)
        const members=await res.json()
        if(!active()||!Array.isArray(members)||members.length!==1||members[0].id!==owner)throw Error(unavailable)
        bound=bindHistory(snapshot.data,{owner,session:login,revision,items,current:active,complete:true})
      }catch{
        // Keep access to the saved draft and report failed history at the
        // action boundary. Never report a committed workspace save as lost.
        if(!active())throw Error(unavailable)
        invalidateHistory(snapshot.data)
      }
      return snapshot
    }
  }
}
