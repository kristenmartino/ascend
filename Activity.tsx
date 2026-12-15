import {useEffect,useRef,useState} from 'react'
import {areas,areaOf,byId,coaching,games,resources,spanFor,speechStats,summarize,timeText,tracks} from './activity-model.mjs'
import {clipStore} from './recordings.mjs'
import s from './Activity.module.css'

const label=(date:string,options:any={weekday:'short',month:'short',day:'numeric'})=>
  new Date(date+'T12:00Z').toLocaleDateString('en-US',{...options,timeZone:'UTC'})
const fmt=(n:number)=>String(n).padStart(2,'0')
const duration=(n:number)=>fmt(Math.floor(n/60))+':'+fmt(n%60)
const taskTime=(t:any)=>t.start==null?(t.done?'Done':'Unscheduled'):(Math.floor(t.start/60)%12||12)+':'+fmt(t.start%60)+(t.start>=720?' PM':' AM')
const tasksFor=(day:any)=>(day?.items||[]).filter(t=>t.type==='task').sort((a,b)=>(a.start??1440)-(b.start??1440))
function target(id,links,preview){
  const c=tracks.find(t=>id?.startsWith(t.key+'-'))
  if(c)return 'https://www.coursera.org/specializations/'+c.slug
  if(id==='gpt')return 'https://chatgpt.com/'
  if(id==='claude')return 'https://claude.ai/new'
  if(/^[A-Za-z0-9]{22}$/.test(links?.[id]||''))return 'https://claude.ai/artifact/'+links[id]
  return preview?'https://claude.ai/artifacts':''
}
export function ResourceLink({id,links,preview,children}:any){
  const r=byId(id)
  if(!r)return null
  const href=target(id,links,preview)
  return href?<a className={s.anchor} target="_blank" rel="noopener noreferrer" href={href} title={'Open '+r.title}>{children||'Open'}</a>
    :<span className={s.dim}>{links?'Link unavailable':'Loading…'}</span>
}
export function PlannerActivity({date,today,day,edit,busy,open}:any){
  const logs=day?.sessions||[]
  return <div className={s.strip}>
    <button className={s.jump} onClick={()=>open(true)}>Activity · {timeText(logs.reduce((n,x)=>n+x.minutes,0))} logged</button>
    <div className={s.flex}>
      {date>=today&&<button disabled={busy} className={s.soft} onClick={()=>edit({plan:true})}>Plan activity</button>}
      {date<=today&&<button disabled={busy} className={s.primary} onClick={()=>edit({})}>Log time</button>}
      {date===today&&<button disabled={busy} className={s.soft} onClick={()=>edit({area:'answer'})}>Record answer</button>}
    </div>
  </div>
}
const standard=(area:string,resource?:string)=>{
  const r=byId(resource),key=r?.area||area
  return {area:key,resource:resource||'',title:r?(r.id==='critical-path'?areas.pmp[1]:r.title):areas[key][1],minutes:String(areas[key][2])}
}
const initial=(task:any)=>({...standard(areaOf(task),task.resource),taskId:task.id,title:task.title,minutes:String(task.minutes)})
export function EntryForm({spec,date,today,day,apply,owner,busy,saving,dismiss,error,links,preview}:any){
  const {entry,task,plan}=spec
  const [x,set]=useState<any>(()=>({taskId:'',notes:'',question:'',feedback:'',answer:'',
    ...(task?initial(task):standard(spec.area||'pmp',spec.resource||(!spec.area?'critical-path':''))),...entry,
    ...(!plan&&!entry?{minutes:''}:{})}))
  const update=(v:any)=>set(old=>({...old,...v}))
  const [finish,done]=useState(!!task&&!task.done&&date===today)
  const [issue,warn]=useState('')
  const [active,record]=useState(false)
  const [pending,wait]=useState(false)
  const [clip,take]=useState<Blob|null>(null)
  const [source,link]=useState('')
  const [showPrompt,display]=useState(false)
  const [copied,copy]=useState(false)
  const [elapsed,seconds]=useState(0)
  const [start,startAt]=useState(0)
  const alive=useRef(true)
  const recorder=useRef<MediaRecorder|null>(null)
  const dialog=useRef<HTMLDialogElement>(null)
  const [guard,lock]=useState(false)
  const [changed,dirty]=useState(false)
  const [missing,unavailable]=useState(false)
  const practice=x.area==='answer'||!!x.clip||!!x.answer||!!x.question||!!x.feedback
  const tasks=tasksFor(day),linked=tasks.find(t=>t.id===x.taskId)
  const locked=busy||pending||guard
  const stats=speechStats(x.answer,x.seconds)
  function close(){
    if(saving||guard)return
    if((changed||start||active)&&!window.confirm('Discard this unsaved activity?'))return
    dismiss()
  }
  useEffect(()=>{
    alive.current=true
    const el=dialog.current!
    el.showModal()
    return ()=>{alive.current=false;el.close()
      const r=recorder.current
      if(r&&r.state!=='inactive')r.stop()
      r?.stream.getTracks().forEach(t=>t.stop())}
  },[])
  useEffect(()=>{
    let keep=true
    if(x.clip&&!clip)clipStore(owner,x.clip).then(blob=>{if(keep){take(blob||null);unavailable(!blob)}}).catch(()=>{if(keep)unavailable(true)})
    return ()=>{keep=false}
  },[owner,x.clip,clip])
  useEffect(()=>{
    if(!clip){link('');return}
    const src=URL.createObjectURL(clip);link(src)
    return ()=>URL.revokeObjectURL(src)
  },[clip])
  useEffect(()=>{
    if(!start)return
    const timer=setInterval(()=>seconds(Math.floor((Date.now()-start)/1000)),250)
    return ()=>clearInterval(timer)
  },[start])
  function stopTimer(){
    const sec=Math.max(1,Math.round((Date.now()-start)/1000))
    startAt(0);seconds(0);update({minutes:String(Math.max(1,Math.round(sec/60)))})
  }
  async function begin(){
    warn('');wait(true)
    let stream:MediaStream|undefined
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:true})
      if(!alive.current){stream.getTracks().forEach(t=>t.stop());return}
      const r=new MediaRecorder(stream),parts:Blob[]=[]
      const since=Date.now()
      recorder.current=r
      r.ondataavailable=e=>{if(e.data.size)parts.push(e.data)}
      r.onerror=()=>{warn('The microphone stopped. Check playback before saving.');stream?.getTracks().forEach(t=>t.stop())}
      r.onstop=()=>{
        r.stream.getTracks().forEach(t=>t.stop())
        if(!alive.current)return
        record(false);startAt(0);seconds(0);wait(false)
        if(!parts.length){warn('No sound was captured. Try again or attach a file.');return}
        const sec=Math.max(1,Math.round((Date.now()-since)/1000))
        take(new Blob(parts,{type:r.mimeType||parts[0].type}));dirty(true)
        set(old=>({...old,clip:crypto.randomUUID(),seconds:sec,minutes:old.minutes||String(Math.max(1,Math.round(sec/60)))}))
      }
      r.start();record(true);startAt(since)
    }catch{stream?.getTracks().forEach(t=>t.stop());warn('Microphone unavailable. Allow access in your browser or attach a recording.')}
    finally{if(alive.current)wait(false)}
  }
  async function save(e){
    e.preventDefault()
    if(locked||start||active)return
    lock(true);warn('')
    try{
      const fields={title:x.title,minutes:Number(x.minutes),area:x.area,resource:x.resource||undefined}
      if(clip&&x.clip!==entry?.clip)await clipStore(owner,x.clip,'put',clip)
      const ok=await apply(plan?{kind:'task',...fields}:{kind:'log',entry:{...x,...fields},id:entry?.id,
        complete:finish&&linked&&!linked.done&&date===today})
      if(ok){
        if(entry?.clip&&entry.clip!==x.clip)await clipStore(owner,entry.clip,'delete').catch(()=>{})
        dismiss()
      }else if(clip&&x.clip!==entry?.clip)await clipStore(owner,x.clip,'delete').catch(()=>{})
    }catch{warn('Could not store this recording in your browser. Download it, remove the attachment and save the entry again.')}
    finally{lock(false)}
  }
  async function remove(){
    if(!window.confirm('Remove this time entry'+(entry.clip?' and its recording on this device':'')+'? Task completion stays unchanged.'))return
    lock(true)
    try{
      if(await apply({kind:'unlog',id:entry.id})){
        if(entry.clip)await clipStore(owner,entry.clip,'delete').catch(()=>{})
        dismiss()
      }
    }finally{lock(false)}
  }
  const choices=resources.filter(r=>r.area===x.area)
  const prompt=coaching(x)
  const fileType=clip?.type.startsWith('video/')?'video':'audio'
  const ext=clip?.type.split('/')[1]?.split(';')[0]?.replace(/[^a-z0-9]/gi,'')||'webm'
  return <dialog className={s.dialog} ref={dialog} aria-labelledby="activity-title" onCancel={e=>{e.preventDefault();close()}}>
    <form onSubmit={save} onChange={()=>dirty(true)}>
      <div className={s.head}>
        <div><div className={s.kicker}>{label(date)} · Eastern</div>
          <h2 id="activity-title">{plan?'Plan an activity':entry?'Review session':practice?'Interview practice':'Log time'}</h2></div>
        <button type="button" aria-label="Close activity" className={s.close} onClick={close}>×</button>
      </div>
      <div className={s.body}>
        {!plan&&!entry&&!!tasks.length&&<label>Link to a task
          <select value={x.taskId} disabled={!!start} onChange={e=>{
            const t=tasks.find(v=>v.id===e.target.value)
            update(t?{...initial(t),minutes:x.minutes,finished:false}:{taskId:''});done(!!t&&!t.done&&date===today)
          }}><option value="">Separate session</option>{tasks.map(t=><option key={t.id} value={t.id}>{taskTime(t)} · {t.title}</option>)}</select>
        </label>}
        <div className={s.pair}>
          <label>Activity
            <select value={x.area} disabled={!!start} onChange={e=>{
              const a=e.target.value
              update({...standard(a,a==='pmp'?'critical-path':a==='course'?'interview-0':''),minutes:plan?String(areas[a][2]):x.minutes,finished:false})
            }}>{Object.entries(areas).map(([k,v])=><option value={k} key={k}>{v[0]}</option>)}</select>
          </label>
          <label>{plan?'Planned minutes':'Actual minutes'}
            <input type="number" value={x.minutes} min={1} max={plan?540:1440} required placeholder="Minutes" onChange={e=>update({minutes:e.target.value})}/>
          </label>
        </div>
        {!!choices.length&&<label>{x.area==='course'?'Course':'Practice resource'}
          <select value={x.resource||''} onChange={e=>update({...standard(x.area,e.target.value),minutes:x.minutes,finished:false})}>
            <option value="">Custom</option>
            {x.area==='course'?tracks.map(t=><optgroup key={t.key} label={t.title}>
              {t.lessons.map((title,i)=><option value={t.key+'-'+i} key={i}>{i+1}. {title}</option>)}</optgroup>):
              choices.map(r=><option key={r.id} value={r.id}>{r.title} · {r.detail}</option>)}
          </select></label>}
        {x.resource&&<div className={s.flex}><ResourceLink {...{links,preview}} id={x.resource}>Open {byId(x.resource)?.area==='course'?byId(x.resource)?.detail:byId(x.resource)?.title}</ResourceLink></div>}
        <label>{plan?'Task title':'Session title'}<input required maxLength={180} value={x.title} onChange={e=>update({title:e.target.value})}/></label>
        {plan?<p>Ascend finds an open block in your plan. If the day is full, the task stays on your unscheduled list.</p>:<>
          {!entry&&date===today&&!active&&!clip&&<div className={s.flex}>
            <button type="button" className={s.soft} disabled={pending} onClick={()=>{if(start)stopTimer();else{dirty(true);startAt(Date.now())}}}>{start?'Stop timer · '+duration(elapsed):'Start timer'}</button>
            {!start&&<span className={s.dim}>Or enter minutes above.</span>}
          </div>}
          {linked&&!linked.done&&date===today&&<label className={s.check}><input type="checkbox" checked={finish} onChange={e=>done(e.target.checked)}/>Mark linked task done</label>}
          {x.area==='course'&&x.resource&&<label className={s.check}><input type="checkbox" checked={!!x.finished} onChange={e=>update({finished:e.target.checked})}/>I finished this course</label>}
          {practice&&<section className={s.practice}>
            <label>Interview question
              <textarea rows={2} maxLength={600} placeholder="Tell me about a time you influenced a decision without authority." value={x.question} onChange={e=>update({question:e.target.value})}/>
            </label>
            <div className={s.flex}>
              {active?<strong>Recording from microphone…</strong>:
                !x.clip&&<><button type="button" className={s.primary} disabled={!!start||pending||date!==today} onClick={begin}>{pending?'Connecting…':'Record audio'}</button>
                <label className={s.upload}>Attach audio or video<input type="file" accept="audio/*,video/*" disabled={!!start||pending} onChange={e=>{
                  const f=e.target.files?.[0];if(!f)return
                  if(!/^(audio|video)\//.test(f.type)||f.size>100*1024*1024){warn('Choose an audio or video file up to 100 MB.');e.target.value='';return}
                  warn('');take(f);update({clip:crypto.randomUUID(),seconds:undefined});unavailable(false)
                }}/></label></>}
            </div>
            <p className={s.dim}>Audio captures your microphone only. Clips stay in this browser. Download a copy to keep or share. Notes and transcripts save to your private planner.</p>
            {missing&&x.clip&&<p>Recording unavailable in this browser. Check the device you used to save it.</p>}
            {source&&<>{fileType==='video'?<video src={source} controls/>:<audio src={source} controls/>}
              <div className={s.flex}><a className={s.anchor} download={'Practice-'+date+'-'+x.clip?.slice(0,6)+'.'+ext} href={source}>Download recording</a>
                <button type="button" className={s.link} onClick={()=>{if(window.confirm('Remove this take? Save the entry to confirm the change.')){dirty(true);take(null);update({clip:undefined,seconds:undefined})}}}>Remove take</button></div></>}
            <label>Transcript or written answer<textarea rows={3} maxLength={9000} value={x.answer} placeholder="Paste or type your answer for a quick review." onChange={e=>update({answer:e.target.value})}/></label>
            {stats.words>0&&<p>{stats.words} words · {stats.fillers} possible fillers{stats.pace?' · ~'+stats.pace+' words/min if the transcript matches the recording':''}</p>}
            <div className={s.flex}>
              <button type="button" className={s.soft} onClick={async()=>{display(true);try{await navigator.clipboard.writeText(prompt);copy(true)}catch{copy(false)}}}>Copy coaching prompt</button>
              <ResourceLink id="gpt">ChatGPT</ResourceLink><ResourceLink id="claude">Claude</ResourceLink>
            </div>
            {showPrompt&&<><p>{copied?'Copied.':'Select and copy below.'} Paste in your chat and attach the recording if supported. Nothing is sent automatically.</p><textarea aria-label="Coaching prompt" rows={3} value={prompt} readOnly/></>}
            <label>Feedback and next attempt<textarea rows={3} maxLength={3500} value={x.feedback} placeholder="What will you change on the next take?" onChange={e=>update({feedback:e.target.value})}/></label>
          </section>}
          <label>Notes<textarea rows={2} maxLength={3000} value={x.notes} placeholder="What did you finish? Where should you pick up?" onChange={e=>update({notes:e.target.value})}/></label>
        </>}
      </div>
      <div className={s.foot}>
        {(issue||error)&&<p className={s.error} role="alert">{issue||error}</p>}
        {active&&<button type="button" className={s.stopFooter} onClick={()=>{wait(true);recorder.current?.stop()}}>Stop recording · {duration(elapsed)}</button>}
        <div className={s.flex}>{entry&&<button disabled={locked||active} type="button" className={s.delete} onClick={remove}>Delete entry</button>}
          <button type="button" className={s.soft} disabled={saving||guard} onClick={close}>Cancel</button>
          <button className={s.primary} disabled={locked||!!start||active}>{saving?'Saving…':plan?'Add to plan':entry?'Save changes':'Save session'}</button>
        </div>
      </div>
    </form>
  </dialog>
}

function Summary({summary,choose,date,dates,mode}:any){
  const {actual,planned,done,count,days,sessions,groups}=summary
  const daily=mode==='Day'
  const items=daily?groups:days
  const max=Math.max(1,...items.map(x=>Math.max(x.planned,x.actual)))
  return <div className={s.summary}>
    <div className={s.totals}>
      <div className={s.caption}>Time logged</div>
      <div className={s.big}>{timeText(actual)}</div>
      <div className={s.track}><i style={{width:Math.min(100,100*actual/Math.max(1,planned))+'%'}}/></div>
      <div className={s.caption}>{timeText(planned)} planned · {sessions} {sessions===1?'session':'sessions'}</div>
      <div className={s.bottom}><strong>{done} / {count}</strong> tasks done</div>
    </div>
    <div className={s.chart}>
      <div className={s.spread}><h3>{daily?'Time by activity':mode==='Week'?label(dates[0],{month:'short',day:'numeric'})+' – '+label(dates[6],{month:'short',day:'numeric',year:'numeric'}):label(date,{month:'long',year:'numeric'})}</h3>
        <span className={s.legend}><i/>Logged<i/>Planned</span></div>
      {daily?<div className={s.groupRows}>
        {!items.length&&<p>Plan a session or log work you’ve already done to see your first comparison.</p>}
        {items.map(g=><div className={s.group} key={g.id}><span>{areas[g.id][0]}</span><div>
          <i style={{width:100*g.actual/max+'%'}}/><i style={{width:100*g.planned/max+'%'}}/></div>
          <small>{timeText(g.actual)} / {timeText(g.planned)}</small></div>)}
      </div>:<>
        <div className={s.chartBars} data-mode={mode}>
          {days.map((d,i)=>{
            const tip=label(d.date)+' · '+timeText(d.actual)+' logged / '+timeText(d.planned)+' planned'
            return <button key={d.date} title={tip} aria-label={tip} aria-pressed={d.date===date} onClick={()=>choose(d.date)}>
              <div className={s.columns}>
                <i style={{height:d.actual/max*100+'%'}}/><i style={{height:d.planned/max*100+'%'}}/>
              </div>
              <span>{mode==='Week'?label(d.date,{weekday:'short'}):i===0||(i+1)%5===0?i+1:''}</span>
            </button>})}
        </div>
        <div className={s.spread}><small>Select a day to see its detail.</small><small>Scale to {timeText(max)}</small></div>
      </>}
    </div>
  </div>
}
function Library({links,preview,courses,edit,busy,today,date}:any){
  const [tab,select]=useState('Quick starts')
  const [game,pick]=useState('critical-path')
  const [course,track]=useState('interview')
  const active=tracks.find(t=>t.key===course)!
  const completed=new Set(courses.flatMap(row=>row.completed))
  function actions(area:string,resource?:string){
    return <div className={s.flex}>
      {date>=today&&<button className={s.soft} disabled={busy} onClick={()=>edit({plan:true,area,resource})}>Plan</button>}
      {date<=today&&<button className={s.link} disabled={busy} onClick={()=>edit({area,resource})}>Log</button>}
    </div>
  }
  return <section className={s.card}>
    <h2>Practice & study</h2>
    <div className={s.switcher}>{['Quick starts','Games · '+games.length,'Coursera'].map(n=><button key={n} aria-pressed={tab===n} onClick={()=>select(n)}>{n}</button>)}</div>
    {tab==='Quick starts'?<>
      {['pmp','course','answer','prep','reach','research','apply','other'].map(k=><div className={s.line} key={k}>
        <div className={s.title}><i style={{background:areas[k][3]}}/>{areas[k][0]}</div>
        {actions(k,k==='pmp'?'critical-path':k==='course'?'interview-0':undefined)}
      </div>)}
      <div className={s.resources}>
        {['critical-path','stories','playbook'].map(id=><ResourceLink key={id} {...{id,links,preview}}>{byId(id)?.title}</ResourceLink>)}
      </div>
    </>:tab==='Coursera'?<>
      <label>Specialization<select value={course} onChange={e=>track(e.target.value)}>
        {tracks.map(t=><option value={t.key} key={t.key}>{t.title}</option>)}</select></label>
      <div className={s.spread}><ResourceLink id={active.key+'-0'} {...{links,preview}}>Open Coursera</ResourceLink>
        <strong>{active.lessons.filter((_,i)=>completed.has(course+'-'+i)).length} / {active.lessons.length} finished</strong></div>
      <p className={s.dim}>Check “I finished this course” when you log the final session. Progress is self-reported across all dates.</p>
      {active.lessons.map((name,i)=><div className={s.line} key={name}>
        <div>{completed.has(course+'-'+i)?'✓ ':i+1+'. '}{name}</div>{actions('course',course+'-'+i)}
      </div>)}
    </>:<>
      <label>Study game<select value={game} onChange={e=>pick(e.target.value)}>
        {games.map(([id,title])=><option key={id} value={id}>{title}</option>)}</select></label>
      <h3>{byId(game)!.title}</h3><p>{byId(game)!.detail}</p>
      <div className={s.resources}><ResourceLink id={game} {...{links,preview}}>Open in Claude</ResourceLink>
        <a className={s.anchor} target="_blank" rel="noopener noreferrer" href={'https://github.com/kristenmartino/'+game}>GitHub source</a></div>
      {actions(byId(game)!.area,game)}
      <p className={s.hint}>Use the account that owns the artifact. Log your time here after a round.</p>
    </>}
  </section>
}
export default function Activity(props:any){
  const {day,date,today,open,choose,history,revision,edit,busy,error,notice,refresh,apply,mode,setMode}=props
  const [result,store]=useState<any>(null)
  const [issue,warn]=useState('')
  const dates=spanFor(date,mode)
  const key=[date,mode,revision].join('/')
  const reader=useRef(history)
  reader.current=history
  useEffect(()=>{
    let alive=true
    warn('')
    reader.current(spanFor(date,mode)).then(data=>{if(alive)store({...data,key})}).catch(e=>{if(alive)warn(e.message||'Could not load history.')})
    return ()=>{alive=false}
  },[key])
  const current=result?.key===key
  const list=current?result.rows.filter(r=>r.plan_date!==date):[]
  if(day)list.push({plan_date:date,data:day})
  const summary=summarize(dates,list)
  const tasks=tasksFor(day)
  const logs=day?.sessions||[]
  const selected=summary.days.find(d=>d.date===date)!
  return <section className={s.activity}>
    <div className={s.heading}>
      <div><div className={s.kicker}>{props.preview?'Local preview':'Private planner'} · Eastern time</div><h1>Activity</h1></div>
      <div className={s.flex}>
        {date>=today&&<button className={s.soft} disabled={busy} onClick={()=>edit({plan:true})}>Plan activity</button>}
        {date===today&&<button className={s.soft} disabled={busy} onClick={()=>edit({area:'answer'})}>Record answer</button>}
        {date<=today&&<button className={s.primary} disabled={busy} onClick={()=>edit({})}>Log time</button>}
      </div>
    </div>
    <div className={s.spread}>
      <div className={s.switcher} role="group" aria-label="Time range">
        {['Day','Week','Month'].map(k=><button key={k} aria-pressed={mode===k} onClick={()=>setMode(k)}>{k}</button>)}
      </div>
      <div className={s.dates}>
        <button aria-label={'Previous '+mode} onClick={()=>choose(spanFor(date,mode,-1)[0])}>‹</button>
        <input type="date" aria-label="Activity date" value={date} onChange={e=>choose(e.target.value)}/>
        <button aria-label={'Next '+mode} onClick={()=>choose(spanFor(date,mode,1)[0])}>›</button>
        <button className={s.link} onClick={()=>choose(today)}>Today</button>
      </div>
    </div>
    {(error||issue)&&<div className={s.error} role="alert">{error||issue} <button className={s.link} onClick={refresh}>Reload</button></div>}
    {notice&&!error&&<p role="status" className={s.notice}>{notice}</p>}
    {current?<Summary {...{summary,choose,date,dates,mode}}/>:!issue&&<p role="status">Loading activity…</p>}
    {mode!=='Day'&&current&&<div className={s.breakdown}>{summary.groups.map(g=><span key={g.id}><i style={{background:areas[g.id][3]}}/>{areas[g.id][0]} <b>{timeText(g.actual)}</b></span>)}</div>}
    <div className={s.grid}>
      <div>
        <section className={s.card}>
          <div className={s.spread}><h2>{label(date,{weekday:'long',month:'short',day:'numeric'})}</h2><button className={s.link} onClick={()=>open(false)}>View day plan</button></div>
          <p className={s.hint}>{timeText(selected.actual)} logged · {timeText(selected.planned)} planned</p>
          <div className={s.section}>Checklist</div>
          {!tasks.length&&<p className={s.hint}>{date<today?'No tasks planned.':'Choose Plan next to an activity to add it here and to your agenda.'}</p>}
          {tasks.map(t=>{
            const n=logs.filter(x=>x.taskId===t.id).reduce((sum,x)=>sum+x.minutes,0)
            return <div key={t.id} className={s.line}>
              <label className={s.check}><input type="checkbox" disabled={busy||today!==date} checked={t.done} onChange={()=>apply({kind:'toggle',id:t.id})}/>
                <span><span className={t.done?s.done:''}>{t.title}</span>
                <small>{taskTime(t)} · {timeText(t.originalMinutes||t.minutes)} planned{n?' · '+timeText(n)+' logged':''}</small></span>
              </label>
              <div className={s.flex}>{t.resource&&<ResourceLink {...props} id={t.resource}/>}
                {date<=today&&<button className={s.soft} disabled={busy} onClick={()=>edit({task:t})}>{n?'Log more':'Log time'}</button>}</div>
            </div>})}
          {date===today&&tasks.length>0&&<p className={s.dim}>Checkmarks update the plan. Only saved sessions add time.</p>}
          {date<=today&&<>
            <div className={s.section}>Time log</div>
            {!logs.length&&<p className={s.hint}>No time logged for this date. Add a session even if you didn’t plan it.</p>}
            {[...logs].reverse().map(x=><button className={s.entry} key={x.id} onClick={()=>edit({entry:x})}>
              <i style={{background:areas[x.area][3]}}/><span>{x.title}<small>{areas[x.area][0]}{x.clip?' · Recording':''}{x.feedback?' · Feedback':''}{x.finished?' · Course complete':''}</small></span>
              <strong>{timeText(x.minutes)}</strong><span className={s.edit}>Review</span></button>)}
          </>}
        </section>
      </div>
      <Library {...props} courses={current?result.courses:[]}/>
    </div>
  </section>
}
