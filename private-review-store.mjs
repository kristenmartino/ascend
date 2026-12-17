// A private annotation only. An editable career record cannot grant delivery,
// attest application history or establish that a team member is the applicant.
const unavailable='Private answers unavailable. Check access and reopen this role.'
const conflict='The workspace or draft changed. Copy your edits, refresh and recheck the questions.'
const uncertain='The save could not be verified. Reopen and check your private answers before saving again.'
const invalid='Check the job, materials, questions and current private answers.'
const check=(ok,message=invalid)=>{if(!ok)throw Error(message)}
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const fields=(obj,names)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join(',')===names
const bytes=x=>new TextEncoder().encode(x)
const maxRevision=2147483647
function copyAnswers(answers){
  check(Array.isArray(answers)&&answers.length<=40)
  const strings=Array.from(answers)
  check(strings.every(s=>typeof s==='string'&&s.length<=2500&&!s.includes('\0')&&
    (typeof s.isWellFormed!=='function'||s.isWellFormed())))
  check(bytes(JSON.stringify(strings)).length<=3000)
  return strings
}
function marker(value){
  check(fields(value,'at,digest')&&hex(value.digest)&&Number.isSafeInteger(value.at)&&value.at>0)
  return {digest:value.digest,at:value.at}
}
function snapshot(change){
  check(fields(change,'answers,revision')||fields(change,'answers,approval,revision'))
  const {answers,revision,approval}=change
  check(Number.isSafeInteger(revision)&&revision>=0&&revision<maxRevision)
  const result={answers:copyAnswers(answers),revision}
  if(approval!==undefined){
    check(revision>0)
    result.approval=marker(approval)
  }
  return result
}
async function scope(config,auth,binding,request){
  const owner=auth?.user?.id,token=auth?.access_token,base=config?.base,key=config?.key
  check(typeof owner==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(owner)&&
    (config.owner===undefined||config.owner===owner)&&typeof token==='string'&&token.trim()&&
    typeof key==='string'&&key.trim()&&typeof request==='function',unavailable)
  const url=new URL(base)
  check(url.protocol==='https:'&&!url.username&&!url.password&&url.origin===base.replace(/\/$/,''),unavailable)
  check(fields(binding,'digest,jobId,version')||fields(binding,'digest,jobId,materialDigest,version'))
  const {jobId,version,digest,materialDigest}=binding
  const revision=config.screenRevision
  check(typeof jobId==='string'&&jobId.length<=420&&jobId.trim()===jobId&&jobId&&
    !/[\x00-\x1f\x7f]/.test(jobId)&&Number.isSafeInteger(version)&&version>0&&hex(digest)&&
    (materialDigest===undefined||hex(materialDigest)))
  const id=JSON.stringify(['ascend.screen.v1',owner,jobId,version,digest,materialDigest??null])
  const hash=await crypto.subtle.digest('SHA-256',bytes(id))
  const scopeId=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
  const name='v:screen1:'+scopeId
  const current=()=>check(auth.user?.id===owner&&auth.access_token===token&&
    (config.owner===undefined||config.owner===owner),unavailable)
  async function call(table,params,method='GET',content){
    current()
    const headers={apikey:key,Authorization:'Bearer '+token}
    if(method!=='GET'){
      check(Number.isSafeInteger(revision)&&revision>=0&&revision<=maxRevision&&hex(materialDigest))
      // ASCII JSON preserves non-ASCII job IDs through HTTP header transport.
      // This proof belongs to this write only, never to the key, marker or payload.
      const proof=JSON.stringify({revision,jobId,version,digest,materialDigest})
        .replace(/[^\x20-\x7e]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
      check(proof.length<=4096)
      Object.assign(headers,{'Content-Type':'application/json',Prefer:'return=representation','x-ascend-screen-v1':proof})
    }
    const r=await request(url.origin+'/rest/v1/'+table+'?'+new URLSearchParams(params),{
      method,headers,body:content===undefined?undefined:JSON.stringify(content),
      credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)
    })
    current()
    if(r.status===409)throw Error(conflict)
    check(r.ok&&!r.redirected&&[null,'0'].includes(r.headers?.get?.('age')??null)&&
      (method==='POST'?[200,201]:[200]).includes(r.status),unavailable)
    const rows=await r.json()
    current()
    check(Array.isArray(rows),unavailable)
    return rows
  }
  // RLS only returns the authenticated member. Ensure an INSERT's implicit
  // owner agrees with this session even if the host passed stale UI state.
  const people=await call('members',{select:'id',id:'eq.'+owner,limit:'2'})
  check(people.length===1&&people[0]?.id===owner,unavailable)
  const select='owner_id,record_key,payload,revision'
  const where={select,owner_id:'eq.'+owner,record_key:'eq.'+name}
  function decode(row){
    check(row?.owner_id===owner&&row.record_key===name&&typeof row.payload==='string'&&
      Number.isSafeInteger(row.revision)&&row.revision>0&&row.revision<=maxRevision,unavailable)
    const obj=JSON.parse(row.payload)
    check((fields(obj,'answers,scope,type')||fields(obj,'answers,approval,scope,type'))&&
      obj.type==='private-screen-v1'&&obj.scope===scopeId,unavailable)
    const data={answers:copyAnswers(obj.answers),revision:row.revision}
    if(obj.approval!==undefined){
      check(row.revision>1,unavailable)
      data.approval=marker(obj.approval)
    }
    return data
  }
  async function read(){
    const rows=await call('career_records',{...where,limit:'2'})
    check(rows.length<=1,unavailable)
    return rows.length?decode(rows[0]):{answers:null,revision:0}
  }
  async function save(change){
    const before=await read()
    check(before.revision===change.revision,conflict)
    if(change.approval)check(JSON.stringify(before.answers)===JSON.stringify(change.answers),conflict)
    const revision=change.revision+1
    const payload=JSON.stringify({type:'private-screen-v1',scope:scopeId,answers:change.answers,approval:change.approval})
    const rows=change.revision===0?
      await call('career_records',{select},'POST',{record_key:name,payload}):
      await call('career_records',{...where,revision:'eq.'+change.revision},'PATCH',{payload,revision})
    check(rows.length===1,conflict)
    const wanted=JSON.stringify({...change,revision})
    check(rows[0].payload===payload&&JSON.stringify(decode(rows[0]))===wanted,uncertain)
    const after=await read()
    check(JSON.stringify(after)===wanted,uncertain)
    return after
  }
  return {read,save}
}
export async function readReview(config,auth,binding,request=fetch){
  try{return await (await scope(config,auth,binding,request)).read()}
  catch{throw Error(unavailable)}
}
export async function saveReview(config,auth,binding,change,request=fetch){
  const draft=snapshot(change)
  try{return await (await scope(config,auth,binding,request)).save(draft)}
  catch(e){throw Error(e?.message===conflict?conflict:uncertain)}
}
