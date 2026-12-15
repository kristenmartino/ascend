import {changeLog,checkActivities} from './activity-model.mjs'
import { isSubmitted, scoreJob } from './workflow.mjs'

import { lockedRun } from './delivery.mjs'

const START=540, END=1080
const newId=()=>globalThis.crypto.randomUUID()
const et=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hourCycle:'h23',hour:'2-digit',minute:'2-digit'})
export function clock(instant=new Date()){
  const [h,m]=et.format(instant).split(':').map(Number)
  return h*60+m
}
export function validDate(value){
  return /^\d{4}-\d\d-\d\d$/.test(value) && isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value
}
function block(id,title,start,minutes,type='routine'){
  return {id,title,start,minutes,type,done:false}
}
const gymBlock=()=>block('gym','Gym, travel and shower',915,75)
export function createDay(gym=false){
  return {gym,notes:'',items:[
    block('dogs','Feed and walk the dogs',540,45),
    block('breakfast','Breakfast',585,15),
    block('lunch','Lunch',720,45),
    ...(gym?[gymBlock()]:[]),
    block('wrap','Review the day and wrap up',1065,15)
  ]}
}
const end=b=>b.start+b.minutes
const byTime=(a,b)=>a.start-b.start
const overlap=(a,b)=>a.start<end(b) && b.start<end(a)
const validTitle=t=>typeof t==='string' && t.trim() && t.length<=180 && !t.includes('\0')
const validDuration=m=>Number.isInteger(m)&&m>0&&m<=END-START
const validTime=b=>Number.isInteger(b.start)&&b.start>=START&&end(b)<=END

// The complete day's partition is derived from stored blocks. Only real items are persisted.
export function timeline(day){
  const rows=[]
  let start=START
  for(const b of day.items.filter(b=>b.start!==null).sort(byTime)){
    if(!validTime(b)||b.start<start) throw Error('Check overlapping blocks and keep the plan between 9 am and 6 pm.')
    if(start<b.start) rows.push(block('gap-'+start,'Open time',start,b.start-start,'open'))
    rows.push(b)
    start=end(b)
  }
  if(start<END)rows.push(block('gap-'+start,'Open time',start,END-start,'open'))
  return rows
}

export function checkDay(day){
  const invalid=()=>{throw Error('Unable to verify this plan. Reload before editing.')}
  if(typeof day?.gym!=='boolean'||typeof day?.notes!=='string'||day.notes.length>4000||day.notes.includes('\0')||
    !Array.isArray(day.items)||day.items.length>200)invalid()
  const ids=new Set()
  for(const b of day.items){
    if(typeof b?.id!=='string'|| !b.id||ids.has(b.id)||!validTitle(b.title)||!validDuration(b.minutes)||
       (b.originalMinutes!==undefined&&(!validDuration(b.originalMinutes)||b.originalMinutes<=b.minutes||!b.done))||
       !['task','fixed','routine','calendar'].includes(b.type)||typeof b.done!=='boolean'||(b.jobId!==undefined&&typeof b.jobId!=='string')||
       (b.type!=='task'&&(b.start===null||b.done))) invalid()
    ids.add(b.id)
  }
  if(day.calendar)calendarSnapshot(day.calendar,day.calendar.date,Infinity)
  if(day.holdChoice!==undefined&&!['reserve','ignore'].includes(day.holdChoice))invalid()
  if(day.holdAnswers!==undefined){
    if(!day.calendar||!Array.isArray(day.holdAnswers)||day.holdAnswers.length!==eventsOf(day.calendar).length||
      day.holdAnswers.some(a=>!a||![null,'reserve','ignore'].includes(a.choice)||!validLabel(a.label)||typeof a.remember!=='boolean')||
      overall(day.holdAnswers)!==day.holdChoice)invalid()
  }
  if(day.reminderRules!==undefined&&(!Array.isArray(day.reminderRules)||!day.reminderRules.every(validRule)))invalid()
  if(day.items.some(b=>b.type==='calendar')&&!day.calendar)invalid()
  const expected=createDay(day.gym).items
  if(day.items.filter(b=>b.type==='routine').length!==expected.length||
    expected.some(r=>!day.items.some(b=>b.type==='routine'&&b.id===r.id&&b.start===r.start&&b.minutes===r.minutes)))invalid()
  checkActivities(day)
  timeline(day)
  return day
}
function firstGap(filled,from,minutes){
  let cursor=Math.max(START,from)
  for(const b of [...filled].sort(byTime)){
    if(cursor+minutes<=b.start) return cursor
    cursor=Math.max(cursor,end(b))
  }
  return cursor+minutes<=END?cursor:null
}

// Keep unaffected placements, then place displaced and unplaced tasks in open time.
// No task is shortened or lost to manufacture a fit.
function refit(day,now){
  const placed=day.items.filter(b=>b.start!==null)
  for(const b of day.items){
    if(b.start!==null||b.done) continue
    b.start=firstGap(placed,now,b.minutes)
    if(b.start!==null)placed.push(b)
  }
  // A long task may fit if one neighboring flexible block shifts. Avoid cascading moves.
  for(const waiting of day.items.filter(b=>b.start===null&&!b.done)){
    const open=END-Math.max(now,START)-placed.reduce((sum,p)=>sum+Math.max(0,end(p)-Math.max(p.start,now)),0)
    if(open<waiting.minutes)continue
    let best=null
    for(const candidate of placed){
      if(candidate.type!=='task'||candidate.done||candidate.start<=now)continue
      const others=placed.filter(b=>b!==candidate)
      const start=firstGap(others,now,waiting.minutes)
      if(start===null)continue
      const moveTo=firstGap([...others,{...waiting,start}],now,candidate.minutes)
      if(moveTo===null)continue
      const delta=Math.abs(moveTo-candidate.start)
      if(!best||delta<best.delta)best={candidate,start,moveTo,delta}
    }
    if(best){
      best.candidate.start=best.moveTo
      waiting.start=best.start
      placed.push(waiting)
    }
  }
}
function addAnchor(day,b,now,away=false){
  if(!validTime(b)||b.start<now)throw Error('Choose a remaining time between 9 am and 6 pm Eastern.')
  for(const old of day.items){
    if(old.start===null||!overlap(b,old))continue
    if(old.type!=='task'||old.done)throw Error('This overlaps “'+old.title+'”. Choose another time.')
    if(old.start<now&&!away)throw Error('“'+old.title+'” is underway. Finish it first or use Away to pause it.')
    if(old.start<now){
      // Preserve elapsed work and requeue only the remaining minutes.
      const elapsed=now-old.start
      day.items.push({...old,id:newId(),jobId:undefined,minutes:elapsed,done:true})
      old.minutes-=elapsed
    }
    old.start=null
  }
  day.items.push(b)
}
export function changeDay(existing,cmd,now){
  if(!Number.isInteger(now)||now<0||now>1439)throw Error('Check the current time.')
  const day=structuredClone(checkDay(existing))
  const item=day.items.find(b=>b.id===cmd.id)
  switch(cmd.kind){
    case 'log':
    case 'unlog': {
      changeLog(day,cmd)
      if(cmd.kind==='log'&&cmd.complete&&cmd.entry.taskId){
        const task=day.items.find(t=>t.id===cmd.entry.taskId&&t.type==='task')
        if(task&&!task.done)return changeDay(day,{kind:'toggle',id:task.id},now)
      }
      return checkDay(day)
    }
    case 'calendar': {
      const incoming=calendarSnapshot(cmd.input,cmd.date)
      if(day.calendar&&Date.parse(day.calendar.checkedAt)>=Date.parse(incoming.checkedAt))throw Error('This calendar check is already saved or a newer check exists.')
      const previous=day.calendar?answersFor(day):[]
      day.calendar=incoming
      const entries=eventsOf(incoming)
      // Carry decisions across refreshes only for an unambiguous named event.
      const answers=entries.map(e=>{
        const same=x=>x.source===e.source&&x.title===e.title
        const old=previous.filter(same)
        return e.title&&old.length===1&&entries.filter(same).length===1
          ?{choice:old[0].choice,label:'',remember:old[0].remember}
          :{choice:null,label:'',remember:false}
      })
      saveAnswers(day,answers)
      break
    }
    case 'hold': {
      const entries=day.calendar?answersFor(day):[]
      const index=cmd.index??(entries.length===1?0:-1)
      const e=entries[index]
      if(!Number.isInteger(index)||!e||!['reserve','ignore'].includes(cmd.choice))throw Error('Choose an all-day event to review.')
      const label=e.title?'':(cmd.label??e.label)
      if(!validLabel(label))throw Error('Use a short event name, up to 180 characters.')
      const title=e.title||label.trim()
      const remember=cmd.remember??e.remember
      if(remember&&!title)throw Error('Name the event before remembering it.')
      if(remember!==e.remember){
        const rules=(day.reminderRules||[]).filter(r=>r.source!==e.source||r.title!==title)
        rules.push({source:e.source,title,enabled:remember,at:Date.now()})
        day.reminderRules=rules
      }
      const answers=entries.map(a=>({choice:a.choice,label:a.label,remember:a.remember}))
      answers[index]={choice:cmd.choice,label:label.trim(),remember}
      saveAnswers(day,answers)
      if(existing.holdChoice!=='reserve'&&day.holdChoice!=='reserve')return checkDay(day)
      break
    }
    case 'task':
    case 'fixed': {
      const {kind,title,start,minutes,jobId,away}=cmd
      if(!validTitle(title))throw Error('Enter a title of 1–180 characters.')
      if(!validDuration(minutes))throw Error('Enter a duration between 1 and 540 minutes.')
      if(day.items.length>=200)throw Error('This day is full. Choose another date.')
      const b=block(newId(),title.trim(),kind==='fixed'?start:null,minutes,kind)
      if(kind==='task'&&cmd.area)b.area=cmd.area
      if(kind==='task'&&cmd.resource)b.resource=cmd.resource
      if(jobId){
        if(day.items.some(t=>t.jobId===jobId))throw Error('This job is already in this plan.')
        b.jobId=jobId
      }
      if(kind==='fixed')addAnchor(day,b,now,away)
      else day.items.push(b)
      break
    }
    case 'gym': {
      if(now>915)throw Error('Gym time has already started. Choose another day.')
      if(!day.gym)addAnchor(day,gymBlock(),now)
      else day.items=day.items.filter(b=>b.id!=='gym')
      day.gym=!day.gym
      break
    }
    case 'notes': {
      if(typeof cmd.notes!=='string'||cmd.notes.length>4000||cmd.notes.includes('\0'))throw Error('Keep notes within 4,000 characters.')
      day.notes=cmd.notes
      return checkDay(day)
    }
    case 'remove':
      if(!item||['routine','calendar'].includes(item.type)||item.done||item.start!==null&&item.start<now)
        throw Error('Only upcoming blocks or unscheduled tasks can be removed.')
      day.items=day.items.filter(b=>b!==item)
      break
    case 'toggle':
      if(item?.type!=='task')throw Error('Choose a task to update.')
      if(item.done&&item.originalMinutes){
        // Keep credited minutes. Reopen the unfinished portion without disturbing newer tasks.
        const remaining=item.originalMinutes-item.minutes
        delete item.originalMinutes
        day.items.push({...item,id:newId(),jobId:undefined})
        item.minutes=remaining
        item.start=null
      }else if(!item.done&&item.start!==null){
        if(item.start>=now)item.start=null
        else if(end(item)>now){
          item.originalMinutes=item.minutes
          item.minutes=now-item.start
        }
      }
      item.done=!item.done
      break
    default: throw Error('Unknown plan action.')
  }
  reconcile(day,now)
  refit(day,now)
  return checkDay(day)
}

export const taskTimes={check:3,follow:5,review:5,draft:10}
export function taskMinutes(raw,key){
  const value=raw?.[key]
  return Number.isInteger(value)&&value>=1&&value<=120?value:taskTimes[key]
}
export function suggestions(data,date,day){
  const used=new Set(day.items.map(b=>b.jobId))
  return data.jobs.flatMap(j=>{
    if(used.has(j.id)||j.status==='Closed')return []
    const due=j.followUp&&j.followUp<=date
    if(!due&&(isSubmitted(j)||!['Approved','Preparing','Saved'].includes(j.status)))return []
    const review=j.versions?.length||j.resume||j.coverLetter||j.answers
    const group=due?0:j.status==='Approved'?1:(review||j.status==='Preparing')?2:3
    const stage=group===2&&!review?3:group
    const label=lockedRun(j)?'Check submission':['Follow up','Review approved application','Review materials','Prepare draft'][stage]
    const kind=lockedRun(j)?'check':['follow','check','review','draft'][stage]
    return [{id:j.id,title:(label+' · '+j.company+' — '+j.title).slice(0,180),
      minutes:taskMinutes(day.adaptive?.goals,kind),
      group,priority:String(j.priority||'Z'),score:scoreJob(j,data.weights).score??-1,due:due?j.followUp:''}]
  }).sort((a,b)=>a.group-b.group||a.due.localeCompare(b.due)||a.priority.localeCompare(b.priority,'en',{numeric:true})||b.score-a.score)
}

// A complete, point-in-time report from the three chosen calendars.
// Every source must explicitly report its busy intervals, even if empty.
// Timed items stay anonymous. Optional allDay names never carry instructions.
const sources=['personal','work','outlook']
const titleFor={personal:'Personal Gmail',work:'Work Gmail',outlook:'Outlook'}
const validLabel=x=>typeof x==='string'&&x.length<=180&&!/[\x00-\x1f\x7f]/.test(x)
const validRule=r=>r&&sources.includes(r.source)&&validLabel(r.title)&&r.title.trim()&&
  typeof r.enabled==='boolean'&&Number.isSafeInteger(r.at)&&r.at>0
function eventsOf(calendar){
  return sources.flatMap(source=>calendar[source].hold?(calendar[source].allDay||['']).map(title=>({
    source,calendar:titleFor[source],title
  })):[])
}
function answersFor(day){
  return eventsOf(day.calendar).map((event,i)=>({...event,...(day.holdAnswers?.[i]||
    {choice:day.holdChoice||null,label:'',remember:false})}))
}
function overall(answers){
  if(answers.some(a=>a.choice==='reserve'))return 'reserve'
  if(answers.length&&answers.every(a=>a.choice==='ignore'))return 'ignore'
}
function saveAnswers(day,answers){
  if(answers.length)day.holdAnswers=answers
  else delete day.holdAnswers
  const choice=overall(answers)
  if(choice)day.holdChoice=choice
  else delete day.holdChoice
}
// A rule can make an unreviewed event informational, never reserve time.
export function matchReminders(day,rules){
  if(!Array.isArray(rules)||!rules.every(validRule))throw Error('Could not verify your reminder preferences.')
  if(!day.calendar)return day
  const next=structuredClone(day)
  const answers=answersFor(day).map(({source,title,choice,label,remember})=>{
    const rule=title&&rules.filter(r=>r.source===source&&r.title===title).sort((a,b)=>b.at-a.at)[0]
    if(rule)remember=rule.enabled
    if(remember&&!choice)choice='ignore'
    return {choice,label,remember}
  })
  saveAnswers(next,answers)
  return checkDay(next)
}
export function calendarSnapshot(input,date,instant=Date.now()){
  const invalid=()=>{throw Error('Use a complete three-calendar update for this date with times in Eastern minutes.')}
  if(!validDate(date)||input?.date!==date||typeof input.checkedAt!=='string'||
     !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(input.checkedAt)||
     !isFinite(Date.parse(input.checkedAt))||Date.parse(input.checkedAt)>instant+60000)invalid()
  const clean={date,checkedAt:new Date(input.checkedAt).toISOString()}
  for(const key of sources){
    const source=input[key]
    if(!Array.isArray(source?.busy)||source.busy.length>96||typeof source.hold!=='boolean')invalid()
    const busy=source.busy.map(span=>{
      if(!Array.isArray(span)||span.length!==2||!span.every(Number.isInteger)||span[0]<0||
        span[1]>1440||span[0]>=span[1])invalid()
      return [span[0],span[1]]
    })
    clean[key]={busy,hold:source.hold}
    if(source.allDay!==undefined){
      if(!Array.isArray(source.allDay)||source.allDay.length>24||!source.allDay.every(validLabel)||
         Boolean(source.allDay.length)!==source.hold)throw Error('List each busy all-day event by name, using "" for an unknown name. Check the all-day flag.')
      clean[key].allDay=source.allDay.map(t=>t.trim())
    }
  }
  return clean
}

export function calendarSummary(day){
  if(!day?.calendar)return null
  const c=day.calendar
  const holds=sources.filter(key=>c[key].hold).map(key=>titleFor[key])
  const intervals=sources.flatMap(key=>c[key].busy)
    .map(([a,b])=>[Math.max(a,START),Math.min(b,END)]).filter(([a,b])=>b>a).sort((a,b)=>a[0]-b[0])
  const merged=[]
  for(const [start,stop] of intervals){
    const last=merged.at(-1)
    if(last&&start<=end(last))last.minutes=Math.max(stop,end(last))-last.start
    else merged.push({start,minutes:stop-start})
  }
  const conflicts=day.items.filter(b=>b.start!==null&&b.type!=='calendar'&&merged.some(m=>overlap(m,b)))
  return {holds,events:answersFor(day),merged,conflicts,checkedAt:c.checkedAt}
}

// Commitments, completed work and work underway win ties. Schedule around
// the union of their time and calendar time and report the exact conflicts.
function reconcile(day,now){
  if(!day.calendar)return
  day.items=day.items.filter(b=>b.type!=='calendar')
  const merged=day.holdChoice==='reserve'?[{start:START,minutes:END-START}]:calendarSummary(day).merged
  for(const b of day.items){
    if(b.type==='task'&&!b.done&&b.start!==null&&b.start>=now&&merged.some(m=>overlap(m,b)))b.start=null
  }
  const anchors=day.items.filter(b=>b.start!==null).sort(byTime)
  for(const m of merged){
    let cursor=m.start
    function fill(to){
      if(to>cursor)day.items.push(block('cal-'+cursor,'Calendar · Busy',cursor,to-cursor,'calendar'))
    }
    for(const b of anchors){
      if(!overlap(m,b))continue
      fill(b.start)
      cursor=Math.max(cursor,end(b))
    }
    fill(end(m))
  }
}

// One explicit action schedules pipeline work. Reserve an hour across the
// day, leave lower-ranked work in the pipeline and never mutate a job.
export function draftWork(day,pipeline,date,now){
  const next=structuredClone(checkDay(day))
  if(calendarSummary(day)?.holds.length&&!day.holdChoice)throw Error('Review your all-day events before drafting work.')
  if(next.items.some(b=>b.start===null&&!b.done))throw Error('Resolve unscheduled tasks before adding more work.')
  let budget=timeline(next).reduce((total,b)=>total+(b.type==='open'?Math.max(0,end(b)-Math.max(b.start,now)):0),0)-60
  let count=0
  for(const job of suggestions(pipeline,date,next)){
    if(budget<1||next.items.length>=200)break
    if(job.minutes>budget)continue
    const start=firstGap(next.items.filter(b=>b.start!==null),now,job.minutes)
    if(start===null)continue
    next.items.push({...block(newId(),job.title,start,job.minutes,'task'),jobId:job.id})
    budget-=job.minutes
    count++
  }
  if(!count)throw Error('No more suggested tasks fit with an hour of open time. Add a task individually to use that time.')
  return checkDay(next)
}
