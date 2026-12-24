// Dedicated screening records must not enter the general career hub or imports.
const privateScreen=key=>typeof key==='string'&&(key.startsWith('v:screen1:')||key.startsWith('v:materials1:')||key.startsWith('v:review2:'))
function rejectScreenChanges(change){
  if(change?.some(r=>privateScreen(r?.key)))throw Error('Use the private question review.')
}
const conflict='Another tab changed this record. Copy your edits and refresh before retrying.'
function decode(row,owner){
  if(row?.owner_id!==owner||!Number.isInteger(row.revision)||row.revision<1||!/^[phtnv]:./.test(row.record_key))
    throw Error('Unable to verify private records.')
  const data=JSON.parse(row.payload)
  if(!data||Array.isArray(data)||typeof data!=='object')throw Error('Invalid record.')
  return {key:row.record_key,data,rev:row.revision}
}
export async function records(config,auth,change,request=fetch){
  rejectScreenChanges(change)
  const owner=auth?.user?.id
  if(!owner||!auth.access_token)throw Error('Please sign in again.')
  if(change?.some(r=>r.key?.startsWith('v:workday1:')&&r.data?.owner!==owner))
    throw Error('Refresh your private application before saving.')
  const headers={apikey:config.key,Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json',Prefer:'return=representation'}
  const base=config.base+'/rest/v1/career_records?'
  const all=[]
  const update=change?.length===1&&change[0].rev>0
  const method=!change?'GET':update?'PATCH':'POST'
  const encode=r=>({record_key:r.key,payload:JSON.stringify(r.data)})
  if(change&&(!change.length||!update&&change.some(x=>x.rev>0)))throw Error('Invalid private update.')
  const body=change?JSON.stringify(update?{payload:encode(change[0]).payload,revision:change[0].rev+1}:change.map(encode)):undefined
  const seen=new Set()
  for(;;){
    const params=new URLSearchParams({select:'owner_id,record_key,payload,revision'})
    if(method!=='POST')params.set('owner_id','eq.'+owner)
    if(update){
      params.set('record_key','eq.'+change[0].key)
      params.set('revision','eq.'+change[0].rev)
    }
    if(!change){
      params.set('record_key','not.like.v:screen1:*')
      params.append('record_key','not.like.v:materials1:*')
      params.append('record_key','not.like.v:review2:*')
      params.set('order','record_key.asc')
      params.set('limit','500')
      params.set('offset',String(all.length))
    }
    const res=await request(base+params,{headers,method,body,cache:'no-store',credentials:'omit'})
    if(res.status===409)throw Error(conflict)
    if(!res.ok)throw Error('Private records unavailable. Check access and reload before retrying.')
    const rows=await res.json()
    if(!Array.isArray(rows))throw Error('Invalid records response.')
    for(const row of rows){
      if(privateScreen(row?.record_key))throw Error('Unable to verify private records.')
      const r=decode(row,owner)
      if(seen.has(r.key))throw Error('Records changed during loading. Reload to refresh.')
      seen.add(r.key);all.push(r)
    }
    if(change){
      if(all.length!==change.length||change.some(x=>!seen.has(x.key))||update&&all[0].rev!==change[0].rev+1)throw Error(conflict)
      break
    }
    if(rows.length<500)break
  }
  return all
}
export function localRecords(storage,change){
  rejectScreenChanges(change)
  const key='ascend.preview.career.v1'
  const rows=new Map(JSON.parse(storage.getItem(key)||'[]').map(r=>[r.key,r]))
  if(!change)return [...rows.values()].filter(r=>!privateScreen(r.key))
  const saved=change.map(r=>{
    const rev=rows.get(r.key)?.rev||0
    if((r.rev||0)!==rev)throw Error(conflict)
    const next={...r,rev:rev+1}
    rows.set(r.key,next);return next
  })
  storage.setItem(key,JSON.stringify([...rows.values()]))
  return saved
}
