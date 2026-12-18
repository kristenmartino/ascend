// Server only. The host verifies the session and selects the entire authorized
// projection on each read. No request data is passed into either capability.
import {isDeepStrictEqual} from 'node:util'
import {check,exact,idOK} from './attempts.mjs'
import {stages} from '../workflow.mjs'
import {day,linkedDate} from './dates.mjs'
import {archive,report,select} from './report.mjs'

const token=v=>typeof v==='string' && v.trim()!=='' && v.trim()===v
const tracker=new Set([...stages,'Rejected','Not moved forward'])
const labels=new Set(['Unverified','Not assessed','Human reply','Screen completed','Submitted','Applied','Interview','Interview invited','Interview completed',
  'Rejected','Not moved forward','Closed','Offer','Unknown','Pending','No response','Withdrawn',
  'Saved','Draft','Preparing','Approved','Identified','Prepared','Not submitted','Not applied'])
function label(value){
  if(value!=null && value!=='')check(labels.has(value))
}
function owned(row,owner){
  check(row.owner===owner)
  for(const obj of [row,row.data]){
    if(!obj)continue
    for(const field of ['owner','owner_id','ownerId','uid']){
      if(Object.hasOwn(obj,field))check(obj[field]===owner)
    }
  }
}
function snapshot(state,{uid,sid,pair,role},stamp,registry){
  owned(state,uid)
  check(state.owner===uid && state.role===role && state.sid===sid &&
    state.pair===pair && state.stamp===stamp && token(state.snapshot))
  check(Number.isSafeInteger(state.revision) && state.revision>=0)
  check([state.records,state.jobs,state.privateRows,state.additions].every(Array.isArray))
  // Enrichment is not enabled on this base. Never silently drop a new source.
  check(state.additions.length===0)
  for(const row of [...state.records,...state.jobs,...state.privateRows])owned(row,uid)
  for(const {key,data} of state.records){
    check(idOK(key.slice(2)))
    if(typeof data.portal!=='string'||!/^submitted$/i.test(data.portal))label(data.portal)
    label(data.outcome)
    if(data.created)check(day(data.created))
    if(data.applied)check(typeof data.applied==='string' && linkedDate(data.applied))
  }
  for(const job of state.jobs){
    check(idOK(job.id))
    check(tracker.has(job.status))
    if(job.appliedOn)check(day(job.appliedOn))
    if(job.created)check(day(job.created))
    if(job.applied)check(typeof job.applied==='string' && linkedDate(job.applied))
  }
  const keys=new Set()
  for(const {key,data} of state.privateRows){
    check(idOK(key) && /^(p:|n:)/.test(key) && !keys.has(key))
    keys.add(key)
    label(data.result)
    if(data.reply)check(day(data.reply))
    if(Object.hasOwn(data,'referred'))check(typeof data.referred==='boolean')
  }
  const proofs=[]
  const hub=archive(state,(owner,key,revision)=>{
    const proof=structuredClone(registry(owner,key,revision))
    exact(proof,['owner','key','revision','confirmed','events'])
    check(proof.owner===uid && proof.key===key && proof.revision===revision &&
      typeof proof.confirmed==='boolean' && Array.isArray(proof.events))
    for(const event of proof.events)check(day(event))
    proofs.push(proof)
    return proof
  })
  return {state,proofs,hub}
}

export async function privateReport(host,input){
  try{
    const {read,registry,stamp}=host
    const id=structuredClone(host.id)
    check(id.role==='candidate' && [id.uid,id.sid,id.pair,stamp].every(token))
    check(typeof read==='function' && typeof registry==='function')
    const request=structuredClone(input)
    exact(request,['op','filter','page'])
    check(request.op==='report' && Number.isSafeInteger(request.page) && request.page>=0)
    select([],request.filter)
    const first=snapshot(structuredClone(await read()),id,stamp,registry)
    const result=report(first.hub,request.filter,request.page)
    const {rows}=first.hub
    result.sources=[...new Set(rows.map(r=>r.source))].sort()
    result.review=select(rows,request.filter).filter(x=>x.source!=='Unknown'&&(x.review||!x.time.submitted))
      .slice(0,25).map(({key,company,title,time,review})=>({key,company,title,time,review}))
    const last=snapshot(structuredClone(await read()),id,stamp,registry)
    check(isDeepStrictEqual(first.state,last.state) && isDeepStrictEqual(first.proofs,last.proofs))
    check(isDeepStrictEqual(host.id,id) && host.stamp===stamp && host.read===read && host.registry===registry)
    return result
  }catch{
    throw Error('History unavailable. Refresh and review.')
  }
}
