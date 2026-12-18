import {blankDefaults,validDefaults,newAnswers} from './private-us-defaults.mjs'
// Private, revision-bound materials only. No shared job, delivery record or dispatch interface.
import {intro,training,trainingBytes,revisedTraining,changedBytes,revisedIntro,pin,hasReplacement,replacement,assertReplacement,openMaterials,matchesRecipient,decision,ready,sha} from './signed-materials.mjs'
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
// One owner-authorized capacity check, restricted to this corrected packet.
// An atomic, durable flag shared by tabs. Never store evidence or touch the key store.
function directTransport(){
  try{return !navigator.serviceWorker?.controller}catch{return false}
}
function claimDraftCheck(){
  return new Promise(resolve=>{
    let done=false,db
    function finish(claimed=false){
      if(done)return
      done=true
      clearTimeout(timer)
      db?.close()
      resolve(claimed)
    }
    const skip=()=>finish()
    // A blocked or missing diagnostic store must never prevent a normal save.
    const timer=setTimeout(skip,750)
    try{
      const open=indexedDB.open('ascend.draft-minimum.v1',1)
      open.onupgradeneeded=()=>open.result.createObjectStore('flags')
      open.onerror=open.onblocked=skip
      open.onsuccess=()=>{
        db=open.result
        if(done){db.close();return}
        try{
          const tx=db.transaction('flags','readwrite',{durability:'strict'})
          const store=tx.objectStore('flags')
          const prior=store.count('spent')
          prior.onsuccess=()=>{if(!prior.result&&!done)store.add(true,'spent')}
          tx.oncomplete=()=>finish(prior.result===0)
          tx.onabort=tx.onerror=skip
        }catch{skip()}
      }
    }catch{skip()}
  })
}
function measuredBody(raw){
  const n=text(raw).length
  check(raw.startsWith('{')&&raw.endsWith('}'))
  const extra=Math.max(0,14266-n)
  const body=extra?'{'+' '.repeat(extra)+raw.slice(1):raw
  check('{'+body.slice(1+extra)===raw&&JSON.stringify(JSON.parse(body))===raw)
  check(text(body).length===Math.max(n,14266))
  return body
}
export async function privateMaterials(config,auth,current,action,change,request=fetch){
  const owner=auth.user.id
  const guard=()=>check(current()&&auth.user.id===owner&&auth.expires_at*1000>Date.now())
  check(/^[\w-]{1,128}$/.test(owner)&&await matchesRecipient(auth.user.email)&&auth.access_token&&config.key)
  check(new URL(config.base).origin===config.base&&config.base.startsWith('https://'))
  async function scope(source){
    const id=await sha(JSON.stringify(['ascend.materials.v1',owner,source]))
    const names=['part0','part1','review'].map(s=>'v:materials1:'+id+':'+s)
    const context=(i,rev)=>JSON.stringify([owner,source,names[i],rev])
    return {id,names,context,source}
  }
  const original=await scope(pin)
  const revised=hasReplacement?await scope(replacement.source):null
  // Defaults use their own key and revision across packets for this member only.
  const prefsId=await sha(JSON.stringify(['ascend.private-us.v1',config.base,owner]))
  const prefName='v:materials1:defaults:'+prefsId
  async function call(method='GET',body,prev,preferences=false,names=[],measured=false){
    const q=new URLSearchParams({select:'owner_id,record_key,revision,payload'})
    if(method!=='POST'){
      q.set('owner_id','eq.'+owner)
      q.set('record_key',preferences?'eq.'+prefName:method==='PATCH'?'eq.'+names[2]:'in.('+names.join(',')+')')
      if(method==='PATCH')q.set('revision','eq.'+prev)
    }
    const headers={apikey:config.key,Authorization:'Bearer '+auth.access_token}
    if(body)Object.assign(headers,{'Content-Type':'application/json',Prefer:'return=representation'})
    guard()
    const url=config.base+'/rest/v1/career_records?'+q
    const init={method,headers,credentials:'omit',cache:'no-store',redirect:'error',
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(18000)}
    if(measured){
      check(!preferences&&request===fetch&&directTransport())
      if(method==='PATCH')init.body=measuredBody(init.body)
      else check(method==='GET'&&!body)
    }
    // The final string goes directly to fetch. No content encoding or length override.
    const res=await request(url,init)
    check(res.ok)
    if(measured)check(res.status===200&&!res.redirected&&res.url===url&&directTransport())
    const rows=await res.json()
    guard()
    check(Array.isArray(rows)&&new Set(rows.map(r=>r.record_key)).size===rows.length&&
      rows.every(r=>r.owner_id===owner&&(preferences?r.record_key===prefName:names.includes(r.record_key))&&Number.isSafeInteger(r.revision)&&
        r.revision>=1&&typeof r.payload==='string'&&r.payload.length<=131072))
    return rows
  }
  const bindPrefs=revision=>JSON.stringify([config.base,owner,prefName,revision])
  async function preferences(){
    const rows=await call('GET',undefined,undefined,true)
    if(!rows.length)return {revision:0,values:blankDefaults()}
    check(rows.length===1)
    const {revision,payload}=rows[0]
    const key=await localKey(prefsId,false)
    const plain=await decrypt(key,bindPrefs(revision),payload)
    const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain))
    check(value?.version===1&&value.revision===revision&&validDefaults(value.values)&&
      value.consent===Boolean(value.values.workUS||value.values.sponsorUS))
    guard()
    return {revision,values:value.values}
  }
  if(action==='readDefaults')return preferences()
  if(action==='saveDefaults'){
    const prior=await preferences()
    check(change?.revision===prior.revision&&validDefaults(change.values)&&
      change.consent===Boolean(change.values.workUS||change.values.sponsorUS))
    const revision=prior.revision+1
    check(revision<=2147483647)
    const values={workUS:change.values.workUS,sponsorUS:change.values.sponsorUS}
    const value={version:1,revision,consent:change.consent,values}
    guard()
    const key=await localKey(prefsId,!prior.revision)
    const payload=await encrypt(key,bindPrefs(revision),text(JSON.stringify(value)))
    const written=prior.revision?
      await call('PATCH',{payload,revision},prior.revision,true):
      await call('POST',[{record_key:prefName,payload}],undefined,true)
    check(written.length===1&&written[0].revision===revision&&written[0].payload===payload)
    const verified=await preferences()
    check(verified.revision===revision&&JSON.stringify(verified.values)===JSON.stringify(values))
    return verified
  }
  async function read({id,names,context,source},expectedPayload,measured=false,includeBase=false){
    const rows=await call('GET',undefined,undefined,false,names,measured)
    if(!rows.length)return null
    const [a,b,c]=names.map(k=>rows.find(r=>r.record_key===k))
    check(rows.length===3&&a?.revision===1&&b?.revision===1&&c)
    if(expectedPayload!==undefined)check(c.payload===expectedPayload)
    const key=await localKey(id,false)
    const parts=await Promise.all([a,b,c].map((r,i)=>decrypt(key,context(i,r.revision),r.payload)))
    let packet=await openMaterials(new Blob(parts.slice(0,2)))
    const basePacket=packet
    const state=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(parts[2]))
    check(packet.source===source&&validateAnswers(state.answers)&&state.revision===c.revision)
    if(source===pin)check(Object.keys(state).length===3)
    else {
      check(Number.isSafeInteger(state.parentRevision)&&state.parentRevision>0)
      const updated=Object.hasOwn(state,'intro')
      const revisedPDF=Object.hasOwn(state,'training')
      check(!updated||!revisedPDF)
      check(Object.keys(state).length===(state.beforeMerge?5:4)+(updated||revisedPDF?1:0))
      if(updated){
        check(typeof state.intro==='string'&&state.revision>=2)
        packet=await revisedIntro(packet,decode(state.intro))
      }
      if(revisedPDF){
        check(typeof state.training==='string'&&state.revision>=3)
        packet=await revisedTraining(packet,decode(state.training))
      }
      if(state.beforeMerge)check(validateAnswers(state.beforeMerge))
    }
    if(state.approval!==null){
      check(Number.isSafeInteger(state.approval.at)&&state.approval.at>0&&
        state.approval.digest===await decision(owner,state.revision,state.answers,packet.source))
    }
    guard()
    return includeBase?{packet,state,basePacket}:{packet,state}
  }
  // A replacement is a distinct encrypted packet. Never rewrite the original.
  const prior=await read(original)
  const newer=revised?await read(revised):null
  const previous=newer||prior
  async function verifyParent(result,measured=false){
    const old=await read(original,undefined,measured)
    check(old&&old.state.revision===result.state.parentRevision)
    assertReplacement(old.packet,result.packet)
    return result
  }
  if(newer){
    check(prior&&newer.state.parentRevision<=prior.state.revision)
    assertReplacement(prior.packet,newer.packet)
  }
  const conflict=newer&&newer.state.parentRevision!==prior.state.revision
  if(conflict){
    // Reopening never chooses a winner or mutates either copy. Suppress any old
    // decision and offer an explicit field-by-field comparison on the revised PDF.
    if(action==='read'||action==='import')return {
      packet:newer.packet,state:{...newer.state,approval:null},
      conflict:{revision:prior.state.revision,answers:prior.state.answers}
    }
    check(action==='reconcile')
  }else check(action!=='reconcile')
  if(action==='read')return previous
  const upgrading=action==='replaceResume'
  const target=upgrading||newer?revised:original
  check(target)
  const {id,names,context,source}=target
  if(action==='import'||upgrading){
    const file=upgrading?change.file:change
    check(file.size>0&&file.size<=192000)
    const raw=new Uint8Array(await file.arrayBuffer())
    const verified=await openMaterials(new Blob([raw]))
    if(upgrading){
      check(prior&&!newer&&change.source===pin&&prior.state.revision===change.revision)
      assertReplacement(prior.packet,verified)
    }else{
      if(previous)return previous
      check(verified.source===pin)
    }
    guard()
    const key=await localKey(id,true)
    const middle=Math.ceil(raw.length/2)
    // An unreadable preference must never block an independent new draft or
    // turn a suggestion in the packet into a personal decision.
    let initial
    if(upgrading){
      initial={answers:prior.state.answers,revision:1,approval:null,parentRevision:prior.state.revision}
    }else{
      let defaults=blankDefaults()
      try{defaults=(await preferences()).values}catch{guard()}
      initial={answers:newAnswers(verified,defaults),revision:1,approval:null}
    }
    const rows=await Promise.all([raw.slice(0,middle),raw.slice(middle),text(JSON.stringify(initial))].map(async(part,i)=>({
      record_key:names[i],payload:await encrypt(key,context(i,1),part)
    })))
    check(rows.every(r=>r.payload.length<=131072))
    if(upgrading)check((await read(original))?.state.revision===initial.parentRevision)
    const written=await call('POST',rows,undefined,false,names)
    check(written.length===3&&written.every(r=>r.revision===1&&r.payload===rows[names.indexOf(r.record_key)].payload))
    const saved=await read(target)
    check(saved&&JSON.stringify(saved.state)===JSON.stringify(initial))
    return upgrading?verifyParent(saved):saved
  }
  const active=previous?.packet.source
  if(hasReplacement)check(change?.source===active)
  const trainingUpdate=action==='replaceTraining'
  if(trainingUpdate){
    check(newer&&active===intro.source&&!conflict&&change.confirmReplace===true&&
      change.revision===newer.state.revision&&
      JSON.stringify(change.answers)===JSON.stringify(newer.state.answers))
  }
  const updating=action==='replaceIntro'
  if(updating){
    check(newer&&!newer.state.approval&&!newer.state.intro&&active===replacement.source&&
      newer.state.revision===change.revision&&!conflict)
  }
  check(['save','approve','clear','reconcile','replaceIntro','replaceTraining'].includes(action)&&previous&&previous.state.revision===change.revision)
  const revision=change.revision+1
  let answers=updating||trainingUpdate?previous.state.answers:change.answers
  if(conflict){
    check(change.parentRevision===prior.state.revision&&Array.isArray(change.choices)&&change.choices.length===4)
    answers=prior.state.answers.map((value,i)=>{
      const other=newer.state.answers[i],choice=change.choices[i]
      if(value===other){check(choice==='same');return value}
      check(choice==='original'||choice==='revised')
      return choice==='original'?value:other
    })
    check((await read(original))?.state.revision===change.parentRevision)
  }
  check(validateAnswers(answers)&&revision<=2147483647)
  if(action==='approve')check(!previous.state.approval&&change.opened===true&&ready(answers,change.checks))
  if(previous.state.approval&&!conflict)check((action==='clear'||trainingUpdate)&&JSON.stringify(answers)===JSON.stringify(previous.state.answers))
  if(action==='clear')check(previous.state.approval)
  const approval=action==='approve'?{at:Date.now(),digest:await decision(owner,revision,answers,active)}:null
  const state={answers,revision,approval}
  if(newer){
    state.parentRevision=prior.state.revision
    if(conflict)state.beforeMerge=newer.state.answers
    else if(newer.state.beforeMerge)state.beforeMerge=newer.state.beforeMerge
  }
  if(trainingUpdate){
    // A single conditional save replaces only the PDF and resets approval.
    // Until the exact file and current review agree the old approval is intact.
    const base=await read(revised,undefined,false,true)
    check(base?.packet.source===active&&base.state.revision===change.revision&&
      JSON.stringify(base.state)===JSON.stringify(newer.state))
    state.training=encode(await trainingBytes(base.basePacket,change.file))
    await verifyParent(base)
  }else if(newer?.state.training)state.training=newer.state.training
  else if(updating){
    state.intro=encode(await changedBytes(previous.packet,change.file))
    await verifyParent(previous)
  }else if(newer?.state.intro)state.intro=newer.state.intro
  const key=await localKey(id,false)
  const payload=await encrypt(key,context(2,revision),text(JSON.stringify(state)))
  check(payload.length<=131072)
  const eligible=action==='save'&&change.userSave===true&&newer&&revision===2&&
    source==='9758d0b28fae7fb56d62737265153b99d1a30a315d23da91e5355d75e8925ffc'&&
    JSON.stringify(answers)!==JSON.stringify(previous.state.answers)&&
    globalThis.location?.origin==='https://ascend.kristenmartino.ai'&&request===fetch
  // Consume before transmission, including on timeout or ambiguous completion.
  const measured=eligible&&directTransport()&&await claimDraftCheck()&&directTransport()
  const rows=await call('PATCH',{payload,revision},change.revision,false,names,measured)
  check(rows.length===1&&rows[0].record_key===names[2]&&rows[0].revision===revision&&rows[0].payload===payload)
  const saved=await read(target,measured?payload:undefined,measured)
  check(saved&&JSON.stringify(saved.state)===JSON.stringify(state))
  if(trainingUpdate)check(saved.packet.source===training.source&&saved.state.approval===null)
  if(updating)check(saved.packet.source!==active&&saved.state.approval===null)
  if(newer)await verifyParent(saved,measured)
  guard()
  return measured?{...saved,minimumVerified:true}:saved
}
