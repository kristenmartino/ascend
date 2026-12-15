import {readTable,safeUrl,scoreJob,isSubmitted} from './workflow.mjs'
import {validDate,changeDay,createDay,clock,calendarSummary} from './planner-engine.mjs'

export const strengths=['Unrated','Unknown','Cold contact','Referred contact','Acquaintance','Warm contact','Strong tie','Vocal advocate']
export const channels=['LinkedIn','Email','Call','Meeting','Other']
export const events=['Sent','Reply','Conversation','Introduction','Referral offered','Referral made']
export const outcomes=['Unverified','Submitted','Human reply','Screen completed','Interview completed','Offer','Rejected','Closed']
const str=v=>String(v??'').replaceAll('\0','').trim()
export const norm=v=>str(v).normalize('NFKC').toLowerCase()
export const networkLink=v=>{
  try{
    const u=new URL(safeUrl(v))
    if(!(u.hostname==='linkedin.com'||u.hostname.endsWith('.linkedin.com')))return ''
    const m=u.pathname.match(/^\/in\/([^/]+)\/?$/i)
    return m?'https://www.linkedin.com/in/'+m[1]:''
  }catch{return ''}
}
export const profileId=url=>networkLink(url)?'p:'+norm(networkLink(url).split('/').pop()):''
function iso(v){
  const s=str(v).slice(0,10)
  if(validDate(s))return s
  const m=str(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if(m){const d=m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0');if(validDate(d))return d}
  return ''
}
function inputRows(raw,kind){
  const s=raw.replace(/^\uFEFF/,'').trim()
  if(s.startsWith('{')||s.startsWith('[')){
    const parsed=JSON.parse(s)
    const rows=Array.isArray(parsed)?parsed:parsed.applications??parsed.records
    if(!Array.isArray(rows))throw Error('Choose a file containing applications or records.')
    return rows
  }
  const start=kind==='p'?s.search(/^"?First Name"?[,\t]/im):0
  return readTable(start>=0?s.slice(start):s)
}
export function previewRecords(raw,kind,current=[]){
  const incoming=inputRows(raw,kind)
  if(!incoming.length||incoming.length>20000)throw Error('Choose a file with 1 to 20,000 records.')
  const keys=new Set(current.map(r=>r.key))
  const rows=[]
  let skipped=0,duplicates=0
  for(const rawRow of incoming){
    if(!rawRow||typeof rawRow!=='object'){skipped++;continue}
    const row=Object.fromEntries(Object.entries(rawRow).map(([k,v])=>[norm(k).replace(/[^a-z0-9]/g,''),typeof v==='string'||typeof v==='number'?str(v):'']))
    const f=(...keys)=>keys.map(k=>row[k]).find(Boolean)||''
    const company=f('company','companyname','employer').slice(0,240)
    let key,data
    if(kind==='p'){
      const name=[f('firstname'),f('lastname')].filter(Boolean).join(' ')||f('name')
      const url=networkLink(f('url','profileurl','linkedin'))
      key=profileId(url)
      if(!key||!name){skipped++;continue}
      data={name:name.slice(0,180),company,title:f('position','title').slice(0,220),url,connected:f('connectedon').slice(0,36),strength:'Unrated',email:f('emailaddress','email').slice(0,250)}
    }else if(kind==='t'){
      if(!company){skipped++;continue}
      key='t:'+norm(company)
      data={company,sector:f('sector','industry').slice(0,160),url:safeUrl(f('careersurl','url')),hook:f('outreachhook').slice(0,500)}
    }else if(kind==='h'&&row.applicationdate&&row.joburl){
      const id=f('joburl').match(/^https?:\/\/(?:www\.)?linkedin\.com\/jobs\/view\/(\d+)(?:[/?#]|$)/i)?.[1]
      const date=f('applicationdate').replace(/^(\d{1,2}\/\d{1,2}\/)(\d{2})\b/,'$120$2')
      const applied=iso(date)
      if(!id||!applied){skipped++;continue}
      const ref='linkedin-'+id+'-'+applied
      key='h:'+ref
      // Keep the original text. Exported prompts and answers can themselves
      // contain colons, pipes, newlines and repeated field names.
      data={ref,company:company||'Employer unavailable',title:f('jobtitle')||'Role unavailable',
        applied,source:'LinkedIn',portal:'Submitted',outcome:'Not assessed',
        url:'https://www.linkedin.com/jobs/view/'+id,resumeName:f('resumename'),
        responseText:f('questionandanswers'),evidence:'LinkedIn · Job Applications export'}
    }else if(kind==='h'){
      const title=f('title','jobtitle','role'),ref=f('applicationid','submissionid','recordid','localid')
      const recordId=f('recordid','localid')
      if(!company||!title||!ref){skipped++;continue}
      key='h:'+norm(ref)
      data={title:title.slice(0,320),company,applied:iso(f('applieddate','appliedon','appliedinlist','applied')),
        recordId,ref,source:'RocketJob',family:f('rolefamily'),location:f('location','listlocation'),
        url:safeUrl(f('postingurl','posting','url')),portal:f('portalstatus','originalportalstatus','status'),
        outcome:f('localoutcome','outcome')||'Not assessed',highest:f('higheststage'),group:f('opportunitygroup'),
        repeat:Number(f('repeatpostingcount'))>1}
    }else throw Error('Choose an import type.')
    if(key.length>420||JSON.stringify(data).length>24000){skipped++;continue}
    if(keys.has(key)){duplicates++;continue}
    keys.add(key)
    rows.push({key,data,rev:0})
  }
  return {total:incoming.length,skipped,duplicates,rows}
}
export function nextRefresh(date){
  if(!validDate(date||''))return ''
  return new Date(Date.parse(date)+30*86400000).toISOString().slice(0,10)
}
const exactLink=v=>str(v).toLowerCase().split('?')[0].replace(/\/+$/,'')
export function readMessages(raw,me,withText=false,connections=''){
  const owner=profileId(me)
  if(!owner)throw Error('Enter your own LinkedIn profile URL to check conversation participants.')
  const threads=new Map(),byPerson=new Map()
  const allowed=connections?new Set(inputRows(connections,'p').map(r=>exactLink(r?.URL||r?.url||r?.['Profile URL'])).filter(Boolean)):null
  const match=v=>!allowed||exactLink(v)===exactLink(me)||allowed.has(exactLink(v))?profileId(v):''
  const rows=readTable(raw.replace(/^\uFEFF/,''))
  for(const r of rows){
    if(!r)throw Error('Check the message file. A row has missing or extra columns.')
    const id=str(r['CONVERSATION ID'])
    if(!id)continue
    if(!threads.has(id))threads.set(id,{people:new Set(),items:[]})
    const thread=threads.get(id)
    const from=match(r['SENDER PROFILE URL'])
    const recipient=r['RECIPIENT PROFILE URLS']||''
    const to=/[,;\s]/.test(recipient.trim())?'':match(recipient)
    if(!from||!to||from===to||from!==owner&&to!==owner)thread.invalid=true
    thread.people.add(from);thread.people.add(to)
    const stamp=Date.parse(str(r.DATE).replace(' UTC','Z').replace(' ','T'))
    if(!Number.isFinite(stamp))continue
    const item={at:new Date(stamp).toISOString(),direction:from===owner?'Sent':'Received'}
    if(withText&&r.CONTENT){
      const content=str(r.CONTENT)
      const check=content.replace(/https:\/\/(?:www\.)?linkedin\.com\/(?:posts\/[^?\s]*?-|feed\/update\/urn:li:)(?:activity|ugcPost|share)[-:]\d{19}\b/gi,'')
      if(/\b\d{3}-\d{2}-\d{4}\b|\b(?:\d[ -]?){14,18}\d\b|\b(?:password|passwd|api.?key|social security number|ssn|verification code|one.time code|access token)\s*(?:is|:|=|#)|\bsk-[A-Za-z0-9_-]{24,}|BEGIN .*PRIVATE KEY/i.test(check))item.withheld=true
      else item.text=content
    }
    thread.items.push(item)
  }
  for(const t of threads.values()){
    if(t.invalid||t.people.size!==2||!t.people.has(owner))continue
    const other=[...t.people].find(k=>k!==owner)
    byPerson.set(other,[...(byPerson.get(other)||[]),...t.items])
  }
  if(!byPerson.size)throw Error('No one-to-one conversations matched that profile URL.')
  return byPerson
}
export function refreshPeople(raw,current=[],mail=true,messages=new Map()){
  const preview=previewRecords(raw,'p')
  const old=new Map(current.filter(r=>r.key.startsWith('p:')).map(r=>[profileId(r.data.url)||r.key,r]))
  const newRows=[],updates=[]
  let messagesMatched=0,withheld=0
  for(const r of preview.rows){
    const before=old.get(r.key)
    const d=r.data
    if(!mail||!d.email)delete d.email
    const incoming=messages.get(r.key)||[]
    messagesMatched+=incoming.length
    withheld+=incoming.filter(m=>m.withheld).length
    const data={...before?.data,...d,strength:before?.data.strength||'Unrated'}
    if(before){
      for(const k of ['company','title','connected'])if(!d[k]&&before.data[k])data[k]=before.data[k]
      if(data.company!==before.data.company||data.title!==before.data.title)data.verified=false
    }
    if(incoming.length){
      const all=[...(before?.data.messages||[])]
      const seen=new Set()
      for(const msg of incoming){
        const i=all.findIndex((a,k)=>!seen.has(k)&&a.at===msg.at&&a.direction===msg.direction)
        if(i<0){seen.add(all.length);all.push(msg)}
        else{seen.add(i);if(msg.text&&!all[i].text)all[i]=msg}
      }
      data.messages=all.sort((a,b)=>b.at.localeCompare(a.at))
    }
    if(!before)newRows.push({...r,data})
    else if(JSON.stringify(data)!==JSON.stringify(before.data))updates.push({...before,data})
  }
  return {...preview,rows:newRows,updates,messagesMatched,withheld}
}

function byOrg(map,co,value){
  const k=norm(co)
  if(!k)return
  if(!map.has(k))map.set(k,[])
  map.get(k).push(value)
}
export function submittedRole(x){
  return x.job?isSubmitted(x.job):!!x.applied&&!/\b(?:pending|identified|draft|not (?:applied|submitted)|prepared)\b/i.test(x.portal||'')
}

// Join only the private read model. Never patch a shared job or re-key history.
// A posting title alone is not an application ID. A reused ID, conflicting
// details or multiple candidates need review instead of a last-write-wins join.
function linkSubmissions(roles){
  const groups=new Map(),linked=new Set()
  for(const x of roles){
    if(!submittedRole(x))continue
    const source=norm(x.job?x.job.source:x.source),id=str(x.job?x.job.id:x.recordId)
    if(!source||!id)continue
    const key=JSON.stringify([source,id])
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(x)
  }
  for(const matches of groups.values()){
    if(matches.length<2)continue
    const live=matches.find(x=>x.job),past=matches.find(x=>!x.job)
    if(matches.length!==2||!live||!past||['company','title','applied'].some(k=>
      live[k]&&past[k]&&norm(live[k])!==norm(past[k]))){
      for(const x of matches)x.linkConflict=true
      continue
    }
    live.history=past
    for(const k of ['company','title','applied','location','family','url','portal','recordId','ref','highest','outcome','repeat']){
      if(!live[k]&&past[k])live[k]=past[k]
    }
    linked.add(past)
  }
  return roles.filter(x=>!linked.has(x))
}
export function joinCareer(records,jobs,weights,day){
  const indexed=new Map(records.map(r=>[r.key,r]))
  const get=k=>indexed.get(k)?.data
  const people=[],archive=[],targets=[],peopleBy=new Map(),rolesBy=new Map()
  for(const r of records){
    const entity={...r.data,key:r.key,rev:r.rev}
    if(r.key.startsWith('p:')){people.push(entity);byOrg(peopleBy,entity.company,entity)}
    if(r.key.startsWith('h:'))archive.push(entity)
    if(r.key.startsWith('t:'))targets.push(entity)
  }
  const targetSet=new Set(targets.map(t=>norm(t.company)))
  const referred=new Set(people.flatMap(p=>(p.logs||[]).filter(l=>l.type==='Referral made'&&l.role).map(l=>l.role)))
  const roles=linkSubmissions([...jobs.map(job=>({key:'a:'+job.id,title:job.title,company:job.company,job,url:job.url,applied:job.appliedOn,
    family:job.family||job.roleFamily||'',source:job.source||'Direct',location:job.location,score:scoreJob(job,weights).score,
    status:job.status,finish:job.status==='Approved'&&job.dispatch?.state==='manual',active:job.status!=='Closed'})),
    ...archive.map(h=>({...h,archived:true,status:h.outcome==='Not assessed'?'Check outcome':h.outcome,active:false}))])
  const byRole=new Map(),possible=new Map()
  for(const x of roles){
    const primary=get('n:'+x.key)||{}
    x.note=primary
    if(x.history){
      byRole.set(x.history.key,x)
      x.historyNote=get('n:'+x.history.key)||{}
      // Inherit tracking fields until explicitly overridden. Free text stays
      // on its original record. Excluding the old copy must not hide both.
      const {notes,duplicate,...inherited}=x.historyNote
      x.note={...inherited,...primary}
    }
    const outcome=x.history&&x.status==='Applied'&&x.outcome!=='Not assessed'?x.outcome:''
    x.label=x.note.result||outcome||x.status
    x.follow=x.note.follow??x.job?.followUp??''
    x.due=!!x.follow&&x.follow<=day&&!x.note.duplicate&&!['Closed','Rejected'].includes(x.label)
    x.referred=!!x.note.referred||referred.has(x.key)||referred.has(x.history?.key)
    x.people=peopleBy.get(norm(x.company))||[]
    byRole.set(x.key,x)
    byOrg(rolesBy,x.company,x)
    const id=norm(x.company)+'|'+norm(x.title)
    if(possible.has(id)){x.repeat=true;possible.get(id).repeat=true}
    else possible.set(id,x)
    if(x.note.duplicate||x.linkConflict)x.repeat=true
  }
  for(const p of people){
    p.roles=rolesBy.get(norm(p.company))||[]
    p.target=targetSet.has(norm(p.company))
    p.due=!!p.follow&&p.follow<=day
    p.logs=[...(p.logs||[])].sort((a,b)=>b.date.localeCompare(a.date))
    p.current=p.roles.filter(r=>r.active&&!r.note.duplicate&&!['Closed','Rejected'].includes(r.label))
    p.rank=(p.due?1000:0)+(p.current.length?400:0)+(p.target?100:0)+(p.roles.length?50:0)+
      Math.max(0,strengths.indexOf(p.strength))*4+(/recruit|talent acquisition|talent advisor/i.test(p.title)?15:0)+(p.verified?6:0)
  }
  const sortPeople=(a,b)=>b.rank-a.rank||a.name.localeCompare(b.name)
  people.sort(sortPeople);for(const p of peopleBy.values())p.sort(sortPeople)
  return {indexed,roles,archive,people,targets,targetSet,peopleBy,rolesBy,byRole,get}
}
export function reason(p){
  const a=[]
  if(p.due)a.push('Follow-up due '+p.follow)
  if(p.current.length)a.push(p.current.length+' active '+(p.current.length===1?'role':'roles'))
  if(p.target)a.push('Target company')
  const n=p.roles.filter(r=>r.archived||r.history).length
  if(n)a.push(n+' past '+(n===1?'application':'applications'))
  return a.join(' · ')||'No matching job yet'
}
export function noteDraft(p,role){
  const name=p.name.split(/\s+/)[0]
  const about=role?'the '+role.title+' role at '+role.company:(p.company?'opportunities at '+p.company:'my job search')
  return 'Hi '+name+', I’m exploring '+about+'. My background spans analytics, product delivery and billing systems. Would you be open to a short conversation about what the team values, or pointing me toward the right person?'
}
export function insights(roles,people){
  const include=roles.filter(x=>!x.note.duplicate)
  const archive=include.filter(x=>x.archived||x.history)
  const submitted=include.filter(submittedRole)
  const assessed=archive.filter(x=>x.note.result?x.note.result!=='Unverified':!!x.outcome&&x.outcome!=='Not assessed')
  const complete=r=>r.note.interview||['Interview completed','Offer'].includes(r.label)||
    ['Interview','Offer'].includes(r.job?.status)||/hiring manager interview (completed|· no callback)/i.test(r.highest||'')
  const known=submitted.filter(r=>complete(r)||/^(Rejected|Closed|Not moved forward)/.test(r.label))
  const referred=submitted.filter(r=>r.referred)
  const durations=submitted.filter(r=>r.applied&&r.note.reply>=r.applied).map(r=>(Date.parse(r.note.reply)-Date.parse(r.applied))/86400000).filter(Number.isFinite).sort((a,b)=>a-b)
  const n=durations.length
  const sent=people.filter(p=>p.logs.some(l=>l.type==='Sent'))
  const replies=sent.filter(p=>p.logs.some(l=>l.type==='Reply'&&p.logs.some(o=>o.type==='Sent'&&o.date<=l.date)))
  return {total:include.length,archive:archive.length,assessed:assessed.length,employers:new Set(include.map(x=>norm(x.company))).size,
    matched:include.filter(r=>r.people.length).length,interviews:known.filter(complete).length,known:known.length,
    referred:referred.length,converted:referred.filter(complete).length,sent:sent.length,replies:replies.length,
    median:n?(durations[Math.floor((n-1)/2)]+durations[Math.floor(n/2)])/2:null,submitted:submitted.length}
}
export async function planContact(access,p,date,current,minutes,at=new Date()){
  if(!validDate(date)||date<current)throw Error('Pick today or a future date.')
  const row=await access(date),day=row?.data??createDay()
  if(day.items.some(t=>t.contactKey===p.key&&!t.done))throw Error('This person is already on that day’s checklist.')
  if(day.holdChoice==='reserve'||day.holdChoice!=='ignore'&&calendarSummary(day)?.holds.length)
    throw Error('Review the all-day event in Planner or choose a different day.')
  const title=((p.verified?'Follow up with ':'Verify contact · ')+p.name+(p.company?' · '+p.company:'')).slice(0,180)
  const next=changeDay(day,{kind:'task',area:p.verified?'reach':'research',minutes,title},date===current?clock(at):0)
  const task=next.items.find(t=>t.type==='task'&&!day.items.some(old=>old.id===t.id))
  task.contactKey=p.key
  const saved=await access(date,{data:next,expected:row?.revision||0})
  if(!saved?.data.items.some(t=>t.id===task.id))throw Error('Check Planner to confirm your save.')
  return task.start
}
