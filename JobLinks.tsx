import {useEffect,useRef,useState} from 'react'
import {collectLinks,linkLimit,orderedCandidates,queueLinks} from './job-links.mjs'
import {defaultCriteria} from './link-fit.mjs'
import {checkProfile} from './tailor.mjs'
import {candidates} from './daily.mjs'
import s from './Workspace.module.css'
import l from './JobLinks.module.css'

const labels={skills:'Skills',experience:'Experience',interest:'Target role',location:'Location',compensation:'Pay'}
export function FitExplanation({job}){
  if(!job.autoFit)return null
  return <dl className={l.factors}>{Object.entries(labels).map(([k,label])=>
    <div key={k}><dt>{label} · {job.ratings[k]}</dt><dd>{job.autoFit.reasons[k]}</dd></div>)}</dl>
}

export function LinkPreferences({criteria,change,profile}:any){
  const [problem,warn]=useState('')
  function suggest(p){
    const join=items=>[...new Set(items.map(x=>x.trim()).filter(Boolean))].join(', ')
    const skills=join(p.skills.map(s=>s.label))
    const titles=join(p.roles.flatMap(r=>r.targets.length?r.targets:[r.name]))
    if(!skills||!titles||skills.length>5000||titles.length>5000)throw Error('Review the skills and titles manually.')
    change({...criteria,skills,titles})
    warn('')
  }
  async function suggestFile(file){
    if(!file)return
    try{
      if(file.size>1000000)throw Error()
      suggest(checkProfile(JSON.parse(await file.text())))
    }catch{warn('Choose a valid career profile under 1 MB or enter the criteria below.')}
  }
  return <details>
    <summary>Job link scoring criteria</summary>
    <p>Both members use these criteria. Saving changes updates automatically scored roles still waiting for drafts. Manual ratings stay as entered.</p>
    <p>Optionally copy skill names and target titles from your profile. Review these shared lists before saving. The profile file stays on this device.</p>
    {profile?<button className={s.link} onClick={()=>{try{suggest(profile)}catch(e){warn(e.message)}}}>Use connected profile</button>:
      <label>Suggest from career profile<input type="file" accept=".json" onChange={e=>{suggestFile(e.target.files?.[0]);e.target.value=''}}/></label>}
    {problem&&<p role="alert">{problem}</p>}
    {Object.entries({skills:'Skills',titles:'Target titles',locations:'Preferred locations'}).map(([k,label])=>
      <label key={k}>{label} · comma separated<textarea rows={k==='locations'?2:3} maxLength={5000} value={criteria[k]}
        onChange={e=>change({...criteria,[k]:e.target.value})}/></label>)}
    <div className={s.pair}>{Object.entries({minSalary:'Annual minimum (USD)',years:'Years of relevant experience'}).map(([k,label])=>
      <label key={k}>{label}<input type="number" min={0} max={k==='years'?100:10000000} placeholder="Optional" value={criteria[k]}
        onChange={e=>change({...criteria,[k]:e.target.value})}/></label>)}</div>
    <button className={s.link} onClick={()=>change({...defaultCriteria})}>Restore starting criteria</button>
  </details>
}

function MissingPosting({row,submit,disabled}){
  return <details>
    <summary>Paste posting details</summary>
    <form onSubmit={e=>{
      e.preventDefault()
      submit(row,Object.fromEntries(new FormData(e.currentTarget)))
    }}>
      <div className={s.pair}><label>Company<input name="company" maxLength={260} required/></label>
        <label>Job title<input name="title" maxLength={400} required/></label></div>
      <label>Full posting, including qualifications<textarea name="description" minLength={180} maxLength={80000} rows={5} required/></label>
      <div className={s.pair}><label>Location (optional)<input name="location" maxLength={500}/></label>
        <label>Compensation (optional)<input name="pay" maxLength={300}/></label></div>
      <button className={s.btn} disabled={disabled} type="submit">Score and add this job</button>
    </form>
  </details>
}

export default function JobLinks({Dialog,data,actor,save,busy,error,close,hub,hasHistory,readPosting,viewQueue}:any){
  const [input,write]=useState('')
  const [rows,show]=useState<any[]>([])
  const [issue,report]=useState('')
  const [progress,tell]=useState('')
  const request=useRef<AbortController|null>(null)
  const top=useRef<HTMLDivElement>(null)
  const working=!!progress||busy
  const waiting=hasHistory&&!hub.ready
  const added=rows.filter(row=>row.kind==='added')
  const counts=rows.reduce((sum,row)=>({...sum,[row.kind]:(sum[row.kind]||0)+1}),{})
  useEffect(()=>()=>request.current?.abort(),[])
  async function run(fallback?,manual?){
    if(request.current||working||waiting)return
    const control=new AbortController()
    request.current=control
    tell('Checking links…');report('')
    try{
      const batch=await collectLinks(fallback?.url||input,{data,history:hub.archive,readPosting,signal:control.signal,manual,
        progress:(n,total)=>tell('Checked '+n+' of '+total+' links…')})
      control.signal.throwIfAborted()
      const result=queueLinks(data,batch,actor)
      if(result.next){
        tell('Saving to the shared queue…')
        if(!await save(result.next))return
      }
      if(fallback){
        const sorted=orderedCandidates(candidates(result.next||data).filter(x=>x.score!=null),true)
        const updated=rows.map(r=>r.i===fallback.i?{...result.rows[0],i:r.i}:r)
        show(updated.map(r=>r.kind==='added'?{...r,rank:sorted.findIndex(x=>x.job.id===r.job.id)+1,total:sorted.length}:r)
          .sort((a,b)=>(a.rank??Infinity)-(b.rank??Infinity)))
      }else show(result.rows)
      if(top.current)top.current.parentElement.scrollTop=0
    }catch(e){if(!control.signal.aborted)report(e.message||'Could not add these links. Check the list and retry.')}
    finally{request.current=null;tell('')}
  }
  const criteria=data.linkCriteria||defaultCriteria
  const footer=working?<>{!busy&&<button className={s.btn} onClick={()=>request.current?.abort()}>Stop</button>}</>:
    rows.length?<><button className={s.btn} onClick={()=>{show([]);write('');report('')}}>Add more</button>
      {!!added.length&&<button className={s.primary} onClick={()=>viewQueue(added.map(r=>r.job.id))}>View queue</button>}</>:
      <button className={s.primary} disabled={waiting||!input.trim()} onClick={()=>run()}>Score and add</button>
  return <Dialog title="Add job links" subtitle="Application preparation" wide busy={working} close={close}
    dismiss={rows.length?'Done':'Cancel'} error={issue||error} footer={footer}>
    <div ref={top}/>
    {waiting&&<p role="status">{hub.failure?'Couldn’t check your history. Refresh the workspace and try again.':'Checking your application history…'}</p>}
    {!rows.length?<><label>Job links<textarea aria-label="Job links" autoFocus rows={5} inputMode="url" spellCheck={false}
        placeholder="Paste one or more job links here" disabled={working} value={input} onChange={e=>write(e.target.value)}/></label>
      <p>Paste up to {linkLimit} public links, one per line. Ascend checks the shared pipeline and your own history, then scores new jobs and saves them for preparation. Today’s set stays intact.</p>
      <details><summary>How jobs are scored</summary>
        <p>Ascend matches posting text against shared criteria and applies your fit weights. Unknowns start at 50. Edit the criteria in Workspace settings.</p>
        <p><b>Target titles</b> · {criteria.titles||'None'}</p><p><b>Skills</b> · {criteria.skills||'None'}</p>
        <p><b>Locations</b> · {criteria.locations||'None'}</p>
        <p><b>Annual minimum</b> · {criteria.minSalary?'$'+criteria.minSalary:'Unset'} · <b>Experience</b> · {criteria.years?criteria.years+' years':'Unset'}</p>
      </details>
      <details><summary>Supported links</summary><p>Use individual job pages from Greenhouse, Lever, Built In, Ashby, LinkedIn, Dice, Jobvite and supported employer sites. Some pages require sign-in or block retrieval. You can paste those descriptions here after the check.</p></details>
    </>:<>
      <div className={l.summary} role="status"><strong>{added.length} added to the queue</strong>
        <span>{counts.duplicate||0} {counts.duplicate===1?'duplicate':'duplicates'} · {rows.length-added.length-(counts.duplicate||0)} for review</span></div>
      {!!added.length&&<p>Rank compares all scored jobs available for preparation. Expand a score breakdown to see all five factors.</p>}
      {rows.map(row=><article className={l.item} key={row.i}>
        {row.kind==='added'?<>
          <div className={l.heading}><div><h3>{row.job.title}</h3><small>{[row.job.company,row.job.location,row.job.pay].filter(Boolean).join(' · ')}</small></div>
            <div className={l.rank}><b>{row.score.toFixed(1)}</b><small>#{row.rank} of {row.total}</small></div></div>
          <details><summary>Score breakdown</summary><FitExplanation job={row.job}/></details></>:
          <><div className={l.heading}><b>Link {row.i+1} · {row.kind==='duplicate'?'Skipped':row.kind==='possible'?'Possible match':'Needs details'}</b></div>
            {row.job&&<div>{row.job.company} · {row.job.title}</div>}<p>{row.message}</p></>}
        {row.url&&<a href={row.url} target="_blank" rel="noopener noreferrer">{row.url}</a>}
        {row.kind==='fallback'&&<MissingPosting row={row} submit={run} disabled={working}/>}
      </article>)}
    </>}
    {progress&&<p role="status" className={s.notice}>{progress}</p>}
  </Dialog>
}
