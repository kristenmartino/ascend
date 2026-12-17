// Private, revision-bound materials only. No shared job, delivery record or dispatch interface.
import {pin,openMaterials,matchesRecipient,decision,ready,sha} from './signed-materials.mjs'
const fail='Private review unavailable. Reopen in the original browser profile or check your sign-in.'
function check(ok){if(!ok)throw Error(fail)}
const text=s=>new TextEncoder().encode(s)
const encode=bytes=>{
  let out=''
  for(let i=0;i<bytes.length;i+=8192)out+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(out)
}
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
async function localKey(id,create){
  // Persist a non-exportable CryptoKey only. Neither the key nor plaintext goes into a request.
  const candidate=create?await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']):null
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('ascend.private-materials.v1',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('keys')
    req.onerror=req.onblocked=()=>reject(Error(fail))
    req.onsuccess=()=>resolve(req.result)
  })
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('keys',create?'readwrite':'readonly')
      const keys=tx.objectStore('keys')
      const read=keys.get(id)
      read.onsuccess=()=>{if(!read.result&&candidate)keys.add(candidate,id)}
      tx.oncomplete=()=>read.result||candidate?resolve(read.result||candidate):reject(Error(fail))
      tx.onabort=tx.onerror=()=>reject(Error(fail))
    })
  }finally{db.close()}
}
async function encrypt(key,context,value){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:text(context)},key,value)
  return JSON.stringify({iv:encode(iv),ciphertext:encode(new Uint8Array(data))})
}
async function decrypt(key,context,payload){
  const v=JSON.parse(payload)
  check(v&&typeof v.ciphertext==='string'&&typeof v.iv==='string'&&Object.keys(v).length===2)
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(v.iv),additionalData:text(context)},key,decode(v.ciphertext)))
}
const validateAnswers=a=>Array.isArray(a)&&a.length===4&&a.slice(0,2).every(x=>['','Yes','No'].includes(x))&&
  a.slice(2).every(x=>typeof x==='string'&&x.length<=5000&&x.isWellFormed()&&!x.includes('\0'))
export async function privateMaterials(config,auth,current,action,change,request=fetch){
  const owner=auth.user.id
  const guard=()=>check(current()&&auth.user.id===owner&&auth.expires_at*1000>Date.now())
  check(/^[\w-]{1,128}$/.test(owner)&&await matchesRecipient(auth.user.email)&&auth.access_token&&config.key)
  check(new URL(config.base).origin===config.base&&config.base.startsWith('https://'))
  const id=await sha(JSON.stringify(['ascend.materials.v1',owner,pin]))
  const names=['part0','part1','review'].map(s=>'v:materials1:'+id+':'+s)
  const context=(i,rev)=>JSON.stringify([owner,pin,names[i],rev])
  async function call(method='GET',body,prev){
    const q=new URLSearchParams({select:'owner_id,record_key,revision,payload'})
    if(method!=='POST'){
      q.set('owner_id','eq.'+owner)
      q.set('record_key',method==='PATCH'?'eq.'+names[2]:'in.('+names.join(',')+')')
      if(method==='PATCH')q.set('revision','eq.'+prev)
    }
    const headers={apikey:config.key,Authorization:'Bearer '+auth.access_token}
    if(body)Object.assign(headers,{'Content-Type':'application/json',Prefer:'return=representation'})
    guard()
    const res=await request(config.base+'/rest/v1/career_records?'+q,{
      method,headers,credentials:'omit',cache:'no-store',redirect:'error',body:body?JSON.stringify(body):undefined,
      signal:AbortSignal.timeout(18000)
    })
    check(res.ok)
    const rows=await res.json()
    guard()
    check(Array.isArray(rows)&&new Set(rows.map(r=>r.record_key)).size===rows.length&&
      rows.every(r=>r.owner_id===owner&&names.includes(r.record_key)&&Number.isSafeInteger(r.revision)&&
        r.revision>=1&&typeof r.payload==='string'&&r.payload.length<=131072))
    return rows
  }
  async function read(){
    const rows=await call()
    if(!rows.length)return null
    const [a,b,c]=names.map(k=>rows.find(r=>r.record_key===k))
    check(rows.length===3&&a?.revision===1&&b?.revision===1&&c)
    const key=await localKey(id,false)
    const parts=await Promise.all([a,b,c].map((r,i)=>decrypt(key,context(i,r.revision),r.payload)))
    const packet=await openMaterials(new Blob(parts.slice(0,2)))
    const state=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(parts[2]))
    check(validateAnswers(state.answers)&&state.revision===c.revision&&Object.keys(state).length===3)
    if(state.approval!==null){
      check(Number.isSafeInteger(state.approval.at)&&state.approval.at>0&&
        state.approval.digest===await decision(owner,state.revision,state.answers))
    }
    guard()
    return {packet,state}
  }
  const previous=await read()
  if(action==='read')return previous
  if(action==='import'){
    check(change.size>0&&change.size<=186000)
    const raw=new Uint8Array(await change.arrayBuffer())
    const verified=await openMaterials(new Blob([raw]))
    if(previous)return previous
    guard()
    const key=await localKey(id,true)
    const middle=Math.ceil(raw.length/2)
    const initial={answers:verified.draft.questions.map(q=>q.answer),revision:1,approval:null}
    const rows=await Promise.all([raw.slice(0,middle),raw.slice(middle),text(JSON.stringify(initial))].map(async(part,i)=>({
      record_key:names[i],payload:await encrypt(key,context(i,1),part)
    })))
    check(rows.every(r=>r.payload.length<=131072))
    const written=await call('POST',rows)
    check(written.length===3&&written.every(r=>r.revision===1&&r.payload===rows[names.indexOf(r.record_key)].payload))
    const saved=await read()
    check(saved&&JSON.stringify(saved.state)===JSON.stringify(initial))
    return saved
  }
  check(['save','approve','clear'].includes(action)&&previous&&previous.state.revision===change.revision)
  const revision=change.revision+1,answers=change.answers
  check(validateAnswers(answers)&&revision<=2147483647)
  if(action==='approve')check(!previous.state.approval&&change.opened===true&&ready(answers,change.checks))
  if(previous.state.approval)check(action==='clear'&&JSON.stringify(answers)===JSON.stringify(previous.state.answers))
  if(action==='clear')check(previous.state.approval)
  const approval=action==='approve'?{at:Date.now(),digest:await decision(owner,revision,answers)}:null
  const state={answers,revision,approval}
  const key=await localKey(id,false)
  const payload=await encrypt(key,context(2,revision),text(JSON.stringify(state)))
  check(payload.length<=131072)
  const rows=await call('PATCH',{payload,revision},change.revision)
  check(rows.length===1&&rows[0].record_key===names[2]&&rows[0].revision===revision&&rows[0].payload===payload)
  const saved=await read()
  check(saved&&JSON.stringify(saved.state)===JSON.stringify(state))
  return saved
}
