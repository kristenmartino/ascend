import {taskTimes,taskMinutes,calendarSummary,checkDay,clock,createDay,timeline,validDate} from './planner-engine.mjs'
import {byId,spanFor,tracks} from './activity-model.mjs'
import {candidates,hasDraft} from './daily.mjs'
import {isSubmitted,today,weekCount} from './workflow.mjs'
import {lockedRun} from './delivery.mjs'

export const defaults={...taskTimes,buffer:60,answer:100,reach:100,course:125,pmp:100,carry:true,volume:'minimum',track:'interview'}
export const measures=['answer','reach','course','pmp']
const plus=(date,n)=>spanFor(date,'Day',n)[0]
const tasks=day=>day?.items?.filter(x=>x.type==='task')||[]
const titleKey=t=>t.toLowerCase().trim().replace(/\s+/g,' ')
const identity=t=>t.jobId?'role:'+t.jobId:'task:'+titleKey(t.title)
const weekday=d=>new Date(d+'T12:00Z').getUTCDay()
export const weekend=d=>[0,6].includes(weekday(d))
export function planningDates(date){
  return Array.from({length:21},(_,i)=>plus(date,i-14))
}
export function preferences(day,history,date){
  const recent=history.filter(r=>r.plan_date<date&&r.data.adaptive?.goals)
    .sort((a,b)=>b.plan_date.localeCompare(a.plan_date))
  const raw=day?.adaptive?.goals||recent[0]?.data.adaptive?.goals||{}
  const settings={...defaults}
  for(const k of ['buffer',...measures]){
    if(Number.isInteger(raw[k])&&raw[k]>=0&&raw[k]<=(k==='buffer'?240:1200))settings[k]=raw[k]
  }
  for(const k of Object.keys(taskTimes))settings[k]=taskMinutes(raw,k)
  if(['target','capacity'].includes(raw.volume))settings.volume=raw.volume
  if(typeof raw.carry==='boolean')settings.carry=raw.carry
  if(tracks.some(t=>t.key===raw.track))settings.track=raw.track
  return settings
}
function area(t){
  if(t.area)return t.area
  if(t.jobId)return 'apply'
  // Older custom blocks predate Activity. Infer only for duplicate suppression.
  if(/\bPMP\b|critical path/i.test(t.title))return 'pmp'
  if(/coursera|public speaking/i.test(t.title))return 'course'
  if(/interview (story|practice|answer)|record .*answer|mock interview|rehearse|practice .*story/i.test(t.title))return 'answer'
  if(/network|recruiter|outreach|follow[ -]?up/i.test(t.title))return 'reach'
  if(/application|apply|résumé|resume|tailor|shortlist/i.test(t.title))return 'apply'
  return 'other'
}
function closing(job,date){
  const value=job.postingInfo?.validThrough
  if(!value||!Number.isFinite(Date.parse(value)))return {date:'',end:1440}
  if(validDate(value))return {date:value,end:1440}
  const d=new Date(value)
  return {date:today(d),end:today(d)===date?clock(d):1440}
}
function courseChoice(history,date,track){
  const complete=new Set(history.courses.filter(c=>c.plan_date<=date).flatMap(c=>c.completed))
  const t=tracks.find(x=>x.key===track)
  const i=t.lessons.findIndex((_,n)=>!complete.has(track+'-'+n))
  return i<0?null:byId(track+'-'+i)
}
function remaining(t,d){
  const logged=(d.sessions||[]).filter(l=>l.taskId===t.id).reduce((s,l)=>s+l.minutes,0)
  return Math.max(0,t.minutes-logged)
}
function priorWork(rows,date,current){
  const seen=new Set(),items=[]
  for(const row of rows.filter(r=>r.plan_date<date&&r.plan_date>=plus(date,-7))
    .sort((a,b)=>b.plan_date.localeCompare(a.plan_date))){
    const d=row.data
    // Newest occurrence wins, including a later completion of a carried task.
    for(const t of tasks(d).sort((a,b)=>Number(a.done)-Number(b.done))){
      const key=identity(t)
      if(seen.has(key))continue
      if(!t.done&&row.plan_date>=current)continue
      seen.add(key)
      if(t.done||row.plan_date>=current)continue
      const minutes=remaining(t,d)
      if(minutes>0)items.push({task:t,minutes,date:row.plan_date})
    }
  }
  return items
}
const round5=n=>Math.ceil(n/5)*5
const title=(verb,j)=>(verb+' · '+j.company+' — '+j.title).slice(0,180)
export function recommend({day,data,date,current,now,history,goals,durations={},skip=[],rebuild=false,weekendWork=false,gym=false}){
  if(!validDate(date)||date<current||!Number.isInteger(now)||now<0||now>1439)throw Error('Choose a current or future date.')
  const rows=history.rows
  const prefs=preferences({adaptive:{goals}},rows,date)
  const base=structuredClone(checkDay(day||createDay(gym)))
  if(base.calendar&&base.calendar.date!==date)throw Error('Check the date of this calendar update.')
  const cal=calendarSummary(base)
  const hold=cal?.holds.length&&!base.holdChoice?'Choose how to handle the all-day hold before scheduling.':
    cal?.holds.length&&base.holdChoice==='reserve'?'This day is reserved.':
    weekend(date)&&!weekendWork?'Weekend plans are optional.':''
  const from=Math.max(540,now)
  const pending=new Set((base.sessions||[]).map(l=>l.taskId))
  const replaceable=tasks(base).filter(t=>t.adaptKey&&!t.done&&!pending.has(t.id)&&(t.start===null||t.start>from))
  const replace=new Set(rebuild&&!hold?replaceable.map(t=>t.id):[])
  base.items=base.items.filter(t=>!replace.has(t.id))
  const kept=tasks(base)
  const indexes=new Set(kept.map(identity))
  const keys=new Set(kept.map(t=>t.adaptKey).filter(Boolean))
  const skipped=new Set(skip)
  const recent=rows.filter(r=>r.plan_date!==date)
  const week=spanFor(date,'Week')
  const ahead=recent.filter(r=>r.plan_date>=current)
  const booked=new Set(ahead.flatMap(r=>tasks(r.data).filter(t=>!t.done).map(identity)))
  const credited=Object.fromEntries(measures.map(k=>[k,0]))
  const credit=(k,n)=>{if(Object.hasOwn(credited,k))credited[k]+=n}
  for(const r of recent){
    if(!week.includes(r.plan_date)||r.plan_date>=date)continue
    for(const l of r.data.sessions||[])credit(l.area,l.minutes)
    if(r.plan_date>=current)for(const t of tasks(r.data))if(!t.done)credit(area(t),remaining(t,r.data))
  }
  const priorCredit={...credited}
  for(const l of base.sessions||[])credit(l.area,l.minutes)
  for(const t of kept){
    // Don't ask for a repeat just because a completed task has no time entry.
    if(!t.done||!pending.has(t.id))credit(area(t),remaining(t,base))
  }
  const daysLeft=Math.max(1,week.filter(d=>d>=date&&!weekend(d)).length)
  const weekly=weekCount(data.jobs,date)
  const sent=data.jobs.filter(j=>isSubmitted(j)&&j.appliedOn===date).length
  // Earlier, still-upcoming reviews reserve planning capacity only. Never count
  // them as submissions or credit yesterday's unfinished work against today.
  const pipe=new Map(data.jobs.map(j=>[j.id,j]))
  const reserved=new Set()
  for(const row of ahead){
    if(row.plan_date>=date||!week.includes(row.plan_date))continue
    for(const t of tasks(row.data)){
      const job=t.jobId&&pipe.get(t.jobId)
      if(!job||t.done||t.start==null||area(t)!=='apply'||isSubmitted(job)||
        job.status==='Closed'||job.historyDuplicate||lockedRun(job))continue
      reserved.add(t.jobId)
    }
  }
  const plannedEarlier=reserved.size
  const pace=goal=>Math.max(0,Math.ceil((goal-weekly-plannedEarlier+sent)/daysLeft)-sent)
  const floor=pace(data.goal.min)
  const stretch=pace(data.goal.max)
  const capacity=!weekend(date)&&prefs.volume==='capacity'
  const target=weekend(date)?Math.min(2,floor):prefs.volume==='minimum'?floor:stretch
  const scheduled=kept.filter(t=>area(t)==='apply'&&(!t.jobId||!data.jobs.some(j=>j.id===t.jobId&&isSubmitted(j)))).length
  const gaps=timeline(base).filter(b=>b.type==='open').map(b=>({start:Math.max(from,b.start),end:b.start+b.minutes})).filter(g=>g.end>g.start)
  const open=gaps.reduce((n,g)=>n+g.end-g.start,0)
  let budget=Math.max(0,open-prefs.buffer)
  const changes=[],deferred=[],omitted=[]
  const report={base,changes,deferred,omitted,weekly,plannedEarlier,target,floor,stretch,capacity,open,hold,date,replaceable:replaceable.length,replaced:replace.size,
    goals:prefs,weekend:weekend(date),kept:kept.length,scheduled,free:open,completed:kept.filter(t=>t.done).length}
  if(hold)return report
  const nextDay=plus(date,1)
  const placed=new Set()
  const active=new Set(data.dailyBatch?.date===date&&Array.isArray(data.dailyBatch.ids)?data.dailyBatch.ids:[])
  const manual=j=>lockedRun(j)||j.dispatch?.state==='manual'
  // The day-specific check below interprets each closing instant in Eastern time.
  const validOnDay=j=>{
    const due=closing(j,date)
    return !due.date||due.date>date||due.date===date&&due.end>from
  }
  const eligible=candidates({...data,jobs:data.jobs.filter(j=>isSubmitted(j)||manual(j)||validOnDay(j))},0).map(({job})=>job)
  const eligibleIds=new Set(eligible.map(j=>j.id))
  const urgent=[],standard=[],carry=[]
  for(const j of data.jobs){
    if(!j.id||booked.has('role:'+j.id)||j.status==='Closed'||j.historyDuplicate||!j.title||!j.company)continue
    const due=j.followUp&&validDate(j.followUp)&&j.followUp<=date
    const check=manual(j)&&!isSubmitted(j)
    if(!check&&!due)continue
    urgent.push({jobId:j.id,priority:check?0:1,by:j.followUp||'',minutes:check?prefs.check:prefs.follow,
      title:title(check?'Check prior submission':'Follow up',j),area:check?'other':'reach',
      why:check?'Verify the previous attempt before applying again.':'Follow-up due '+j.followUp+'.'})
  }
  for(const j of eligible){
    const due=closing(j,date)
    const soon=due.date&&due.date<=nextDay
    const approved=j.status==='Approved',review=hasDraft(j)
    const minutes=approved?prefs.check:review?prefs.review:prefs.draft
    const verb=approved?'Check approved application':review?'Review application':'Prepare and review AI draft'
    const info={jobId:j.id,area:'apply',minutes,title:title(verb,j),deadline:due.end,
      priority:soon?2:active.has(j.id)?3:4,by:due.date||'',
      why:soon?'Posting closes '+due.date+(due.end<1440?' at '+timeLabel(due.end)+' ET':'')+'.':
        approved?'Approved and awaiting submission.':active.has(j.id)?'In your selected daily applications.':
        review?'Draft materials are ready to review.':'Ranked by priority and fit in your pipeline.'}
    if(soon&&!booked.has(identity(info)))urgent.push(info)
    else if(!booked.has(identity(info)))standard.push(info)
  }
  if(prefs.carry){
    for(const row of priorWork(recent,date,current)){
      const t=row.task
      if(booked.has(identity(t))||t.jobId&&!eligibleIds.has(t.jobId))continue
      const j=pipe.get(t.jobId)
      const match=j&&standard.find(s=>s.jobId===j.id)
      carry.push({...match,title:match?.title||t.title,minutes:match?Math.min(match.minutes,row.minutes):row.minutes,
        area:match?.area||area(t),resource:t.resource,jobId:t.jobId,why:'Unfinished from '+row.date+'.'})
    }
  }
  let apps=scheduled
  const offer=(task,key=identity(task),move=null,limitDeferrals=false)=>{
    if((!move&&(indexes.has(identity(task))||keys.has(key)))||placed.has(key))return false
    placed.add(key)
    const custom=durations[key]
    if(!move&&Number.isInteger(custom)&&custom>=1&&custom<=540)task={...task,minutes:custom}
    const option={...task,key,editable:!move}
    if(skipped.has(key)){omitted.push(option);indexes.add(identity(task));return false}
    const gap=gaps.find(g=>g.start+task.minutes<=Math.min(g.end,task.deadline??1440))
    if(!gap||budget<task.minutes||base.items.length>=200&&!move){
      if(limitDeferrals&&deferred.length>=12)return false
      deferred.push({...option,reason:!gap?'No block fits':budget<task.minutes?'Buffer protected':'Day is full'})
      return false
    }
    const start=gap.start
    gap.start+=task.minutes
    budget-=task.minutes
    report.free-=task.minutes
    const item=move||{id:crypto.randomUUID(),type:'task',title:task.title,minutes:task.minutes,done:false,area:task.area,adaptKey:key}
    if(task.jobId)item.jobId=task.jobId
    if(task.resource)item.resource=task.resource
    item.start=start
    if(!move){
      base.items.push(item)
      credit(item.area,item.minutes)
      if(item.area==='apply')apps++
    }
    changes.push({...option,start,moved:!!move})
    indexes.add(identity(task))
    return true
  }
  urgent.sort((a,b)=>(a.deadline??1440)-(b.deadline??1440)||a.priority-b.priority||a.by.localeCompare(b.by))
  for(const job of urgent)offer(job)
  for(const t of kept){
    if(t.done||t.start!==null&&t.start+t.minutes>from)continue
    if(t.jobId&&!eligibleIds.has(t.jobId)){
      const job=pipe.get(t.jobId)
      if(!job||job.status==='Closed'||!job.followUp||job.followUp>date||!/^Follow up/.test(t.title))continue
    }
    if(pending.has(t.id))continue
    const currentRole=t.jobId&&pipe.get(t.jobId)
    const deadline=currentRole&&area(t)==='apply'?closing(currentRole,date).end:1440
    offer({...t,area:area(t),deadline,why:t.start===null?'Waiting for open time.':'Earlier block still unchecked. Skip if already done.'},'move:'+t.id,t)
  }
  for(const t of carry)offer(t)
  standard.sort((a,b)=>a.priority-b.priority)
  // Give the first few application reviews the morning slots, then reserve practice time.
  let pos=0
  const fillApps=until=>{
    // A long review might not fit while a later shorter one still does.
    while(apps<until&&pos<standard.length){
      const task=standard[pos++]
      offer(task,identity(task),null,true)
    }
  }
  fillApps(Math.min(target,scheduled+3))
  const course=courseChoice(history,date,prefs.track)
  const activities={
    answer:['Practice and refine STAR answers','stories'],
    reach:['Research contacts and draft outreach',undefined],
    course:course&&['Coursera · '+course.title,course.id],
    pmp:['Critical Path · PMP practice','critical-path']
  }
  for(const k of measures){
    if(!activities[k]||prefs[k]<=0)continue
    const prior=priorCredit[k]
    const owed=Math.max(0,prefs[k]-prior)
    const minutes=Math.min(60,round5(owed/daysLeft-(credited[k]-prior)))
    if(minutes<=0)continue
    const [title,resource]=activities[k]
    offer({title,resource,area:k,minutes,why:'Weekly goal of '+prefs[k]+' min spread over the remaining weekdays.'},'goal:'+k)
  }
  fillApps(capacity?Infinity:target)
  if(apps<target&&pos===standard.length&&!omitted.some(t=>t.area==='apply')&&!standard.some(t=>!indexes.has(identity(t)))&&
    !kept.some(t=>/source roles|shortlist|find new roles/i.test(t.title))){
    offer({title:'Shortlist new roles for the application queue',area:'apply',minutes:30,
      why:'The available roles do not cover the remaining application pace.'},'source')
  }
  changes.sort((a,b)=>a.start-b.start)
  checkDay(base)
  return report
}
export function timeLabel(m){
  return (Math.floor(m/60)%12||12)+':'+String(m%60).padStart(2,'0')+(m>=720?' PM':' AM')
}
export function saveRecommendation(report,date,now){
  if(report.date!==date)throw Error('Check the selected date and recalculate.')
  if(report.hold)throw Error(report.hold)
  if(report.changes.some(t=>t.start<now))throw Error('The start time just passed. Review the updated times and try again.')
  const next=structuredClone(report.base)
  next.adaptive={goals:report.goals,date}
  return checkDay(next)
}
