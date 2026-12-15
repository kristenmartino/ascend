// Sort values come from the same fields as the rendered cells. Never reorder
// persisted records or a batch waiting for approval.
import {strengths} from './career.mjs'

const collator=new Intl.Collator('en',{sensitivity:'base',numeric:true})
const absent=x=>x==null||typeof x==='string'&&!x.trim()||typeof x==='number'&&!Number.isFinite(x)

export function nextOrder(order,key,fallback=''){
  if(order==='+'+key)return '-'+key
  if(order==='-'+key)return fallback
  return '+'+key
}
export function orderRows(rows,order,fields){
  const key=order?.slice(1)
  if(!/^[+-]/.test(order)||!Object.hasOwn(fields,key))return rows
  const sign=order[0]==='-'?-1:1
  // Compute expensive values (dates, action labels) once per row. Ties
  // retain the normal order and missing values stay last either way.
  return rows.map(row=>({row,value:fields[key](row)})).sort(({value:a},{value:b})=>{
    if(absent(a)||absent(b))return Number(absent(a))-Number(absent(b))
    return sign*(typeof a==='number'&&typeof b==='number'?a-b:collator.compare(a,b))
  }).map(item=>item.row)
}

export function applicationOrder(value){
  // Older saved views used dropdown labels.
  if(value==='Company')return '+Company'
  if(value==='Latest applied')return '-Applied'
  if(value==='Oldest applied')return '+Applied'
  return value||''
}
export function nextStep(x){
  return x.due?'Follow up':x.finish?'Review employer form':x.job?.status==='Approved'?'Review approval':
    x.archived?x.repeat?'Review repeat':'Check outcome':'Open role'
}
export const applications={
  Company:x=>x.company,Role:x=>x.title,Source:x=>x.source,Status:x=>x.label,Applied:x=>x.applied,
  Connections:x=>x.people.length,'Next step':nextStep,Family:x=>x.family,Fit:x=>x.score,
  'Follow-up':x=>x.follow,Location:x=>x.location
}
export const organizations={
  Company:x=>x.company,Contacts:x=>x.contacts.length,Applications:x=>x.jobs.length,
  'Outreach idea':x=>x.hook,Sector:x=>x.sector
}
export function lastContact(x){
  const msg=x.messages?.[0],last=x.logs[0]
  if(last&&(!msg||last.date>=msg.at.slice(0,10)))return {date:last.date,label:last.type,imported:false}
  if(msg)return {date:msg.at.slice(0,10),label:msg.direction,imported:true}
  return null
}
const person={Person:x=>x.name,Company:x=>x.company}
export const contacts={
  ...person,Relationship:x=>strengths.indexOf(x.strength)>0?strengths.indexOf(x.strength):null,
  'Last contact':x=>lastContact(x)?.date,Roles:x=>x.roles.length,'Follow-up':x=>x.follow,
  Connected:x=>Date.parse(x.connected),Messages:x=>x.messages?.length||0,Title:x=>x.title
}
export const outreach={
  ...person,'Last activity':x=>x.logs[0]?.date,'Follow-up':x=>x.follow,Total:x=>x.logs.length,
  Activity:x=>x.logs[0]?.type,Channel:x=>x.logs[0]?.channel
}
export const opportunities={
  Role:x=>x.j.title,Company:x=>x.j.company,Stage:x=>x.j.status,Score:x=>x.score,
  'Next action':x=>x.cue,Applied:x=>x.j.appliedOn,
  'Follow-up':x=>x.j.status==='Closed'?null:x.j.followUp,Source:x=>x.j.source
}
