import {today} from '../workflow.mjs'

// Calendar dates retain their precision. Never guess a zone for a wall clock.
export function day(raw){
  if(typeof raw!=='string')return ''
  const date=raw.slice(0,10)
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||
    new Date(date).toISOString().slice(0,10)!==date)return ''
  if(raw===date)return date
  if(!/^T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/.test(raw.slice(10))||
    raw.endsWith('-00:00'))return ''
  return today(new Date(raw))
}

export function linkedDate(raw){
  const us=/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(raw)
  if(!us)return day(raw)
  return day([us[3].padStart(4,'20'),us[1].padStart(2,'0'),us[2].padStart(2,'0')].join('-'))
}

export function monday(value){
  if(!day(value))return ''
  const d=new Date(day(value))
  d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7)
  return d.toISOString().slice(0,10)
}

// Typed server-side facts only. Legacy Applied, saved and capture fields
// never establish submission. Return every original observation for review.
export function dates({status='',created='',events=[],tracker='',application='',applied='',confirmed=false}){
  const originals={status,created,events:[...events],tracker,application,applied}
  const submitted=confirmed||events.length>0||/^submitted$/i.test(status)
  const blocked=/^(draft|pending|identified|prepared|preparing|approved|saved|not (?:yet )?(?:submitted|applied))$/i.test(status)
  const facts=[...events.map(raw=>['Application Submitted',raw,day(raw)]),
    ...(application?[['LinkedIn export',application,linkedDate(application)]]:[]),
    ...(tracker?[['Tracker',tracker,day(tracker)]]:[])]
  const first=events.filter(v=>day(v)).sort((a,b)=>Date.parse(a)-Date.parse(b))[0]
  const days=new Set(facts.map(x=>x[2]))
  const conflict=days.size>1||blocked&&submitted
  const valid=submitted&&!blocked
  const date=valid&&!conflict&&facts[0]?.[2]||''
  return {originals,first:first||'',submitted:valid,date,conflict,
    provenance:facts.map(x=>x[0]).filter((v,i,a)=>a.indexOf(v)===i).join(' + ')||'No dated evidence',
    label:conflict?'Date or status disputed':!valid?'Unverified':date||'Submitted · date unknown'}
}
