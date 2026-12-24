import {useState,useEffect} from 'react'
import {attempt,renewal,evidence,outcome,previouslyReviewed,sources,preferences} from './reconcile.mjs'
import {fields,defaults,suggest} from './standing.mjs'
import {emailIn} from './delivery.mjs'
import s from './Workspace.module.css'

export function useEvidence(original,flow,actor,personal){
  const [record,set]=useState<any>(null)
  const [waiting,wait]=useState(false)
  const [issue,warn]=useState('')
  const status=outcome(record?.data)
  const entry=record?.data?.entries.at(-1)
  const renewed=renewal(original)
  let available=false
  if((flow.held||renewed)&&personal){
    try{attempt(original,actor);available=true}catch{}
  }
  const reason=!available?'Only the original reviewer can check an unchanged posting.':
    !flow.same&&!renewed?'Restore the original posting and attachment choices.':
    waiting?'Checking your private record…':
    status==='conflict'?'Evidence conflicts. Keep this application on hold.':
    status==='received'?'Receipt reported. Check your archive before recording an external application.':
    renewed?'A new version was approved. If you later applied manually, record your employer receipt here. Do not resend.':
    status==='used'||previouslyReviewed(original)?'A new review has already been used. Check Versions.':
    status!=='not-received'?'Approval requires explicit employer confirmation of non-delivery.':
    emailIn(flow.job.resume).toLowerCase()!==original.dispatch.email.toLowerCase()?'Check the application email in the résumé header against the original attempt.':
    !(flow.check?.at>entry.at)?'Recheck questions after recording the evidence, then review the application again.':''
  async function access(change?){
    if(!available||waiting)return
    wait(true);warn('')
    try{set(await personal(original,change))}
    catch{set(null);warn('Could not verify this record. Reopen and check before continuing.')}
    finally{wait(false)}
  }
  return {available,renewed,reason,record,status,entry,waiting,issue,access,
    proof:{original,revision:record?.revision,at:entry?.at,date:entry?.date,review:flow.review,check:flow.check}}
}

export function EarlierAttempt({original,note,busy,move}:any){
  const [open,show]=useState(false)
  const [result,choose]=useState('')
  const [source,select]=useState('')
  const [reference,ref]=useState('')
  const [date,when]=useState('')
  const [req,type]=useState('')
  const [matched,confirm]=useState(false)
  const {available,record,status,access,issue,waiting}=note
  const conflict=result==='conflict'
  const entry={result,source:conflict?'':source,reference:conflict?'':reference.trim(),date:conflict?'':date,
    req,url:original.dispatch.url,matched}
  let valid=false
  try{evidence(original,{...entry,at:Date.now()});valid=true}catch{}
  const reset=()=>{choose('');select('');ref('');when('');type('');confirm(false)}
  const disabled=busy||waiting
  return <div className={s.personalReview}>
    <p role="status">{note.reason||'Employer non-delivery reported. One fresh review is available. Delivery remains blocked.'}</p>
    {issue&&<p role="alert">{issue}</p>}
    {available&&<button type="button" className={s.btn} disabled={disabled} aria-expanded={open} onClick={()=>{
      if(!open){reset();void access()}
      show(!open)
    }}>{open?'Hide prior attempt':'Check prior attempt'}</button>}
    {open&&available&&<>
      <h3>{original.company} · {original.title}</h3>
      <p>Requisition {original.reqId} · Version {original.dispatch.version} · {new Date(original.dispatch.at).toLocaleString()}<br/>
        {original.dispatch.url}<br/>Application email · {original.dispatch.email}</p>
      <p>Check the employer’s record for this exact posting and email. A missing email, an empty search or an open listing leaves the outcome unknown. You can still edit and save a draft.</p>
      {record&&!waiting&&<>
        {record.data?.entries.map((item,i)=><p key={i}><strong>{item.result==='conflict'?'Conflicting evidence':item.result==='received'?'Received':'Not received'}</strong>
          {item.source&&<> · {item.source} · {item.reference} · {item.date}</>} · Reported by you</p>)}
        {status==='received'&&<button className={s.btn} disabled={disabled} onClick={()=>move('External submission')}>Review external submission</button>}
        {status!=='conflict'&&<>
          <label>Employer result<select value={result} disabled={disabled} onChange={e=>{reset();choose(e.target.value)}}>
            <option value="">Unresolved · keep on hold</option>
            {note.renewed&&status==='used'?<option value="received">Employer receipt for a later manual application</option>:
              !record.data&&<><option value="received">Employer confirms receipt</option>
              {!note.renewed&&<option value="not-received">Employer explicitly confirms no application was received</option>}</>}
            <option value="conflict">Conflicting evidence · keep on hold</option>
          </select></label>
          {result&&<>
            {!conflict&&<>
              <label>Evidence source<select value={source} onChange={e=>{select(e.target.value);confirm(false)}}><option value="">Choose a source</option>
                {sources.filter((v,i)=>i<2||result==='received').map(v=><option key={v}>{v}</option>)}</select></label>
              <label>Evidence date<input type="date" value={date} max={new Date().toISOString().slice(0,10)}
                onChange={e=>{when(e.target.value);confirm(false)}}/></label>
              <label>Confirmation reference<input value={reference} placeholder="Employer case or message ID" maxLength={120} onChange={e=>{ref(e.target.value);confirm(false)}}/></label>
              <small>Use a code with at least three characters. Omit spaces, links and personal details.</small>
            </>}
            <label>Re-enter requisition<input value={req} autoComplete="off" onChange={e=>{type(e.target.value);confirm(false)}}/></label>
            <label className={s.confirm}><input type="checkbox" checked={matched} onChange={e=>confirm(e.target.checked)}/>I checked the applicant, exact URL and requisition. {conflict?'The evidence conflicts.':result==='received'?(note.renewed?'The employer confirmed my manual application after the new approval.':'The employer confirms receipt.'):'The employer explicitly confirmed non-delivery.'}</label>
            <p>This private report cannot be erased here. Conflicting evidence keeps the hold. Nothing is submitted or counted automatically.</p>
            <button className={s.btn} disabled={disabled||!valid} onClick={()=>{void access({revision:record.revision,entry});reset()}}>Save evidence</button>
          </>}
        </>}
      </>}
    </>}
  </div>
}

// Only an explicit choice copies an ordinary suggestion into an editable shared draft.
export function PersonalPreferences({flow,original,busy,personal,questions}:any){
  const [record,set]=useState<any>(null)
  const [values,edit]=useState<any>(defaults)
  const [open,show]=useState(false)
  const [pending,wait]=useState(false)
  const [message,tell]=useState('')
  const disabled=busy||pending
  async function load(next?){
    if(disabled)return
    wait(true);tell('')
    try{
      const value=await personal(null,next&&{revision:record.revision,values:preferences({type:'standing-v1',values:next}).values})
      set(value);edit(value.data?.values||defaults)
      if(next)tell(next===defaults?'Preferences reset. Existing drafts are unchanged.':'Private preferences saved. Review each suggested answer.')
    }catch{set(null);tell('Check your entries and reload preferences. A save could not be verified.')}
    finally{wait(false)}
  }
  useEffect(()=>{
    if(questions&&!open)void load()
  },[questions])
  const check=flow.check
  const prompts=check?.reason==='consent'?[{label:'Read the employer’s consent notice',reason:'consent'}]:
    check?.liveTitle||check?.reason?[]:check?.questions||[]
  const saved=!pending&&record?.data?.values
  function useAnswer(i,value){
    const answers=[...check.answers]
    answers[i]=value
    flow.forms.update(original,{...check,answers,confirmed:false,edited:{...check.edited,[i]:true},
      origins:{...check.origins,[i]:'Chosen from preferences'}})
  }
  return <div className={s.personalReview}>
    <button type="button" className={s.btn} aria-expanded={open} disabled={disabled} onClick={()=>{
      if(!open)void load()
      show(!open)
    }}>Application preferences</button>
    {open&&<>
      {message&&<p role="status">{message}</p>}
      {pending&&<p role="status">Checking private preferences…</p>}
      {record&&!pending&&<>
        <p>Private to your sign-in. Leave a field blank to decide per job. Reset clears saved preferences and keeps existing drafts.</p>
        {fields.map(f=><label key={f.key}>{f.label}
          {f.choices.length?<select value={values[f.key]} disabled={disabled} onChange={e=>edit({...values,[f.key]:e.target.value})}>
            <option value="">Review per job</option>{f.choices.map(v=><option key={v}>{v}</option>)}
          </select>:<input maxLength={f.maxLength} value={values[f.key]} disabled={disabled}
            onChange={e=>edit({...values,[f.key]:e.target.value})}/>}
        </label>)}
        <div className={s.inline}>
          <button className={s.btn} disabled={disabled} onClick={()=>void load(values)}>Save preferences</button>
          <button className={s.btn} disabled={disabled} onClick={()=>{if(window.confirm('Reset all private application preferences?'))void load(defaults)}}>Reset preferences</button>
        </div>
      </>}
    </>}
    {questions&&flow.same&&!flow.reading&&saved&&<>
      <p>Check each suggested answer. Choosing “Use in draft” replaces that field. Saving or approving the draft shares that answer. Review any accuracy certification yourself at the end. Consent, signatures and screening require separate action.</p>
      {prompts.map((q,i)=>{
        const hint=suggest(flow.job,q,saved)
        if(!hint)return /^acknowledge\/accept[ *]*$/i.test(q.label||'')?
          <p key={i} className={s.notice}>{q.label} · Read the full terms and decide personally.</p>:null
        return <div key={i} className={s.notice}><strong>{q.label}</strong><br/>
          {hint.kind==='answer'&&!q.personal&&!q.blocked?<>{hint.value} <button className={s.btn}
            disabled={disabled||check.answers[i]===hint.value} onClick={()=>useAnswer(i,hint.value)}>Use in draft</button></>:
          <>Review personally · {hint.value||'Check the exact terms before deciding.'}</>}
        </div>
      })}
    </>}
  </div>
}
