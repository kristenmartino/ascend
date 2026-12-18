import {SortHeading,SortMenu} from './SortControls'
import {applications,orderRows,applicationOrder,nextStep} from './table-order.mjs'
import {useEffect,useMemo,useRef,useState} from 'react'
import {safeUrl} from './workflow.mjs'
import {joinCareer,insights,submittedRole,norm,outcomes,reason,nextRefresh,previewRecords,readMessages,refreshPeople,networkLink,planContact} from './career.mjs'
import Network from './Network'
import SubmittedArchive from './SubmittedArchive'
import s from './CareerHub.module.css'

const num=(n:number)=>n.toLocaleString('en-US')
const pct=(n,d)=>d?(100*n/d).toFixed(1)+'%':'—'
const dateLabel=(d:string)=>d?new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):'—'
const unique=(values:any[]):string[]=>Array.from(new Set(values.filter(Boolean))).sort()
const err=e=>e instanceof Error?e.message:'Check your connection and try again.'

export function useCareer(access,owner,data,day,planAccess){
  const [snapshot,set]=useState<any>(null),[failure,fail]=useState(''),[version,reload]=useState(0)
  const [saving,busy]=useState(''),lock=useRef(false)
  const read=useRef(access)
  read.current=access
  useEffect(()=>{
    let live=true
    set(null);fail('')
    if(read.current)Promise.resolve().then(()=>read.current()).then(rows=>{
      if(live)set({owner,rows})
    }).catch(e=>{if(live)fail(err(e))})
    return ()=>{live=false}
  },[owner,version,!!access])
  const ready=!!snapshot&&owner===snapshot.owner
  const rows=ready?snapshot.rows:[]
  const hub=useMemo(()=>joinCareer(rows,data.jobs,data.weights,day),[rows,data.jobs,data.weights,day])
  const patch=(key,fields)=>({key,data:{...hub.get(key),...fields},rev:hub.indexed.get(key)?.rev||0})
  async function save(changes){
    if(!ready||lock.current||!changes.length)throw Error('Wait for your records to finish loading.')
    lock.current=true
    const result=new Map(hub.indexed)
    let done=0
    const fresh=changes.filter(r=>!r.rev&&r.key!=='v:linkedin')
    const groups=[]
    for(let i=0;i<fresh.length;i+=100)groups.push(fresh.slice(i,i+100))
    for(const row of changes)if(row.rev||row.key==='v:linkedin')groups.push([row])
    try{
      for(const group of groups){
        busy(changes.length>1?'Saving '+num(done)+' of '+num(changes.length)+'…':'Saving…')
        const saved=await access(group)
        for(const row of saved){result.set(row.key,row);done++}
      }
    }catch(e){
      if(done)throw Error(num(done)+' records saved. Close and refresh before previewing again. '+err(e))
      throw e
    }finally{
      if(done)set({owner,rows:[...result.values()]})
      lock.current=false;busy('')
    }
  }
  const meta=hub.get('v:linkedin'),next=nextRefresh(meta?.date)
  return {...hub,owner,manualWorkday:process.env.NEXT_PUBLIC_ASCEND_WORKDAY_MANUAL==='1',rows,ready,failure,refresh:()=>reload(v=>v+1),saving,save,patch,meta,next,planAccess}
}

function Modal({title,close,busy,children}:any){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const el=ref.current;el.showModal();return ()=>el.close()},[])
  return <dialog className={s.modal} ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <div className={s.head}><h2>{title}</h2><button className={s.link} type="button" disabled={!!busy} onClick={close}>Close</button></div>
    {children}
  </dialog>
}
function Metrics({items}:any){
  return <div className={s.stats}>{items.map(([title,value,detail])=><div key={title}><small>{title}</small><strong>{typeof value==='number'?num(value):value}</strong><div className={s.description}>{detail}</div></div>)}</div>
}
function Tabs({items,current,onPick}:any){
  return <div className={s.tabs}>{items.map(x=><button key={x} aria-pressed={x===current} onClick={()=>onPick(x)}>{x}</button>)}</div>
}
function Filter({label,value,change,options}:any){
  return <select aria-label={label} value={value||''} onChange={e=>change(e.target.value)}><option value="">{label}</option>
    {options.map(x=><option key={x}>{x}</option>)}</select>
}
function Paged({rows,headers,order,change,onPage,render,empty='No matches. Try a different filter.'}:any){
  const [page,setPage]=useState(0)
  const end=Math.max(0,Math.ceil(rows.length/25)-1),p=Math.min(page,end)
  const box=useRef<HTMLDivElement>(null)
  useEffect(()=>{setPage(0);box.current.scrollTop=0},[order])
  function move(n){setPage(n);onPage?.(rows[n*25]);box.current.scrollTop=0;box.current.scrollIntoView({block:'nearest'})}
  return <><div ref={box} className={s.scroll}><table><thead><tr>{headers.map(h=>
    <SortHeading key={h} table plain={h==='Private'} label={h} order={order} change={change}/>)}</tr></thead>
    <tbody>{rows.slice(p*25,p*25+25).map(render)}</tbody></table>{!rows.length&&<p className={s.empty}>{empty}</p>}</div>
    <div className={s.foot}><small>{rows.length?p*25+1+'–'+Math.min(p*25+25,rows.length)+' of '+num(rows.length):'0 results'}</small>
      <div className={s.row}><button className={s.link} disabled={!p} onClick={()=>move(p-1)}>Previous</button>
      <button className={s.link} disabled={p===end} onClick={()=>move(p+1)}>Next</button></div></div></>
}
function Plan({hub,p,day,close,finish}:any){
  const [date,pick]=useState(day),[minutes,set]=useState(15),[error,warn]=useState(''),[busy,wait]=useState(false)
  async function add(){
    wait(true);warn('')
    try{
      const start=await planContact(hub.planAccess,p,date,day,minutes)
      const when=start==null?' · unscheduled, no open slot':' · '+(Math.floor(start/60)%12||12)+':'+String(start%60).padStart(2,'0')+(start>=720?' PM':' AM')+' ET'
      finish('Added '+minutes+' min to Planner for '+dateLabel(date)+when+'.')
    }catch(e){warn(err(e))}finally{wait(false)}
  }
  return <Modal title="Add to Planner" close={close} busy={busy}>
    <p>{p.verified?'Follow up with ':'Verify contact · '}{p.name} · {p.company}</p>
    <div className={s.fields}><label>Date<input type="date" min={day} value={date} onChange={e=>pick(e.target.value)}/></label>
      <label>Minutes<select value={minutes} onChange={e=>set(Number(e.target.value))}>{[10,15,20,30,45,60].map(m=><option key={m}>{m}</option>)}</select></label></div>
    <p>Uses the next opening in your saved plan. Log the actual time in Activity when you’re done.</p>
    {error&&<p role="alert">{error}</p>}<button className={s.primary} disabled={busy} onClick={add}>{busy?'Saving…':'Add '+minutes+' min to Planner'}</button>
  </Modal>
}
export function Coach({hub,day,toHub}:any){
  const [plan,show]=useState(false),[msg,say]=useState('')
  const p=hub.people.find(p=>p.due||((p.current.length||p.target)&&!p.logs.length&&!p.follow))
  const stale=hub.next&&hub.next<=day
  if(hub.failure)return <div className={s.hub}><p role="alert">{hub.failure} <button className={s.btn} onClick={hub.refresh}>Retry</button></p></div>
  if(!hub.ready||(!p&&!stale))return null
  return <section className={s.hub}><div className={s.coach}>
    {p&&<div className={s.head}><div><div className={s.kicker}>Networking · 15 min</div>
      <h3>{p.due?'Follow up with ':p.verified?'Review ':'Verify '}{p.name}{p.company?' at '+p.company:''}</h3><p>{reason(p)}{!p.verified?' · Confirm current role first':''}</p></div>
      <div className={s.row}><button className={s.link} onClick={()=>toHub('Network',{person:p.key})}>Review contact</button>
      {hub.planAccess&&<button className={s.btn} onClick={()=>show(true)}>Add to Planner</button>}</div></div>}
    {msg&&<p role="status">{msg}</p>}
    {stale&&<div className={s.head}><p>LinkedIn export from {dateLabel(hub.meta.date)} · Refresh due</p><button className={s.link} onClick={()=>toHub('Network',{import:true})}>Update LinkedIn</button></div>}
    {plan&&p&&<Plan {...{p,hub,day}} close={()=>show(false)} finish={text=>{show(false);say(text)}}/>}
  </div></section>
}
function Importer({hub,kind,day,close,finish}:any){
  const people=kind==='p',history=kind==='h'
  const [file,choose]=useState<File>(),[messages,attach]=useState<File>(),[mail,email]=useState(true),[body,include]=useState(true)
  const [me,identify]=useState(hub.meta?.me||''),[date,pick]=useState(''),[preview,review]=useState<any>(null)
  const [busy,wait]=useState(false),[error,warn]=useState('')
  async function inspect(){
    wait(true);warn('')
    try{
      if(!file)throw Error('Choose a file first.')
      if(file.size>25000000||messages?.size>25000000)throw Error('Use files under 25 MB each.')
      if(people&&(!date||date>day||date<(hub.meta?.date||'')))throw Error('Enter the export date, no earlier than your last export and no later than today.')
      const raw=await file.text()
      const msgs=messages?readMessages(await messages.text(),me,body,raw):new Map()
      const v=people?refreshPeople(raw,hub.rows,mail,msgs):{...previewRecords(raw,kind,hub.rows),updates:[],messagesMatched:0}
      if(v.skipped===v.total)throw Error('No usable rows. Check the file and its column headings.')
      if(messages&&!v.messagesMatched)throw Error('No messages matched these connections. Check the profile URL and export files.')
      const changes:any[]=[...v.rows,...v.updates]
      if(people)changes.push(hub.patch('v:linkedin',{date,imported:day,...(messages?{me:networkLink(me)}:{})}))
      review({...v,changes})
    }catch(e){warn(e instanceof SyntaxError?'Invalid JSON. Check the file format.':err(e))}finally{wait(false)}
  }
  async function commit(){
    try{await hub.save(preview.changes);finish(num(preview.rows.length)+' added · '+num(preview.updates?.length||0)+' updated'+(people?' · Next export due '+dateLabel(nextRefresh(date)):'')+'.')}
    catch(e){warn(err(e))}
  }
  return <Modal title={people?'Update LinkedIn':history?'Import application history':'Import target companies'} close={close} busy={busy||hub.saving}>
    <div hidden={!!preview} className={preview?undefined:s.form}>
      <p>{people?'Request a fresh LinkedIn data archive every 30 days or after a networking event. Unzip it and select the files below. Your ratings, follow-ups, notes and outreach stay in place.':history?'Choose LinkedIn’s Job Applications CSV (including its response text) or RocketJob JSON or CSV with a submission ID. Imports stay in your private history and out of the live queue.':'Use a CSV with Company and optional Sector, Careers URL and Outreach hook columns.'}</p>
      <label>{people?'Connections.csv':history?'Application file':'Target companies CSV'}<input type="file" accept={history?'.csv,.json':'.csv'} onChange={e=>choose(e.target.files[0])}/></label>
      {people&&<><label>Export date<input type="date" min={hub.meta?.date} max={day} value={date} onChange={e=>pick(e.target.value)}/></label>
        <label><input type="checkbox" checked={mail} onChange={e=>email(e.target.checked)}/> Include available email addresses</label>
        <label>messages.csv · optional<input type="file" accept=".csv" onChange={e=>attach(e.target.files[0])}/></label>
        {messages&&<><label>Your LinkedIn profile URL<input value={me} onChange={e=>identify(e.target.value)}/></label>
          <label><input type="checkbox" checked={body} onChange={e=>include(e.target.checked)}/> Include one-to-one message text</label>
          <p>Matches profile links only. Group chats, unmatched threads and attachments stay out. Previous messages are retained.</p></>}</>}
      <button className={s.primary} disabled={!file||busy} onClick={inspect}>{busy?'Checking…':'Preview changes'}</button>
    </div>
    {preview&&<>
      <strong>{num(preview.rows.length)} new · {num(preview.updates?.length||0)} changed · {num(preview.duplicates)} duplicates · {num(preview.skipped)} skipped</strong>
      {messages&&<p>{preview.messagesMatched} matching messages in file · {body?preview.withheld+' texts flagged and omitted':'Dates and direction only'}</p>}
      <div className={s.history}>{[...preview.rows,...(preview.updates||[])].map(r=><p key={r.key}>{r.rev?'Update':'Add'} · {[r.data.name,r.data.company,r.data.title].filter(Boolean).join(' · ')}</p>)}</div>
      <p>Only your Ascend account can see this import. No messages will be sent.</p>
      <div className={s.row}><button className={s.btn} disabled={!!hub.saving} onClick={()=>{review(null);warn('')}}>Back</button>
        <button className={s.primary} disabled={!!hub.saving||!preview.changes.length||!!error} onClick={commit}>{hub.saving||'Save to my account'}</button></div>
    </>}{error&&<p role="alert">{error}</p>}
  </Modal>
}

function Track({hub,x,day,close,finish}:any){
  const [initial]=useState({...x.note,follow:x.follow})
  const [note,edit]=useState(initial)
  const [error,warn]=useState('')
  async function save(){
    try{
      if(note.reply&&(note.reply>day||note.reply<x.applied))throw Error('Use a reply date between submission and today.')
      // Write only edits to the selected private record. Do not copy
      // inherited history fields or the shared follow-up into the note.
      const changes=Object.fromEntries(Object.entries(note).filter(([k,v])=>v!==initial[k]))
      await hub.save([hub.patch('n:'+x.key,changes)])
      finish('Saved private tracking details.')
    }catch(e){warn(err(e))}
  }
  return <Modal title={x.company} close={close} busy={hub.saving}>
    <div><h3>{x.title}</h3><p>{[x.source,x.applied&&dateLabel(x.applied),x.location,x.family].filter(Boolean).join(' · ')}</p></div>
    <div className={s.inset}><b>{x.status}</b><p>{[x.portal,x.highest,x.recordId].filter(Boolean).join(' · ')}</p>
      {safeUrl(x.url)&&<a href={safeUrl(x.url)} target="_blank" rel="noopener noreferrer">View posting ↗</a>}</div>
    {x.linkConflict&&<p className={s.warn}>Another submission shares this source and ID. Compare the records before marking a duplicate.</p>}
    {x.history&&<details className={s.inset}><summary>Linked history · original details</summary>
      <p>{[x.history.outcome,x.historyNote.result,x.historyNote.interview&&'Interview completed',x.historyNote.referred&&'Referral made',
        x.historyNote.duplicate&&'Marked duplicate in history'].filter(Boolean).join(' · ')}</p>
      {x.historyNote.follow&&<p>Follow-up {dateLabel(x.historyNote.follow)}</p>}
      {x.historyNote.reply&&<p>First reply {dateLabel(x.historyNote.reply)}</p>}
      {x.historyNote.notes&&<p>{x.historyNote.notes}</p>}
      <small>Edits below apply to your private tracker. The original history stays intact.</small>
    </details>}
    <div className={s.fields}>
      <label>Private outcome<select value={note.result||''} onChange={e=>edit({...note,result:e.target.value})}><option value="">Use original status</option>{outcomes.map(k=><option key={k}>{k}</option>)}</select></label>
      <label>Follow-up<input type="date" value={note.follow||''} onChange={e=>edit({...note,follow:e.target.value})}/></label>
      <label>First human reply<input type="date" min={x.applied||undefined} max={day} value={note.reply||''} onChange={e=>edit({...note,reply:e.target.value})}/></label>
    </div>
    {[['interview','Interview completed'],['referred','Referral made'],['duplicate','Confirmed duplicate · exclude from Insights']].map(([k,label])=>
      <label key={k}><input type="checkbox" checked={!!note[k]} onChange={e=>edit({...note,[k]:e.target.checked})}/> {label}</label>)}
    <label>Notes<textarea rows={3} maxLength={4000} value={note.notes||''} onChange={e=>edit({...note,notes:e.target.value})}/></label>
    <p>These details are private. Submission, approval and shared pipeline status stay unchanged.</p>
    {error&&<p role="alert">{error}</p>}<button className={s.primary} disabled={!!hub.saving} onClick={save}>{hub.saving||'Save tracking'}</button>
  </Modal>
}

const columns=['Source','Status','Applied','Connections','Next step','Family','Fit','Follow-up','Location']
const defaultView={q:'',tab:'All roles',stage:'',source:'',family:'',company:'',order:'',month:'',cols:columns.slice(0,5)}
function Applications({hub,counts,data,open,go,toHub,focus,day,upload,say}:any){
  const [f,set]=useState<any>({...defaultView,...focus})
  const [id,track]=useState(''),[options,show]=useState(false),[name,rename]=useState(''),[error,warn]=useState('')
  const views=hub.get('v:views')?.list||[]
  const patch=fields=>set(old=>({...old,...fields}))
  const finish=msg=>{say(msg);track('')}
  const all=hub.roles
  const needs=x=>x.job?.status==='Approved'
  const subset={'Needs completion':needs,'With connections':x=>x.people.length,'Follow-ups':x=>x.due,
    'Possible duplicates':x=>x.repeat,'Check outcomes':x=>x.label==='Check outcome'||x.label==='Unverified'}
  const rows=all.filter(x=>(!f.excludeDuplicates||!x.note.duplicate)&&(!f.referrals||x.referred)&&
    (!subset[f.tab]||subset[f.tab](x))&&(!f.stage||f.stage===x.label)&&(!f.source||f.source===x.source)&&
    (!f.family||x.family===f.family)&&(!f.company||norm(f.company)===norm(x.company))&&(!f.month||x.applied?.startsWith(f.month))&&
    (!f.q||norm([x.company,x.title,x.location,x.recordId,x.ref,x.job?.id,x.family,x.note.notes,x.historyNote?.notes].join(' ')).includes(norm(f.q))))
  const rank=x=>x.due?0:needs(x)?1:x.active?2:x.archived?4:3
  const recent=(a,b)=>(b.applied||'').localeCompare(a.applied||'')
  const order=applicationOrder(f.order)
  const change=order=>patch({order})
  rows.sort((a,b)=>rank(a)-rank(b)||recent(a,b))
  const ordered=orderRows(rows,order,applications)
  async function saveView(){
    try{
      const label=name.trim()
      const list=[{name:label,f},...views.filter(v=>v.name!==label)].slice(0,20)
      await hub.save([hub.patch('v:views',{list})]);rename('');show(false);say('View saved.')
    }catch(e){warn(err(e))}
  }
  const contact=x=>toHub('Network',{company:x.company})
  const inspect=x=>x.job?open(x.job):track(x.key)
  function field(x,k){
    switch(k){
      case 'Source':return x.source
      case 'Status':return <><span className={s.badge}>{x.label}</span>{x.note.duplicate&&<small>Duplicate</small>}</>
      case 'Applied':return dateLabel(x.applied)
      case 'Follow-up':return <span className={x.due?s.warn:''}>{dateLabel(x.follow)}</span>
      case 'Fit':return x.score??'—'
      case 'Family':return x.family||'—'
      case 'Location':return x.location||'—'
      case 'Connections':return x.people.length?<button className={s.link} onClick={()=>contact(x)}>{x.people.length} {x.people.length===1?'profile':'profiles'}</button>:'—'
      case 'Next step':return <button className={s.link} onClick={()=>x.due||x.archived?track(x.key):inspect(x)}>{nextStep(x)}</button>
    }
  }
  return <>
    <div className={s.head}><div><h1>Applications</h1><p>Review roles, follow up and check past outcomes.</p></div>
      <div className={s.row}><button className={s.link} onClick={()=>go('Pipeline')}>Pipeline</button><button className={s.btn} onClick={()=>go('Archive')}>Submitted archive</button><button className={s.btn} onClick={()=>upload('h')}>Import history</button><button className={s.primary} onClick={()=>open()}>+ Add role</button></div></div>
    <Metrics items={[
      ['Submitted this week',counts.submitted+' / '+data.goal.min,'Goal of '+data.goal.min+'–'+data.goal.max],
      ['Approved, still open',counts.ready,all.filter(x=>x.finish).length+' need employer forms'],
      ['In review',counts.review,'Review materials'],['Follow-ups due',all.filter(x=>x.due).length,'Through today'],
      ['Private history',hub.archive.length,'Separate from weekly goal']
    ]}/>
    <section className={s.panel}>
      <Tabs items={['All roles',...Object.keys(subset)]} current={f.tab} onPick={tab=>patch({tab})}/>
      <div className={s.bar}><input type="search" aria-label="Search roles" placeholder="Find a role or employer" value={f.q} onChange={e=>patch({q:e.target.value})}/>
        {[['stage','All stages','label'],['source','All sources','source'],['family','Role family','family']].map(([k,label,prop])=>
          <Filter key={k} label={label} value={f[k]} change={v=>patch({[k]:v})} options={unique(all.map(x=>x[prop]))}/>)}
        <Filter label="Applied month" value={f.month} change={month=>patch({month})} options={unique(all.map(x=>x.applied?.slice(0,7))).reverse()}/>
        <SortMenu label="Sort applications" fields={['Company','Role',...f.cols]} defaults={[['','Priority']]} {...{order,change}}/>
        <button className={s.link} onClick={()=>show(true)}>Views & columns</button>
        <button className={s.link} onClick={()=>set(defaultView)}>Reset</button></div>
      {f.referrals&&<button className={s.btn} onClick={()=>patch({referrals:false})}>Referred only ×</button>}
      {f.excludeDuplicates&&<button className={s.btn} onClick={()=>patch({excludeDuplicates:false})}>Excluding duplicates ×</button>}
      {f.company&&<button className={s.btn} onClick={()=>patch({company:''})}>{f.company} ×</button>}
      <Paged key={JSON.stringify({...f,order:undefined})} rows={ordered} {...{order,change}} headers={['Company / Role',...f.cols,'Private']} render={x=>
        <tr key={x.key}><td><button className={s.link} onClick={()=>inspect(x)}>{x.company}</button><small>{x.title}</small>
          {x.history&&<small>Linked history</small>}{x.linkConflict&&<small className={s.warn}>Review matching ID</small>}</td>
          {f.cols.map(k=><td key={k}>{field(x,k)}</td>)}<td><button className={s.btn} onClick={()=>track(x.key)}>Track</button></td></tr>}/>
    </section>
    <small>Matches use employer names. Review possible duplicates before excluding them in Track. Open a live role for materials and submission.</small>
    {id&&<Track {...{hub,day,finish}} close={()=>track('')} x={hub.byRole.get(id)}/>}
    {options&&<Modal title="Views & columns" close={()=>show(false)} busy={hub.saving}>
      {views.length>0&&<div className={s.row}>{views.map(v=><button className={s.btn} key={v.name} onClick={()=>{const order=applicationOrder(v.f.order);set({...v.f,order:['Company','Role',...v.f.cols].includes(order.slice(1))?order:''});show(false)}}>{v.name}</button>)}</div>}
      <div className={s.fields}>{columns.map(k=><label key={k}><input type="checkbox" checked={f.cols.includes(k)} onChange={e=>patch({cols:e.target.checked?[...f.cols,k]:f.cols.filter(c=>c!==k),order:!e.target.checked&&order.slice(1)===k?'':order})}/> {k}</label>)}</div>
      <label>Save these filters and columns<input placeholder="View name" maxLength={60} value={name} onChange={e=>rename(e.target.value)}/></label>
      <p>Reusing a name replaces that view. Your 20 most recent views are kept.</p>
      {error&&<p role="alert">{error}</p>}
      <div className={s.row}><button className={s.btn} onClick={()=>show(false)}>Done</button><button className={s.primary} disabled={!name.trim()||!!hub.saving} onClick={saveView}>Save view</button></div>
    </Modal>}
  </>
}

function Insights({hub,toHub}:any){
  const [source,select]=useState(''),[family,group]=useState(''),[month,period]=useState(''),[referrals,refer]=useState(false)
  const roles=hub.roles.filter(x=>(!source||x.source===source)&&(!family||family===x.family)&&(!month||x.applied?.startsWith(month))&&(!referrals||x.referred))
  const m=insights(roles,hub.people)
  const dated=roles.filter(x=>!x.note.duplicate&&x.applied&&submittedRole(x))
  const dates=unique(dated.map(x=>x.applied.slice(0,7)))
  const bars=dates.map(d=>dated.filter(r=>r.applied.startsWith(d)).length)
  const people=hub.people.filter(p=>p.messages?.length)
  const table=[
    ['Interview rate',m.interviews,m.known,'Confirmed interviews among submissions with a known decision or interview.'],
    ['Referral conversion',m.converted,m.referred,'Referred submissions with an interview. Only recorded referrals count.'],
    ['Outreach reply rate',m.replies,m.sent,'People who replied after a logged send across your entire network.']
  ]
  return <>
    <div className={s.head}><div><h1>Insights</h1><p>Application outcomes and conversations · Confirmed duplicates excluded</p></div>
      <div className={s.bar}><Filter label="All sources" value={source} change={select} options={unique(hub.roles.map(x=>x.source))}/>
        <Filter label="Role family" value={family} change={group} options={unique(hub.roles.map(x=>x.family))}/>
        <Filter label="Applied month" value={month} change={period} options={unique(hub.roles.map(x=>x.applied?.slice(0,7))).reverse()}/>
        <label><input type="checkbox" checked={referrals} onChange={e=>refer(e.target.checked)}/> Referred only</label></div></div>
    <Metrics items={[['Application records',m.total,num(m.submitted)+' submissions'],['Employers',m.employers,'By exact name'],
      ['Archive assessed',m.assessed,pct(m.assessed,m.archive)+' of archive'],['Archive to review',m.archive-m.assessed,'Outcome unconfirmed']]}/>
    <div className={s.split}>
      <section className={s.panel}><h2>Applications by month</h2><p>By listed application date · Partial months included</p>
        <div className={s.chart}>{dates.map((d,i)=><div key={d}><b>{bars[i]}</b><i style={{height:Math.round(117*bars[i]/Math.max(...bars))}}/><small>{d}</small></div>)}
          {!dates.length&&<p>No dated records in this selection.</p>}</div></section>
      <section className={s.panel}><div className={s.kicker}>Where to start</div><h2>{num(m.matched)} records with a contact</h2>
        <p>One conversation could cover multiple roles. Check the employer and current title before reaching out.</p>
        <button className={s.btn} onClick={()=>toHub('Applications',{tab:'With connections',source,family,month,referrals,excludeDuplicates:true})}>Review matched roles</button>
        <p>{num(people.reduce((a,p)=>a+p.messages.length,0))} imported LinkedIn messages across {num(people.length)} contacts. Outreach metrics use your manual log.</p></section>
    </div>
    <section className={s.panel}><h2>Results</h2>{table.map(([label,n,d,description])=><div className={s.metric} key={label}><div><b>{label}</b><p>{description}</p></div>
      <strong>{d?pct(n,d)+' · '+n+' / '+d:'No eligible records'}</strong></div>)}
      <div className={s.metric}><div><b>Median time to first response</b><p>Days from submission to a recorded human reply.</p></div><strong>{m.median===null?'No replies logged':m.median+' days'}</strong></div>
    </section>
  </>
}

export default function CareerHub(props:any){
  const {hub,day,focus,view}=props
  const [kind,upload]=useState(focus?.import?'p':''),[msg,say]=useState('')
  useEffect(()=>{if(msg){const id=setTimeout(()=>say(''),7000);return ()=>clearTimeout(id)}},[msg])
  if(!hub.ready)return <section className={s.hub}><h1>{view}</h1>{hub.failure?<div role="alert">{hub.failure} <button className={s.btn} onClick={hub.refresh}>Retry</button> <button className={s.link} onClick={()=>props.go('Pipeline')}>Open pipeline</button></div>:<p role="status">Loading your private records…</p>}</section>
  const ui={Filter,Metrics,Modal,Tabs,Paged,Plan,num,err,dateLabel}
  return <section className={s.hub}>
    {view==='Archive'?<SubmittedArchive {...props} {...{upload,ui}}/>:view==='Network'?<Network {...props} {...{upload,say,ui}}/>:view==='Applications'?<Applications {...props} {...{upload,say}}/>:<Insights {...props}/>}
    {kind&&<Importer {...{kind,hub,day}} close={()=>upload('')} finish={text=>{upload('');say(text)}}/>}
    {msg&&<div className={s.toast} role="status">{msg}</div>}
  </section>
}
