// These views are advisory vetoes scoped to the current sign-in. They never
// supply dispatch authority. The server fences its own independent reads.
import {readHistory,bindHistory,invalidateHistory,requireSameHistory,unavailable} from './prior.mjs'

export function accountHistory(base,key,request=fetch){
  let epoch=0,login='',bound
  async function inventory(authorization,owner,active){
    const items=await readHistory(base,key,authorization,owner,request)
    if(!active())throw Error(unavailable)
    // An empty RLS response is also possible after membership loss.
    const res=await request(base+'/rest/v1/members?select=id&id=eq.'+encodeURIComponent(owner),{
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{apikey:key,Authorization:authorization}})
    if(!res.ok||res.redirected)throw Error(unavailable)
    const members=await res.json()
    if(!active()||!Array.isArray(members)||members.length!==1||members[0].id!==owner)throw Error(unavailable)
    return items
  }
  function clear(){
    ++epoch
    if(bound)invalidateHistory(bound)
    bound=undefined
  }
  return {
    clear,
    signIn(){clear();login=crypto.randomUUID()},
    // Do not replace the workspace or renew any batch or other review.
    async recheck(snapshot,auth,current,load,input){
      const start=epoch,owner=auth.user.id,revision=snapshot.revision,session=login
      const active=()=>!!session&&epoch===start&&login===session&&bound===snapshot.data&&
        current()===true&&snapshot.revision===revision&&auth.user.id===owner&&auth.user.email===snapshot.actor
      if(!active())throw Error(unavailable)
      const authorization='Bearer '+auth.access_token
      const res=await request(base+'/auth/v1/user',{cache:'no-store',redirect:'error',
        signal:AbortSignal.timeout(8000),headers:{apikey:key,Authorization:authorization}})
      if(res.status!==200||res.redirected)throw Error(unavailable)
      const user=await res.json()
      if(!active()||user?.id!==owner||user.email!==snapshot.actor)throw Error(unavailable)
      const next=await load(auth)
      if(!active()||next.preview!==false||next.revision!==revision||next.actor!==snapshot.actor||
        next.data===snapshot.data||JSON.stringify(next.data)!==JSON.stringify(snapshot.data))throw Error(unavailable)
      const items=await inventory(authorization,owner,active)
      const data=bindHistory(next.data,{owner,session,revision,items,current:active,complete:true})
      requireSameHistory(snapshot.data,data,revision,input)
      return data
    },
    async attach(snapshot,auth,current){
      clear()
      const start=epoch,owner=auth.user.id,revision=snapshot.revision
      const active=()=>!!login&&epoch===start&&current()===true&&snapshot.revision===revision
      if(!active())throw Error(unavailable)
      const authorization='Bearer '+auth.access_token
      try{
        const items=await inventory(authorization,owner,active)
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
