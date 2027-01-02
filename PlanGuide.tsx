import {useEffect,useMemo,useRef,useState} from 'react'
import {clock,calendarSummary,timeline} from './planner-engine.mjs'
import {areas,timeText,tracks} from './activity-model.mjs'
import {measures,planningDates,preferences,recommend,timeLabel,weekend} from './adaptive.mjs'
import s from './PlanGuide.module.css'

function useRecent(history,date,reload){
  const [result,set]=useState<any>(null)
  const [retry,again]=useState(0)
  const reader=useRef(history)
  reader.current=history
  useEffect(()=>{
    let valid=true
    const read=()=>{
      reader.current(planningDates(date))
        .then(value=>{if(valid)set({date,value})})
        .catch(()=>{if(valid)set({date,error:true})})
    }
    read()
    return ()=>{valid=false}
  },[date,reload,retry])
  return {value:result?.date===date?result.value:null,error:result?.date===date&&result.error,
    retry:()=>{set(null);again(v=>v+1)}}
}
function calendarNote(day,instant){
  const c=calendarSummary(day)
  if(!c)return 'No calendar snapshot. Check appointments before saving.'
  if(c.conflicts.length)return 'Calendar conflict. Review protected times below.'
  if(Date.parse(c.checkedAt)<instant-900000)return 'Calendar snapshot is over 15 minutes old. Check for changes.'
  return 'Uses your saved calendar times.'
}
function upcoming(day,now){
  return timeline(day).filter(b=>!b.done&&b.type!=='open'&&b.start+b.minutes>now)
}
function nextWork(day,now){
  return upcoming(day,now).find(b=>b.type==='task')
}

export function TodayGuide({data,day,history,go,disabled}:any){
  const [instant,set]=useState(()=>new Date())
  const [refresh,again]=useState(0)
  useEffect(()=>{
    const wake=()=>{if(!document.hidden){set(new Date());again(n=>n+1)}}
    const id=setInterval(()=>set(new Date()),30000)
    const check=setInterval(wake,15*60*1000)
    document.addEventListener('visibilitychange',wake)
    return ()=>{clearInterval(id);clearInterval(check);document.removeEventListener('visibilitychange',wake)}
  },[])
  const recent=useRecent(history,day,refresh)
  const now=clock(instant)
  const plan=useMemo(()=>{
    const h=recent.value
    if(!h)return null
    const saved=h.rows.find(r=>r.plan_date===day)?.data
    const report=recommend({day:saved,data,date:day,current:day,now,history:h,
      goals:preferences(saved,h.rows,day),weekendWork:!!saved?.adaptive})
    const schedule=saved?.adaptive||report.hold?saved:report.base
    const first=schedule&&upcoming(schedule,now)[0]
    const task=schedule&&nextWork(schedule,now)
    const proposed=task&&report.changes.some(x=>x.start===task.start)
    return {saved,report,first,task,proposed}
  },[recent.value,data,day,now])
  if(!plan)return <div className={s.today}>{recent.error?<><span>Unable to check today’s plan.</span><button className={s.text} onClick={recent.retry}>Try again</button></>:<span>Checking your day…</span>}</div>
  const {first,task,saved,report,proposed}=plan
  const review=calendarSummary(saved)?.events.find(e=>!e.choice)
  const item=task||first
  const title=review?(review.title?'Should “'+review.title+'” block your day?':'What’s this all-day event on '+review.calendar+'?'):report.hold&&!saved?.items?.some(t=>t.type==='task')?report.hold:item?timeLabel(item.start)+' · '+item.title:
    now>=1080?'Workday complete. Review anything unfinished.':'No upcoming blocks.'
  return <section className={s.today} aria-label="Today's plan">
    <div className={s.next}>
      <div className={s.label}>{review?'All-day event':proposed?'Suggested first task':item&&item.start<=now?'In progress':task?'Next work block':'Day plan'}</div>
      <strong>{title}</strong>
      <div className={s.sub}>
        {!review&&first&&first!==task&&task&&<span>{timeLabel(first.start)} · {first.title}</span>}
        {review?<span>{review.calendar} · Decide in Planner</span>:report.hold&&saved&&title!==report.hold?<span>{report.hold}</span>:<span>{report.completed} of {report.kept} saved tasks done</span>}
        {!saved?.adaptive&&report.changes.length>0&&<span>{report.changes.length} suggestions</span>}
      </div>
    </div>
    <button className={s.primary} onClick={go} disabled={disabled}>{review?'Review event':saved?.adaptive?'View plan':'Review plan'}</button>
  </section>
}

export function PlanGuide(props:any){
  if(props.date<props.today||props.blocked)return null
  return <LoadedGuide key={props.date} {...props}/>
}
function LoadedGuide(props:any){
  const recent=useRecent(props.history,props.date,props.reloadId)
  if(!recent.value)return <div className={s.today}>{recent.error?<><span>Could not load recent plans. Your saved agenda is unchanged.</span>
    <button className={s.text} onClick={recent.retry}>Try again</button></>:<span>Building your suggested schedule…</span>}</div>
  return <Suggestions {...props} history={recent.value}/>
}
const labels={check:'Submission check',follow:'Follow-up',review:'Review AI draft',draft:'Prepare & review'}
export function Suggestions({day,data,date,today:current,now,timestamp,history,busy,apply,dirty}:any){
  const [expanded,expand]=useState(!day?.adaptive&&!weekend(date))
  const [settings,adjust]=useState(false)
  const saved=preferences(day,history.rows,date)
  const [goals,change]=useState<any>(saved)
  const [durations,resize]=useState<Record<string,number>>({})
  const duration=t=>t.editable?<select aria-label={'Minutes for '+t.title}
    style={{width:'auto',maxWidth:'100%',padding:'4px',fontSize:14}}
    value={t.minutes} onChange={e=>resize({...durations,[t.key]:Number(e.target.value)})}>
    {Array.from(new Set([1,2,3,5,7,10,15,20,25,30,45,60,90,120,t.minutes])).sort((a,b)=>a-b)
      .map(n=><option key={n} value={n}>{n} min</option>)}
  </select>:timeText(t.minutes)
  const [skip,omit]=useState<string[]>([])
  const [gym,includeGym]=useState(false)
  const [rebuild,replace]=useState(false)
  const [optional,optIn]=useState(Boolean(day?.adaptive))
  const min=date===current?now:0
  const report=useMemo(()=>recommend({day,data,date,current,now:min,history,goals,durations,skip,rebuild,weekendWork:optional,gym}),
    [day,data,date,current,min,history,goals,durations,skip,rebuild,optional,gym])
  const {base,changes,deferred,omitted,weekly,free,open,target,hold,replaceable,replaced}=report
  const reviews=changes.filter(t=>t.area==='apply'&&t.jobId&&!t.moved).length
  const total=changes.reduce((sum,t)=>sum+t.minutes,0)
  const next=nextWork(!expanded&&day?day:base,min)
  const empty=changes.length===0
  const changed=JSON.stringify(saved)!==JSON.stringify(goals)
  const invalid=Object.keys(labels).some(k=>!Number.isInteger(goals[k])||goals[k]<1||goals[k]>120)||['buffer',...measures].some(k=>!Number.isInteger(goals[k])||goals[k]<0||goals[k]>(k==='buffer'?240:1200))
  const fix=(k:string,v:any)=>change(old=>({...old,[k]:v}))
  const reset=()=>{resize({});omit([]);replace(false);change(saved);includeGym(false);adjust(false)}
  const save=async e=>{
    e.preventDefault()
    if(busy||hold||dirty||invalid)return
    if(await apply({kind:'adaptive',report})){
      resize({});expand(false);adjust(false);replace(false);omit([]);includeGym(false)
    }
  }
  const optionalDay=weekend(date)&&!optional&&hold==='Weekend plans are optional.'
  const toggle=()=>{if(optionalDay){optIn(true);expand(true)}else expand(!expanded)}
  return <section className={s.guide} aria-label="Adaptive daily planner">
    <div className={s.top}>
      <div className={s.next}>
        <div className={s.label}>{day?.adaptive?'Adaptive plan':'Suggested plan'} · {weekly} submitted · Weekly goal {data.goal.min}–{data.goal.max}</div>
        <h2>{hold||(!expanded&&next?timeLabel(next.start)+' · '+next.title:empty?
          (deferred.length?'No more blocks fit':open?'No extra blocks needed':'No open time left'):
          changes.length+' '+(changes.length===1?'block':'blocks')+' · '+timeText(total)+' of work')}</h2>
        {!hold&&<div className={s.sub}>
          <span>{reviews} new application reviews fit</span>
          <span>{report.capacity?'Use available time':target?target+' at this day’s pace':'On pace for this day'}</span>
          <span>{timeText(expanded?free:open)} left open</span>
          {day&&<span>{report.completed} of {report.kept} saved tasks done</span>}
        </div>}
      </div>
      {(!hold||optionalDay)&&<button type="button" className={s.outline} aria-expanded={expanded} onClick={toggle}>
        {optionalDay?'Plan this weekend day':expanded?'Hide details':day?.adaptive?'Adjust plan':'Review suggestions'}
      </button>}
    </div>
    {expanded&&!hold&&<form onSubmit={save} className={s.detail}>
      {!weekend(date)&&<div className={s.settings}>
        <label>Weekday application reviews
          <select value={goals.volume} onChange={e=>fix('volume',e.target.value)}>
            <option value="minimum">Weekly minimum ({data.goal.min})</option>
            <option value="target">Weekly target ({data.goal.max})</option>
            <option value="capacity">Use available time</option>
          </select>
        </label>
        <p>{report.plannedEarlier>0&&<span>Pace accounts for {report.plannedEarlier} earlier scheduled reviews this week. Only submissions count toward the weekly goal. </span>}Remaining pace · {report.floor} for the minimum · {report.stretch} for the target.
          {report.capacity?'Reviews can continue beyond the weekly target while protecting other goals and your buffer. ':''}This choice carries forward when saved.
          Reviews never submit applications.</p>
      </div>}
      <div className={s.options}>
        <div className={s.flex}>
          <button type="button" className={s.text} aria-expanded={settings} onClick={()=>adjust(!settings)}>Adjust times, goals & buffer</button>
          {!day&&min<=915&&<label className={s.check}><input type="checkbox" checked={gym} onChange={e=>includeGym(e.target.checked)}/>Include gym</label>}
          {replaceable>0&&<label className={s.check}><input type="checkbox" checked={rebuild} onChange={e=>{replace(e.target.checked);omit([])}}/>Rebuild unstarted suggestions ({replaceable})</label>}
        </div>
        {(Object.keys(durations).length>0||skip.length>0||changed||rebuild||gym)&&<button type="button" className={s.text} onClick={reset}>Reset</button>}
      </div>
      {settings&&<div className={s.settings}>
        <h3>Minutes per task</h3>
        <p>Use the time menu on a suggestion for a one-time change. Try 20–30 minutes for a standout role. Rebuild unstarted suggestions to apply new defaults to future blocks on this plan.</p>
        <div className={s.fields}>
          {Object.entries(labels).map(([k,label])=><label key={k}>{label}
            <input type="number" min={1} max={120} required value={goals[k]}
              onChange={e=>fix(k,e.target.value===''?'':Number(e.target.value))}/></label>)}
        </div>
        <h3>Weekly minutes</h3>
        <p>Time you log counts toward these goals. Set a goal to zero to skip it. Change the weekly application target in Workspace settings.</p>
        <div className={s.fields}>
          {[...measures,'buffer'].map(k=><label key={k}>{k==='buffer'?'Daily buffer':areas[k][0]}
            <input type="number" min={0} max={k==='buffer'?240:1200} step={1} required value={goals[k]}
              onChange={e=>fix(k,e.target.value===''?'':Number(e.target.value))}/></label>)}
        </div>
        <div className={s.flex}>
          <label>Coursera track<select value={goals.track} onChange={e=>fix('track',e.target.value)}>
            {tracks.map(t=><option key={t.key} value={t.key}>{t.title}</option>)}</select></label>
          <label className={s.check}><input type="checkbox" checked={goals.carry} onChange={e=>fix('carry',e.target.checked)}/>Carry unfinished tasks from the last 7 days</label>
        </div>
        <p>Saved settings carry forward to new plans. Fixed times, completed blocks and logged work stay in place.</p>
      </div>}
      <div className={s.notes}>
        <span>{calendarNote(day,timestamp)}</span>
        {replaced>0&&<span>Saving replaces {replaced} unstarted suggested blocks. Manual tasks stay in place.</span>}
        {open<goals.buffer&&<span>Only {timeText(open)} open. Reduce your buffer to fit more work.</span>}
      </div>
      {changes.length>0&&<div className={s.proposals}>
        {changes.map(t=><div className={s.row} key={t.key}>
          <div className={s.when}>{timeLabel(t.start)}<small>{duration(t)}</small></div>
          <div className={s.what}><b>{t.title}</b><small>{t.why}</small></div>
          <button type="button" aria-label={'Skip '+t.title} className={s.text} onClick={()=>omit([...skip,t.key])}>Skip</button>
        </div>)}
      </div>}
      {omitted.length>0&&<section className={s.fold}><h3>Skipped</h3>
        {omitted.map(t=><div key={t.key} className={s.compact}><span>{t.title}</span>
          <button className={s.text} type="button" onClick={()=>omit(skip.filter(k=>k!==t.key))}>Restore</button></div>)}</section>}
      {deferred.length>0&&<details className={s.fold}><summary>Couldn’t fit · {deferred.length} suggestions</summary>
        {deferred.map(t=><div key={t.key} className={s.compact}><span>{t.title}</span><small>{duration(t)} · {t.reason}</small></div>)}</details>}
      <div className={s.actions}>
        <p>{invalid?'Check your minute targets in Adjust times, goals & buffer.':dirty?'Save your notes or finish updating the calendar first.':empty&&!replaced?'Adjust your goals or add a task manually.':
          'Only your private schedule changes. Application approvals and submissions stay separate.'}</p>
        <button type="submit" className={s.primary} disabled={busy||dirty||invalid||empty&&!changed&&!replaced&&!gym}>
          {busy?'Saving…':empty&&!replaced&&!gym?'Save goals':day?'Update plan':'Use this plan'}
        </button>
      </div>
    </form>}
  </section>
}
