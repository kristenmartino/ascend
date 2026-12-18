import {dates} from './dates.mjs'
import {safeUrl} from '../workflow.mjs'

export function check(ok){if(!ok)throw Error('History unavailable. Refresh and review.')}
export function exact(o,keys){
  check(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)))
}
export const idOK=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_:.~-]{0,419}$/.test(v)
export const clean=v=>typeof v==='string'?v:''
export const tuple=(...xs)=>JSON.stringify(xs)
// Not tracker stages on this base (#30). Never read as a disposition or as submission evidence.
const unsupported=['Rejected','Not moved forward']
// Keys are history then tracker, regardless of input order. A missing key is
// neutral. Never coerce strings, numbers or null to an applicant decision.
export function flagFor(keys,notes,field){
  let value,invalid=false,conflict=false
  for(const key of keys){
    const note=notes?.[key]
    if(!note||!Object.hasOwn(note,field))continue
    const next=note[field]
    if(typeof next!=='boolean'){invalid=true;continue}
    if(value!==undefined&&value!==next)conflict=true
    value=next
  }
  return {value,invalid,conflict}
}

export function posting(value){
  const safe=safeUrl(value)
  if(!safe||safe.length>2048)return ''
  const url=new URL(safe)
  if(!['www.linkedin.com','linkedin.com'].includes(url.hostname)||url.port)return ''
  const ids=url.searchParams.getAll('currentJobId')
  if(ids.length>1||ids.some(x=>!/^\d+$/.test(x)))return ''
  if(/^\/jobs(?:\/search)?\/?$/.test(url.pathname))return ids[0]||''
  const id=/^\/jobs\/view\/(?:[^/]+-)?(\d+)\/?$/.exec(url.pathname)?.[1]
  return id&&(!ids.length||id===ids[0])?id:''
}

// No arbitrary historical text, drafts, notes or document fields in this projection.
// Only the host's independent evidence registry can supply original responses.
export function attempts(state,registry=()=>({})){
  const {owner,role,records,jobs,additions}=state
  check(owner&&role==='candidate'&&Array.isArray(records)&&Array.isArray(jobs)&&Array.isArray(additions))
  const seen=new Set(),byRef=new Map(),byAlias=new Map(),all=[]
  function add(map,key,x){
    if(!map.has(key))map.set(key,[])
    map.get(key).push(x)
  }
  function push(key,d,revision,job=false){
    check(idOK(key)&&!seen.has(key)&&Number.isSafeInteger(revision)&&revision>0)
    seen.add(key)
    const source=clean(d.source)||(job?'Direct':'Unknown')
    const ref=clean(job?d.id:d.ref),alias=clean(job?d.id:d.recordId)
    const verified=registry(owner,key,revision,d)
    const status=clean(job?d.status:d.portal)
    const held=job&&unsupported.includes(status)
    const note=state.notes?.[key]||{}
    // An automated dispatch badge is not independent receipt verification (#32).
    const automatic=d.dispatch&&d.dispatch.state!=='recorded'||
      d.versions?.some(v=>v.submittedAt&&v.dispatch&&v.dispatch.state!=='recorded')
    const submitted=job&&(!automatic||verified.confirmed===true)&&(['Applied','Interview','Offer'].includes(status)||
      status==='Closed'&&!!(d.submittedAt||d.externalSubmission))
    const raw={created:clean(d.created),applied:clean(d.applied),status,
      confirmed:submitted||verified.confirmed===true,
      tracker:submitted?clean(d.appliedOn):'',events:verified.events||[],
      application:source==='LinkedIn'&&d.evidence==='LinkedIn · Job Applications export'?clean(d.applied):''}
    const x={key,source,ref,alias,revision,job,company:clean(d.company),title:clean(d.title),
      posting:source==='LinkedIn'?posting(d.url):'',time:dates(raw),raw,
      copies:[...(verified.copies||[])],docs:verified.docs||[],outcome:held?'':clean(job?d.status:d.outcome),
      // Outcome evidence per original key, kept before notes merge so a later result cannot erase a milestone (#30).
      outcomes:[held?'':clean(job?d.status:d.outcome),clean(note.result)].filter(Boolean),
      disposition:held?{value:status,source:'tracker'}:null,
      note,keys:[key],review:false}
    if(job&&automatic&&!verified.confirmed){
      x.time={...x.time,date:'',submitted:false,label:'Receipt requires review'}
      x.review=true
    }
    if((d.responseText||state.supplements?.has(key))&&!verified.copies?.length)x.sealed=true
    if(!source.trim()||source!==source.trim()||!idOK(ref)||source==='Unknown'||(!job&&alias&&!idOK(alias)))x.review=true
    if(!job&&ref)add(byRef,tuple(source.toLowerCase(),ref),x)
    if(alias)add(byAlias,tuple(source.toLowerCase(),alias),x)
    all.push(x)
  }
  for(const {key,data,revision} of records){
    check(key.startsWith('h:'))
    push(key,data,revision)
  }
  for(const job of jobs)push('a:'+job.id,job,state.revision+1,true)
  for(const item of additions)if(item.create)push(item.key,item.create,1)
  const lookup=new Map(all.map(x=>[x.key,x]))
  for(const {key,copy,binding} of additions){
    const x=lookup.get(key)
    if(!x||!copy)continue
    if(binding!==bind(x)){x.review=true;continue}
    x.copies.push(copy)
  }
  for(const rows of byRef.values())if(rows.length>1)for(const x of rows)x.review=true
  const linked=new Set()
  for(const rows of byAlias.values()){
    if(rows.length<2)continue
    const job=rows.find(x=>x.job),h=rows.find(x=>!x.job)
    if(rows.length!==2||!job||!h||rows.some(x=>x.review||!x.time.submitted)||
       ['company','title'].some(k=>!job[k]||job[k]!==h[k])){
      for(const x of rows)x.review=true
      continue
    }
    h.keys.push(job.key)
    h.sealed ||= job.sealed
    // A link joins evidence, not just the tracker calendar date. Keep both
    // verified event lists in source order, including repeated observations.
    const events=[...h.time.originals.events,...job.time.originals.events]
    h.time=dates({...h.raw,tracker:job.raw.tracker,events})
    if(h.raw.applied&&job.raw.tracker&&h.raw.applied!==job.raw.tracker&&!h.raw.application){
      h.time={...h.time,conflict:true,date:'',label:'Date disputed'}
    }
    h.tracker=true
    h.copies.push(...job.copies)
    h.docs=[...h.docs,...job.docs]
    h.outcomes.push(...job.outcomes)
    h.disposition ||= job.disposition
    h.note={...h.note,...job.note}
    if(['Interview','Offer','Closed'].includes(job.outcome))h.outcome=job.outcome
    linked.add(job)
  }
  // Resolve identity first. Holding an individual source earlier would split
  // one linked attempt into two exclusions. Keep private notes on their keys.
  const rows=all.filter(x=>!linked.has(x))
  for(const row of rows){
    const duplicate=flagFor(row.keys,state.notes,'duplicate')
    if(duplicate.conflict)row.duplicateConflict=true
    if(duplicate.invalid)row.duplicateInvalid=true
    if(duplicate.conflict||duplicate.invalid)row.review=true
  }
  return rows
}
export const bind=x=>tuple(x.key,x.source,x.ref,x.alias,x.job?tuple(x.company,x.title,x.raw.tracker):x.revision)
