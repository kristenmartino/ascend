import {attempts,check,exact,flagFor} from './attempts.mjs'
import {day,monday} from './dates.mjs'

const reached=['Interview completed','Interview','Offer']
export function archive(state,registry){
  const notes=Object.create(null),people=[],referrals=new Set(),supplements=new Set()
  for(const {key,data} of state.privateRows||[]){
    if(/^n:(submission|reported):/.test(key))supplements.add(key.slice(key.indexOf(':',2)+1))
    if(key.startsWith('p:')){
      const logs=(data.logs||[]).filter(l=>l.date&&day(l.date)===l.date)
      people.push(logs)
      for(const l of logs)if(l.type==='Referral made')referrals.add(l.role)
    }else if(/^n:[ah]:/.test(key))notes[key.slice(2)]=data
  }
  const rows=attempts({...state,notes,supplements},registry)
  for(const r of rows){
    r.referred=!!r.note.referred||r.keys.some(k=>referrals.has(k))
    // Evidence decides counts; an unsupported tracker value never contributes to them (#30).
    const label=r.note.result||r.outcome
    // The last valid key is the tracker override, not a timestamp.
    const {value:flag,invalid,conflict}=flagFor(r.keys,notes,'interview')
    // Retained evidence from either key counts unless the interview flag was explicitly set to false (#30).
    r.interview=flag===true||reached.includes(label)||
      flag!==false&&r.outcomes.some(l=>reached.includes(l))
    r.known=r.interview||['Rejected','Closed','Not moved forward'].includes(label)
    // Presentation only: keep the evidence label and make any disposition review visible in it.
    const warning=r.disposition?'Disposition review · '+r.disposition.value:''
    const interviewWarning=invalid||conflict?'Interview flag review':''
    r.label=[label||(!warning?'Unknown':''),warning,interviewWarning].filter(Boolean).join(' · ')
  }
  return {rows,people}
}

const fold=s=>s.normalize('NFKC').toLowerCase().trim()
export function select(rows,filter){
  exact(filter,['source','month','query','week'])
  const {source,month,query,week}=filter
  check([source,month,query,week].every(v=>typeof v==='string'&&v.length<=240))
  check((!month||day(month+'-01'))&&(!week||monday(week)===week))
  const terms=fold(query).split(/\s+/)
  return rows.filter(r=>{
    const date=r.time.date
    const text=fold([r.company,r.title,r.ref].join(' '))
    return (!source||source===r.source)&&(!month||date.startsWith(month))&&
      (!week||monday(date)===week)&&terms.every(k=>text.includes(k))
  }).sort((a,b)=>b.time.date.localeCompare(a.time.date)||a.key.localeCompare(b.key)||Number(a.key>b.key)-Number(a.key<b.key))
}
export const eligible=x=>x.time.submitted&&!x.review&&
  (!Object.hasOwn(x.note,'duplicate')||x.note.duplicate===false)
const ratio=(n,d)=>({n,d,rate:d?n/d:null})
export function report({rows,people},filter,page=0){
  const scope=select(rows,filter)
  const selected=scope.filter(eligible)
  const known=selected.filter(x=>x.known),referred=selected.filter(x=>x.referred)
  const interviews=list=>list.filter(x=>x.interview).length
  const durations=[],months=new Map()
  for(const r of selected){
    const date=r.time.date,reply=day(r.note.reply),month=date.slice(0,7)||'Undated'
    months.set(month,(months.get(month)||0)+1)
    if(date&&reply>=date)durations.push((Date.parse(reply)-Date.parse(date))/86400000)
  }
  durations.sort((a,b)=>a-b)
  const n=durations.length
  const sent=people.filter(logs=>logs.some(l=>l.type==='Sent'))
  const replies=sent.filter(logs=>logs.some(l=>l.type==='Reply'&&logs.some(o=>o.type==='Sent'&&o.date<=l.date)))
  check(Number.isSafeInteger(page)&&page>=0&&page*25<Math.max(selected.length,1))
  const summary=x=>({key:x.key,source:x.source,company:x.company,title:x.title,
    time:x.time,label:x.label,referred:x.referred,linked:x.keys.length>1,
    ...(x.disposition&&{disposition:{...x.disposition,review:true}})})
  return {total:selected.length,months:[...months],page,pages:Math.ceil(selected.length/25),
    items:selected.slice(page*25,page*25+25).map(summary),
    excluded:scope.length-selected.length,dispositions:selected.filter(x=>x.disposition).length,
    known:ratio(known.length,selected.length),interviews:ratio(interviews(known),known.length),
    overall:ratio(interviews(selected),selected.length),referrals:ratio(referred.length,selected.length),
    converted:ratio(interviews(referred),referred.length),contacts:ratio(replies.length,sent.length),
    responseDays:n?(durations[Math.floor((n-1)/2)]+durations[Math.floor(n/2)])/2:null}
}
