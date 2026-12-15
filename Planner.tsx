import {useEffect,useMemo,useRef,useState} from 'react'
import {today} from './workflow.mjs'
import {calendarSummary,draftWork,changeDay,clock,createDay,suggestions,timeline,validDate} from './planner-engine.mjs'
import Activity,{EntryForm,PlannerActivity,ResourceLink} from './Activity'
import PlanPanel from './PlanPanel'
import {PlanGuide} from './PlanGuide'
import {saveRecommendation} from './adaptive.mjs'

type Snapshot={plan_date:string,revision:number,data:ReturnType<typeof createDay>}
type Props={
  activity:boolean
  showActivity:(show:boolean)=>void
  history:(dates:string[])=>Promise<any>
  studyLinks:()=>Promise<any>
  owner:string
  data:any
  access:(date:string,change?:{data:Snapshot['data'],expected:number,matchReminders?:boolean})=>Promise<Snapshot|null>
  openJob:(job:any)=>void
  preview:boolean
  onDirty:(dirty:boolean)=>void
}
const explain=(e:unknown)=>e instanceof Error?e.message:'Unable to update this plan.'
function describe(before,after,command){
  const tasks=after.items.filter(x=>x.type==='task'&&!x.done)
  const moved=tasks.filter(x=>x.start!==null && before?.items.some(old=>old.id===x.id&&old.start!==x.start))
  const pending=tasks.filter(x=>x.start===null)
  const change=command==='adaptive'?'Plan saved. Your checklist is in Activity.':command==='draft'?'Added '+(after.items.length-before.items.length)+' tasks. Kept an hour open.':command==='calendar'?'Calendar times updated.':command==='create'?'Plan created.':command==='undo'?'Undone.':command==='notes'?'Private notes saved.':command==='toggle'?'Plan updated. Job status unchanged.':'Plan saved.'
  const first=moved[0]
  const label=(minutes)=>Math.floor(minutes/60)%12||12
  const time=(minutes)=>label(minutes)+':'+String(minutes%60).padStart(2,'0')+(minutes<720?' am':' pm')
  return [change,first&&('Moved “'+first.title+'” to '+time(first.start)+'.'),
    moved.length>1&&('Also moved '+(moved.length-1)+' more.'),
    pending.length>0&&(pending.length+' waiting for open time.')].filter(Boolean).join(' ')
}
export default function Planner({data,access,openJob,preview,onDirty,activity,showActivity,history,studyLinks,owner}:Props){
  const [mode,setMode]=useState('Week')
  const [modal,edit]=useState<any>(null)
  const [links,setLinks]=useState<any>(null)
  const [panelDirty,mark]=useState(false)
  const linkReader=useRef(studyLinks)
  useEffect(()=>{
    let alive=true
    linkReader.current().then(value=>{if(alive)setLinks(value)}).catch(()=>{if(alive)setLinks({})})
    return ()=>{alive=false}
  },[])
  const [instant,tick]=useState(()=>new Date())
  const [date,setDate]=useState(()=>today())
  const [load,reload]=useState(0)
  const [row,setRow]=useState<Snapshot|null>(null)
  const [prior,remember]=useState<Snapshot['data']|null>(null)
  const [ready,setReady]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,fail]=useState('')
  const [notice,tell]=useState('')
  const [blocked,block]=useState(false)
  const saving=useRef(false)
  const editing=useRef(false)
  editing.current=panelDirty||!!modal||busy
  useEffect(()=>{onDirty(panelDirty||!!modal||busy)},[panelDirty,modal,busy,onDirty])
  useEffect(()=>()=>onDirty(false),[onDirty])
  const version=useRef(0)
  version.current=row?.revision??0
  const [syncWarning,setSyncWarning]=useState('')
  const read=useRef(access)
  read.current=access
  useEffect(()=>{
    const interval=setInterval(()=>tick(new Date()),15000)
    return ()=>clearInterval(interval)
  },[])
  useEffect(()=>{
    let ignore=false
    setSyncWarning('');setReady(false);setRow(null);remember(null);tell('');fail('');block(false)
    read.current(date).then(value=>{
      if(!ignore){setRow(value);setReady(true)}
    }).catch(e=>{if(!ignore){fail(explain(e));block(true);setReady(true)}})
    return ()=>{ignore=true}
  },[date,load])

  // Check the authenticated Ascend day for changes made from another session.
  // Never replace a pending edit or imply that this calls a calendar provider.
  useEffect(()=>{
    if(!ready||blocked||preview||date<today())return
    let active=true,reading=false
    const check=async()=>{
      if(document.hidden||saving.current||reading)return
      const rev=version.current
      reading=true
      try{
        const fresh=await read.current(date)
        if(!active||saving.current||rev!==version.current)return
        setSyncWarning('')
        if(fresh&&fresh.revision>rev){
          if(editing.current){setSyncWarning('A newer plan is available. Copy any edits before reloading.');return}
          setRow(fresh);remember(null);tell('Updated from another Ascend session.')
        }
      }catch{if(active)setSyncWarning('Could not check Ascend for changes. Showing the last saved plan.')}
      finally{reading=false}
    }
    const timer=setInterval(check,15*60*1000)
    document.addEventListener('visibilitychange',check)
    return ()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',check)}
  },[date,ready,blocked,preview,load])
  const day=row?.data
  const choices=useMemo(()=>day?suggestions(data,date,day):[],[day,data,date])
  function choose(value:string){
    if(saving.current||!validDate(value)||date===value)return
    setReady(false);setDate(value)
  }
  async function apply(cmd:any){
    if(saving.current||!ready||blocked)return false
    const at=new Date()
    const current=today(at)
    const logging=['log','unlog'].includes(cmd.kind)
    if(logging&&date>current){fail('Log time on or after the day you do the work.');return false}
    if(date<current&&!logging||cmd.kind==='toggle'&&date!==current||cmd.complete&&date!==current){
      fail('Only today’s tasks can be marked done. Past dates are read-only.')
      return false
    }
    fail('');tell('');tick(at)
    let next
    try{
      if(cmd.kind==='undo'&&prior)next=prior
      else if(cmd.kind==='adaptive')next=saveRecommendation(cmd.report,date,date===current?clock(at):0)
      else if(cmd.kind==='create'&&!day)next=createDay(cmd.gym)
      else if(!day&&(cmd.kind==='log'||cmd.kind==='task'))next=changeDay(createDay(false),cmd,date===current?clock(at):0)
      else if(day&&cmd.kind==='draft')next=draftWork(day,data,date,date===current?clock(at):0)
      else if(cmd.kind==='calendar'){
        let input
        try{input=JSON.parse(cmd.text)}catch{throw Error('Paste the full calendar JSON for this date.')}
        next=changeDay(day||createDay(false),{kind:'calendar',date,input},date===current?clock(at):0)
      }
      else if(day)next=changeDay(day,cmd,date===current?clock(at):0)
      else throw Error('Create a plan for this date first.')
    }catch(e){fail(explain(e));return false}
    saving.current=true;setBusy(true)
    try{
      const matchReminders=cmd.kind==='calendar'&&calendarSummary(next).events.some(e=>e.title)
      const saved=await access(date,{data:next,expected:row?.revision??0,matchReminders})
      if(!saved)throw Error('Could not confirm this save. Reload the plan.')
      remember(['undo','calendar','log','unlog'].includes(cmd.kind)?null:day||(cmd.kind==='adaptive'?createDay(false):null))
      setRow(saved);tell(logging?(cmd.kind==='log'?'Time saved.':'Entry removed.'):describe(day,next,cmd.kind))
      return true
    }catch(e){
      fail(explain(e));block(true)
      return false
    }finally{saving.current=false;setBusy(false)}
  }
  if(!ready)return <p role="status" style={{paddingTop:32}}>Loading private plan…</p>
  const shared={mode,setMode,date,today:today(instant),day,edit,links,preview,open:showActivity,busy:busy||blocked,apply}
  const resource=(id:string)=><ResourceLink id={id} links={links} preview={preview}/>
  return <>
    {modal&&<EntryForm {...shared} spec={modal} owner={owner} error={error} saving={busy} dismiss={()=>{fail('');edit(null)}}/>}
    {activity?<Activity {...shared} revision={row?.revision||0} history={history} choose={choose} error={error||syncWarning} notice={notice} refresh={()=>reload(n=>n+1)}/>:
    <PlanPanel key={date+'-'+load}
    {...{date,choose,busy,error,notice,preview,blocked,syncWarning}} onDirty={mark} renderResource={resource} edit={edit} tools={<PlannerActivity {...shared}/>}
    guide={<PlanGuide {...shared} data={data} now={clock(instant)} timestamp={instant.getTime()} blocked={blocked} history={history}
      dirty={panelDirty} reloadId={load} key={date+'-'+load+'-'+(row?.revision??0)}/>}
    calendar={calendarSummary(day)} timestamp={instant.getTime()}
    decide={decision=>apply({kind:'hold',...decision})}
    updateCalendar={text=>apply({kind:'calendar',text})} draft={()=>apply({kind:'draft'})}
     today={today(instant)} now={clock(instant)}
    day={day??null} rows={day?timeline(day):[]} backlog={day?.items.filter(b=>b.start===null)??[]}
    suggestions={choices} canUndo={Boolean(prior)&&!blocked} undo={()=>apply({kind:'undo'})}
    reload={()=>{if(!saving.current)reload(n=>n+1)}}
    create={gym=>apply({kind:'create',gym})}
    addTask={(title,minutes)=>apply({kind:'task',title,minutes})}
    addFixed={(title,start,minutes,away=false)=>apply({kind:'fixed',title,start,minutes,away})}
    saveNotes={notes=>apply({kind:'notes',notes})}
    toggleDone={id=>apply({kind:'toggle',id})} toggleGym={()=>apply({kind:'gym'})}
    remove={id=>apply({kind:'remove',id})}
    addJob={id=>{
      const job=choices.find(s=>s.id===id)
      if(!job){fail('Refresh the workspace to check this role.');return Promise.resolve(false)}
      return apply({kind:'task',jobId:id,title:job.title,minutes:job.minutes})
    }}
    openJob={id=>{
      const job=data.jobs.find(j=>j.id===id)
      if(job)openJob(job)
      else fail('This role is unavailable. Refresh the workspace to check the pipeline.')
    }}
  />}
  </>
}
