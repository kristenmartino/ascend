import {createHash} from 'node:crypto'

// Server only. Caller must first read pipeline through the member's RLS session.
// One immutable sequence per destination. Concurrent appends cannot both win.
export function journal(base,secret,request=fetch,timeout=()=>4000){
  const key=url=>createHash('sha256').update(url).digest('hex')
  async function call(query,body){
    if(!secret)throw Error('Receipt storage unavailable')
    const response=await request(base+'/rest/v1/delivery_events?'+query,{
      method:body?'POST':'GET',cache:'no-store',redirect:'error',
      headers:{apikey:secret,Authorization:'Bearer '+secret,'Content-Type':'application/json',Prefer:'return=representation'},
      body:body&&JSON.stringify(body),signal:AbortSignal.timeout(timeout())
    })
    if(!response.ok)throw Error('Receipt storage unavailable')
    const rows=await response.json()
    if(!Array.isArray(rows))throw Error('Receipt storage unavailable')
    return rows[0]
  }
  return {
    head:url=>call('destination=eq.'+key(url)+'&order=seq.desc&limit=1'),
    start:id=>call('run_id=eq.'+encodeURIComponent(id)+'&kind=eq.start&limit=1'),
    insert:event=>call('',{...event,destination:key(event.destination)})
  }
}

export async function append(log,previous,run,kind,payload){
  const event={destination:run.url,seq:(previous?.seq??0)+1,event_id:crypto.randomUUID(),
    run_id:run.id,kind,payload}
  for(let n=0;n<3;n++){
    try{
      const saved=await log.insert(event)
      if(saved?.event_id===event.event_id)return saved
    }catch{
      // A lost HTTP response can mean commit succeeded. Only accept our own event.
      try{
        const saved=await log.head(run.url)
        if(saved?.event_id===event.event_id)return saved
        if(saved?.seq>=event.seq)break
      }catch{}
    }
  }
  throw Error('Receipt storage unavailable')
}
