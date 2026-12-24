import {useState} from 'react'
import {today} from './workflow.mjs'
import {canRecover} from './recovery-policy.mjs'
import s from './Workspace.module.css'

export default function AttemptRecovery({job,data,busy,recover}:any){
  const [choice,choose]=useState('')
  const [source,setSource]=useState('')
  const [day,setDay]=useState('')
  const [verified,confirm]=useState(false)
  const run=job.dispatch
  if(!canRecover(data)||!recover)return <p>Receipt recovery is paused. Keep the attempt reference for review.</p>
  if(!run?.id||run.version!==job.versions.at(-1)?.number||!['running','uncertain'].includes(run.state))
    return <p>Review the original version and receipt with the workspace owner.</p>
  const needsEvidence=choice==='received'||choice==='undelivered'
  return <fieldset disabled={busy}>
    <legend>Resolve this attempt</legend>
    <button type="button" className={s.btn} onClick={()=>recover(job,'check')}>Check stored receipt</button>
    <p>This reads the existing attempt. It never retries the application.</p>
    <label>Outcome<select value={choice} onChange={e=>{choose(e.target.value);setDay('');setSource('');confirm(false)}}>
      <option value="">Choose an outcome</option>
      <option value="unresolved">Still unclear</option>
      <option value="received">Receipt verified</option>
      <option value="undelivered">Non-delivery verified</option>
    </select></label>
    {needsEvidence&&<label>Where did you verify this outcome?<select value={source} onChange={e=>{setSource(e.target.value);confirm(false)}}>
      <option value="">Select evidence</option><option value="employer">Employer confirmation</option><option value="portal">Applicant portal</option>
    </select></label>}
    {choice==='received'&&<label>Application date<input type="date" max={today()} value={day} onChange={e=>{setDay(e.target.value);confirm(false)}}/></label>}
    {choice&&<label><input type="checkbox" checked={verified} onChange={e=>confirm(e.target.checked)}/>Record this outcome for version {run.version}. This does not authorize another attempt.</label>}
    <button type="button" className={s.btn} disabled={!choice||!verified||needsEvidence&&!source||choice==='received'&&!day}
      onClick={()=>{confirm(false);recover(job,choice,source,day)}}>Record decision</button>
  </fieldset>
}
