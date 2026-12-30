// Only the authenticated owner's bearer is used. No service role, public buckets
// or signed document links. Fetch exact payload bytes only when a version opens.
import {hash} from '../review/material.mjs'
import {encodeDraft,decodeDraft,restoreVersion} from './draft-store.mjs'
const requireRow=ok=>{if(!ok)throw Error('Unable to verify the private draft')}
const valid=id=>typeof id==='string'&&/^[0-9a-f]{64}$/.test(id)
export function cloudStore({base,key,owner,authorization,request=fetch}){
 requireRow(/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(base)&&key&&
  /^[a-f0-9-]{36}$/.test(owner)&&/^Bearer [A-Za-z0-9_.-]+$/.test(authorization))
 async function call(params,body){
  const response=await request(base+'/rest/v1/application_drafts?'+new URLSearchParams(params),{
   headers:{apikey:key,Authorization:authorization,'Content-Type':'application/json',Prefer:'return=minimal'},
   credentials:'omit',redirect:'error',cache:'no-store',method:body?'POST':'GET',
   body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)})
  if(body&&response.status===409)return
  requireRow(response.ok)
  if(body)return
  const rows=await response.json()
  requireRow(Array.isArray(rows)&&rows.every(r=>r.owner_id===owner&&valid(r.version_id)))
  return rows
 }
 async function list(offset=0){
  requireRow(Number.isSafeInteger(offset)&&offset>=0)
  return call({select:'owner_id,version_id,title,company,req_id,created_at',owner_id:'eq.'+owner,
   order:'created_at.desc,version_id.desc',offset:String(offset),limit:'50'})
 }
 async function read(id){
  requireRow(valid(id))
  const rows=await call({owner_id:'eq.'+owner,version_id:'eq.'+id,select:'owner_id,version_id,payload'})
  requireRow(rows.length===1&&rows[0].version_id===id&&typeof rows[0].payload==='string')
  const raw=Buffer.from(rows[0].payload)
  requireRow(raw.length<=20000000&&hash(raw)===id)
  return raw
 }
 async function load(ctx,id){return decodeDraft(ctx,id,await read(id))}
 async function save(ctx,output,opts){
  const bytes=encodeDraft(ctx,output,opts),id=hash(bytes)
  await call({},{version_id:id,payload:bytes.toString('utf8')})
  await load(ctx,id)
  return id
 }
 return {save,load,list,read,restore:async(ctx,id)=>restoreVersion(ctx,await load(ctx,id))}
}
