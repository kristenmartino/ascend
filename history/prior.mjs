// Keep the RC6 identity vocabulary stable across reservation and replay.
// A historical address can veto a new attempt, never select its destination.
import {safeUrl,isSubmitted} from '../workflow.mjs'
import {submittedRole,norm} from '../career.mjs'
import {publicPosting} from '../posting.mjs'
import {linkedDate} from './dates.mjs'
const bindings=new WeakMap(), views=new WeakMap(), reviews=new WeakMap()
const ok=v=>{if(!v)throw Error(unavailable)}
const text=v=>typeof v==='string'&&v.trim()!==''&&!v.includes('\0')
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)
export const unavailable='Private history unavailable or stale. Refresh before continuing.'
export const duplicate='A submitted application matches. Check your application archive before proceeding.'
export const possible='Possible previous application. Verify the requisition in your archive first.'
const clean = a => String(a ?? '').trim()
const key = a => clean(a).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const employer = a => key(a).replace(/\s+(inc|corp|corporation|llc|ltd|incorporated|limited)$/,'')
const titleKey = a => key(a).replace(/\bsr\b/g,'senior').replace(/\bjr\b/g,'junior')
function posting(url) {
  if (!safeUrl(url)) return ''
  const u = new URL(url)
  for (const k of [...u.searchParams.keys()]) {
    if (/^(utm_|source$|ref$|gh_src$|trackingId$|trk$|jobSite$)/i.test(k)) u.searchParams.delete(k)
  }
  u.searchParams.sort()
  // Hash routes can identify different openings on the same careers page.
  return u.host.replace(/^www\./,'')+u.pathname.replace(/\/+$/,'')+u.search+(/^#(\/|!)/.test(u.hash)?u.hash:'')
}
function identity(job) {
  const co=employer(job.company), title=titleKey(job.title), req=clean(job.reqId).toLowerCase()
  const link=posting(job.url)
  const external=clean(job.externalId)
  const hard=[link && 'link:'+link, req && co && 'req:'+co+'|'+req,external && 'ext:'+(external.startsWith('ASC-OPP-')?'ascend':key(job.source))+'|'+external].filter(Boolean)
  const pair=co+'|'+title
  if (!hard.length && job.importFingerprint) hard.push('file:'+job.importFingerprint)
  return {hard,pair}
}
function cleanLink(input){
  if(typeof input!=='string'||input.length>2048||!/^https:\/\//i.test(input)||!safeUrl(input))return ''
  const known=publicPosting(input)
  if(known)return known.url
  const u=new URL(input)
  if(u.port||!u.hostname.includes('.')||/^(?:\d+\.){3}\d+$/.test(u.hostname))return ''
  // A fallback is only a reference for a pasted description. Keep simple job IDs
  // but avoid saving session tokens, tracking fields and private fragments.
  const params=new URLSearchParams()
  for(const [k,v] of u.searchParams){
    if(/^(?:job|jobid|job_id|jobNumber|jobReqId|id|jk|gh_jid|reqid|requisitionid|postingid|currentJobId|vacancyId|jobCode|jobPostingId)$/i.test(k)&&/^[\w-]{1,100}$/.test(v))params.set(k,v)
  }
  if(['linkedin.com','www.linkedin.com'].includes(u.hostname)&&/^\/jobs(?:\/|$)/.test(u.pathname)){
    const id=u.searchParams.get('currentJobId')
    return /^\d+$/.test(id||'')?'https://www.linkedin.com/jobs/view/'+id:''
  }
  const route=/^#!?\//.test(u.hash)
  if(route&&!/^#!?\/[a-z0-9_./-]{1,500}$/i.test(u.hash))return ''
  if(!route&&!params.size&&(u.pathname==='/'||/^\/(?:jobs?|openings?|careers?|apply|search)\/?$/i.test(u.pathname)))return ''
  params.sort()
  u.search=params.toString()
  if(!route)u.hash=''
  return u.href
}
function linkKey(input){
  const link=cleanLink(input)
  const src=publicPosting(link)
  if(!src)return link
  if(['builtin','linkedin','nextera','dice','apex','experis','mercor'].includes(src.provider))return src.provider+':'+src.id
  return src.target.toLowerCase()
}
export function keys(job){
  const {hard,pair}=identity(job)
  // Stable IDs are scoped by source below, including across imported datasets.
  for(let i=hard.length-1;i>=0;i--)if(hard[i].startsWith('ext:'))hard.splice(i,1)
  const posting=linkKey(job.url)
  if(posting)hard.push('posting:'+posting)
  const ids=[job.externalId,job.recordId,job.sourceId,job.id].filter(Boolean).map(String)
  // Older LinkedIn exports stored the posting ID only in the canonical URL.
  // Never attribute an employer posting ID to a different discovery source.
  if(norm(job.source)==='linkedin'&&/^linkedin:\d+$/.test(posting)){
    const id=posting.slice('linkedin:'.length)
    if(!ids.includes(id))ids.push(id)
  }
  if(norm(job.source))for(const id of ids)hard.push('source:'+JSON.stringify([norm(job.source),id]))
  return {hard,pair,ids,source:norm(job.source),req:norm(job.reqId)}
}

// Extra alias checks never change the journal's persisted keys.
function aliases(job){
  const item=keys(job)
  const p=publicPosting(job.url)
  if(p&&['greenhouse','lever','ashby'].includes(p.provider))
    item.hard.push('ats:'+p.provider+':'+p.id.toLowerCase())
  return item
}
function compare(a,b){
  const common=a.ids.some(id=>b.ids.includes(id))
  if(a.hard.some(k=>b.hard.includes(k))||common&&a.source&&a.source===b.source)
    return b.undated||b.conflicting?possible:duplicate
  if(common||a.pair!=='|'&&a.pair===b.pair&&!(a.req&&b.req&&a.req!==b.req))return possible
  return ''
}
export function historyIssue(job,items){
  try{
    ok(Array.isArray(items)&&object(job))
    const a=aliases(job)
    let issue=''
    for(const b of items){
      ok(object(b)&&Array.isArray(b.ids)&&Array.isArray(b.hard)&&typeof b.pair==='string'&&
        (b.ids.length||b.hard.length||b.pair.split('|').every(text)))
      const hit=compare(a,b)
      if(hit===duplicate)return hit
      issue=issue||hit
    }
    return issue
  }catch{return unavailable}
}

function priorVersions(job){
  const saved=job.versions??[]
  ok(Array.isArray(saved)&&saved.every(object))
  return saved.filter(v=>v.submittedAt||v.dispatch||v.externalSubmission||v.attemptIds?.length)
}
function attempted(job){
  return isSubmitted(job)||job.externalSubmission||job.dispatch||job.attemptIds?.length||priorVersions(job).length
}
function previous(job){
  const result=[]
  for(const row of [job,...priorVersions(job)]){
    const original={...job,...row}
    result.push(aliases(original))
    if(row.dispatch?.url)result.push(aliases({...original,url:row.dispatch.url}))
    if(row.externalSubmission?.url)result.push(aliases({...original,url:row.externalSubmission.url}))
  }
  return result
}
export function sharedIssue(data,job){
  try{
    ok(Array.isArray(data.jobs)&&text(job.id))
    const prior=data.jobs.filter(j=>j.id!==job.id&&attempted(j))
    return historyIssue(job,prior.flatMap(previous))
  }catch{return unavailable}
}

function parse(owner,row){
  ok(row.owner_id===owner&&/^h:.+/.test(row.record_key)&&typeof row.record_key==='string'&&
    Number.isSafeInteger(row.revision)&&row.revision>0&&typeof row.payload==='string')
  const h=JSON.parse(row.payload)
  ok(object(h))
  for(const field of ['owner','owner_id','ownerId','uid'])if(Object.hasOwn(h,field))ok(h[field]===owner)
  for(const field of ['company','title','recordId','ref','externalId','sourceId','reqId','url','source','applied','portal'])
    ok(h[field]==null||typeof h[field]==='string'&&!h[field].includes('\0'))
  ok(text(h.company)&&text(h.title)||safeUrl(h.url)||[h.recordId,h.ref,h.externalId,h.sourceId].some(text))
  const draft=/^(draft|identified|prepared|not (?:yet )?(?:applied|submitted))$/i.test(norm(h.portal))
  if(draft&&!h.applied&&!h.submittedAt&&!h.dispatch&&!h.externalSubmission&&!h.attemptIds?.length&&
    !priorVersions(h).length&&!/interview|offer|rejected|submitted|reply/i.test(h.outcome||''))return []
  const undated=!linkedDate(h.applied||'')
  const conflicting=draft||!submittedRole({...h,job:null})
  return previous({...h,id:h.ref}).map(x=>Object.freeze({...x,hard:Object.freeze(x.hard),
    ids:Object.freeze(x.ids),undated,conflicting}))
}
export function historyItems(owner,rows,count){
  try{
    ok(text(owner)&&Array.isArray(rows)&&rows.length===count)
    const seen=new Set(),entries=[],items=[]
    for(const row of rows){
      const group=parse(owner,row)
      ok(!seen.has(row.record_key))
      seen.add(row.record_key)
      entries.push(JSON.stringify([row.record_key,row.revision,group]))
      for(const item of group)items.push(item)
    }
    bindings.set(items,{owner,count,inventory:JSON.stringify(entries.sort())})
    return Object.freeze(items)
  }catch{throw Error(unavailable)}
}

// PostgREST reads are only veto inputs. The server must fence the history
// generation across this read, reservation and the final dispatch boundary.
export async function readHistory(base,key,auth,owner,request=fetch,timeout=()=>8000){
  const rows=await readHistoryRows(base,key,auth,owner,request,timeout)
  return historyItems(owner,rows,rows.length)
}
export async function readHistoryRows(base,key,auth,owner,request=fetch,timeout=()=>8000){
  try{
    ok(text(owner)&&text(auth)&&text(key)&&text(base))
    const rows=[]
    let count
    do{
      const params=new URLSearchParams({owner_id:'eq.'+owner,record_key:'like.h:*',
        select:'owner_id,record_key,revision,payload',order:'record_key.asc',offset:String(rows.length),limit:'500'})
      const r=await request(base+'/rest/v1/career_records?'+params,{
        headers:{apikey:key,Authorization:auth,Prefer:'count=exact'},cache:'no-store',redirect:'error',
        signal:AbortSignal.timeout(timeout())})
      ok([200,206].includes(r.status)&&!r.redirected&&['0',null].includes(r.headers.get('age')))
      const page=await r.json()
      const range=r.headers.get('content-range')
      ok(Array.isArray(page))
      if(count===undefined&&!page.length&&range==='*/0')return []
      const bounds=/^(\d+)-(\d+)\/(\d+)$/.exec(range)
      ok(bounds&&page.length>0&&page.length<=500&&+bounds[1]===rows.length&&
        +bounds[2]===rows.length+page.length-1&&Number.isSafeInteger(+bounds[3])&&
        +bounds[3]>+bounds[2]&&(count===undefined||count===+bounds[3]))
      count=+bounds[3]
      rows.push(...page)
    }while(rows.length<count)
    return rows
  }catch{throw Error(unavailable)}
}

export function invalidateHistory(data){
  const view=views.get(data)
  if(view)view.revoked=true
  views.delete(data)
}
export function bindHistory(data,{owner,session,revision,rows,items,count,complete,current}={}){
  invalidateHistory(data)
  try{
    ok(Array.isArray(data.jobs)&&text(owner)&&text(session)&&complete===true&&
      Number.isSafeInteger(revision)&&revision>=0&&typeof current==='function'&&current()===true)
    ok((items===undefined)!==(rows===undefined))
    const list=items??historyItems(owner,rows,count)
    const ref=bindings.get(list)
    ok(ref&&ref.owner===owner&&(count===undefined?items!==undefined:ref.count===count))
    views.set(data,{items:list,owner,session,revision,current,at:Date.now(),inventory:ref.inventory})
    return data
  }catch{throw Error(unavailable)}
}
// Expiry prevents all use of the old view. Only a still-current sign-in
// can use its inventory as a comparison baseline for a separate fresh read.
function connected(v){
  if(!v||v.revoked)return false
  try{
    if(v.current()===true&&!v.revoked&&Date.now()>=v.at)return true
  }catch{}
  v.revoked=true
  return false
}
export function historyRemaining(data){
  const v=views.get(data)
  if(!connected(v)||views.get(data)!==v||v.expired)return 0
  const age=Date.now()-v.at
  if(age>=0&&age<120000)return 120000-age
  v.expired=true
  return 0
}
export function expiredHistory(data){
  const v=views.get(data)
  return !historyRemaining(data)&&v?.expired===true&&!v.revoked
}
export function requireSameHistory(original,fresh,revision,input){
  const base=views.get(original),now=views.get(fresh)
  ok(original!==fresh&&historyRemaining(fresh)>0&&now.revision===revision)
  for(const before of input===undefined?[base]:[base,reviews.get(input)]){
    ok(connected(before)&&before.owner===now.owner&&before.session===now.session&&
      before.revision===revision&&before.inventory===now.inventory)
  }
}
export function inheritHistory(data,next){
  ok(historyRemaining(data)>0)
  views.set(next,views.get(data))
  return next
}
export function localIssue(data,job){
  if(!historyRemaining(data))return unavailable
  return historyIssue(job,views.get(data).items)
}
export function priorIssue(data,job,{destination,runId}={}){
  try{
    ok(historyRemaining(data)>0&&text(job.id)&&data.jobs.filter(j=>j.id===job.id).length===1)
    const original=data.jobs.find(j=>j.id===job.id)
    if(job.historyDuplicate||original.historyDuplicate)return duplicate
    if(job.priorFlag||original.priorFlag)return possible
    if(runId!==undefined)ok(text(runId)&&original.dispatch?.id===runId&&original.dispatch.state==='running'&&
      original.dispatch.url===destination&&original===job&&Array.isArray(job.attemptIds)&&
      job.attemptIds.length===1&&job.attemptIds[0]===runId)
    for(const j of [job,original]){
      if(isSubmitted(j)||j.externalSubmission)return duplicate
      if(priorVersions(j).length||(runId===undefined&&j.attemptIds?.length)||
        (j.dispatch&&runId===undefined))return 'Check the earlier attempt and requisition in Apply. Do not resend.'
    }
    const targets=destination&&destination!==job.url?[job,{...job,url:destination}]:[job]
    for(const target of targets){
      const issue=localIssue(data,target)||sharedIssue(data,target)
      if(issue)return issue
    }
    return ''
  }catch{return unavailable}
}
export function requireClear(data,job,options){
  const issue=priorIssue(data,job,options)
  if(issue)throw Error(issue)
}
export function requireDistinct(jobs,destinations=[]){
  const seen=[]
  for(const [i,j] of jobs.entries()){
    const targets=destinations[i]&&destinations[i]!==j.url?[j,{...j,url:destinations[i]}]:[j]
    for(const target of targets)if(historyIssue(target,seen))throw Error('Select distinct roles and destinations for review.')
    seen.push(...targets.map(aliases))
  }
}
export function rememberReview(data,row){
  ok(historyRemaining(data)>0)
  reviews.set(row,views.get(data))
  return row
}
export function requireReview(data,row,revision,initialRevision){
  ok(historyRemaining(data)>0)
  const before=reviews.get(row),now=views.get(data)
  const age=Date.now()-before?.at
  ok(before&&!before.revoked&&!before.expired&&age>=0&&age<120000&&before.revision===(initialRevision??now.revision)&&
    before.owner===now.owner&&before.session===now.session&&
    before.inventory===now.inventory&&(revision===undefined||revision===now.revision))
}

// Ranking alone is also used by intake and planning on unsaved projections.
// Only action paths require a fresh binding. Never return a private match.
export function rankGuard(data){
  const view=views.get(data)
  if(!view)return ()=>true
  if(!historyRemaining(data))return ()=>false
  const index=new Map()
  const add=(item,id)=>{
    for(const k of [...item.hard,'pair:'+item.pair,...item.ids.map(i=>'id:'+i)]){
      if(!index.has(k))index.set(k,[])
      index.get(k).push({item,id})
    }
  }
  try{
    for(const item of view.items)add(item,null)
    for(const job of data.jobs)if(attempted(job))for(const item of previous(job))add(item,job.id)
    return job=>{
      if(job.priorFlag||job.attemptIds?.length||job.externalSubmission||priorVersions(job).length)return false
      const a=aliases(job)
      return ![...a.hard,'pair:'+a.pair,...a.ids.map(i=>'id:'+i)].some(k=>
        index.get(k)?.some(b=>b.id!==job.id&&compare(a,b.item)))
    }
  }catch{return ()=>false}
}
