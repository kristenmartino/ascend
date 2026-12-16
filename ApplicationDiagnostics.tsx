import {useEffect,useState} from 'react'
import {diagnostic,inspectionCode,lastCheck,messages} from './diagnostics.mjs'
import {isSubmitted} from './workflow.mjs'
import {batchLimit} from './daily.mjs'
import q from './DailyQueue.module.css'
import s from './Workspace.module.css'

export function CheckSummary({actor,job,check}:any){
  const [saved,setSaved]=useState<any>(null)
  const info=diagnostic(job)
  useEffect(()=>{
    let active=true
    if(!check&&actor&&info.canCheck)lastCheck(actor,job).then(value=>{if(active)setSaved({job,actor,value})})
    return ()=>{active=false}
  },[actor,job,check,info.canCheck])
  const prior=saved?.job===job&&saved?.actor===actor?saved.value:null
  const code=check?inspectionCode(check):prior?.code
  const stamp=value=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString():''
  return <div>
    <b>{info.provider} · v{info.version||'—'}</b>
    <p>{job.dispatch&&<>Attempt {stamp(job.dispatch.finishedAt||job.dispatch.at)} · </>}{info.message}</p>
    {info.canCheck&&code&&<p>{check?'Latest check':'Last check on this browser · '+new Date(prior.at).toLocaleString()} · {messages[code]}</p>}
  </div>
}

export default function Diagnostics({data,actor,forms,working,inspect,open}:any){
  const [expanded,show]=useState(false)
  const [picked,select]=useState<string[]>([])
  const roles=data.jobs.filter(j=>['Preparing','Saved','Approved'].includes(j.status)&&!isSubmitted(j)&&
    (j.status==='Approved'||j.dispatch||j.versions?.length))
  const eligible=roles.filter(j=>diagnostic(j).canCheck)
  const selected=eligible.filter(j=>picked.includes(j.id))
  useEffect(()=>{select([])},[data])
  if(!roles.length)return null
  return <details className={q.setup} onToggle={e=>show(e.currentTarget.open)}>
    <summary>Application diagnostics · {roles.length} roles · {eligible.length} can be checked</summary>
    {expanded&&<>
      <p>Review saved attempts and recent checks across the pipeline. Check summaries on this browser expire after seven days. No answers or form contents are stored here. A check never restores answers or approval.</p>
      {forms.inspect&&<div className={q.line}>
        <button type="button" disabled={working||!eligible.length} className={s.link} onClick={()=>select(selected.length?[]:eligible.slice(0,batchLimit).map(j=>j.id))}>{selected.length?'Clear checks':'Select up to '+batchLimit}</button>
        {forms.reading?<button type="button" className={s.btn} onClick={forms.cancel}>Stop checks</button>:
          <button type="button" disabled={working||!selected.length} className={s.btn} onClick={()=>inspect(selected)}>Check selected forms ({selected.length})</button>}
      </div>}
      <p>Checks read public forms one at a time and may draft answers in this tab. Nothing is submitted. Reopen Apply to review an approved role outside today’s set.</p>
      {roles.map(job=><div key={job.id} className={q.line} style={{borderTop:'1px solid var(--line)',paddingBlock:12}}>
        <div style={{flex:'1 1 260px'}}>
          <label>{forms.inspect&&<input type="checkbox" checked={selected.includes(job)}
            disabled={working||!eligible.includes(job)||(!selected.includes(job)&&selected.length>=batchLimit)}
            onChange={e=>select(e.target.checked?[...picked,job.id]:picked.filter(id=>id!==job.id))}/>} {job.company} · {job.title}</label>
          <CheckSummary {...{actor,job}} check={forms.report(job)}/>
        </div>
        <button type="button" className={s.link} disabled={working} onClick={()=>open(job)}>Review role</button>
      </div>)}
    </>}
  </details>
}
