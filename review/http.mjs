import {Refused} from './material.mjs'

// Mount only behind authenticated, same-origin applicant access. Requests
// select one action. Neither a workspace change nor a review can send.
export function handler({service,authenticate,origin}){
  return async request=>{
    const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
    if(request.method!=='POST'||request.headers.get('origin')!==origin||
        request.headers.get('content-type')!=='application/json')return reply({error:'session'},403)
    try{
      const session=await authenticate(request)
      if(!session)return reply({error:'session'},401)
      const {action,id,input}=await request.json()
      if(typeof id!=='string'||!id||id.length>128)return reply({error:'missing'},400)
      if(action==='save')return reply(await service.save(session,id,input))
      if(action==='review')return reply(await service.review(session,id))
      if(action==='approveOnce'&&input?.confirmed===true&&Object.keys(input).length===3)
        return reply(await service.approveOnce(session,id,input))
      return reply({error:'stale'},400)
    }catch(e){
      return reply({error:e instanceof Refused?e.message:'connection'},409)
    }
  }
}
