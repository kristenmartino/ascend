import {useEffect,useRef,useState} from 'react'
import {checkManual,connectManual,refreshManual,verifiedLink} from './manual.mjs'
import s from '../CareerHub.module.css'
import w from './ManualPanel.module.css'
export {manualModel} from './manual.mjs'

const dateTime=(at:string)=>new Date(at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})
function taskCount(record){
  const n=record.tasks.length
  if(!record.tasksVerified&&!n)return 'Tasks unverified'
  return (n===1?'1 task':n+' tasks')+(record.tasksVerified?' seen':' previously seen')
}

export function WorkdayLine({model}:any){
  if(!model)return null
  if(model.error)return <small className={s.warn}>Workday · Review required</small>
  const record=model.record
  return record?<small className={record.needsRefresh?s.warn:w.tracked}>
    Workday · {record.status||'Match unverified'}{record.checkedAt&&' · '+taskCount(record)}
    {record.needsRefresh&&' · Needs refresh'}
  </small>:null
}

function Result({record}:any){
  return <div className={w.result}>
    {record.needsRefresh&&<strong className={s.warn}>Needs refresh{record.checkedAt&&' · Last known result'}</strong>}
    {!record.needsRefresh&&record.checkedAt&&Date.now()-Date.parse(record.checkedAt)>86400000&&<strong className={s.warn}>Last checked over a day ago</strong>}
    <strong className={w.status}>{record.status||'Application received · Portal match unverified'}</strong>
    <small>{record.checkedAt?'Last checked '+dateTime(record.checkedAt):'Waiting for an exact requisition match.'}</small>
    {record.checkedAt&&!record.tasksVerified&&<p className={s.warn}>
      {record.tasks.length?'Showing previously recorded tasks. ':''}Check Candidate Home to confirm outstanding tasks.
    </p>}
    {record.tasks.length>0&&record.tasksVerified&&<small>Tasks seen at this check</small>}
    {record.tasks.length>0?<ul className={w.tasks} aria-label="Tasks seen at the last check">
      {record.tasks.map((task,i)=><li key={i}>
        <span>{task.title||task.kind}</span>{task.due&&<small>Due {task.due}</small>}
      </li>)}
    </ul>:record.checkedAt&&record.tasksVerified&&<p>No tasks shown at the last check.</p>}
  </div>
}

export function ManualPanel({hub,row,model}:any){
  const {record,home}=model
  const [mode,show]=useState<'idle'|'setup'|'check'|'original'|'review'>('idle')
  const [pending,review]=useState<any>(null)
  const [confirmed,confirm]=useState(false)
  const [error,warn]=useState(''),[notice,notify]=useState('')
  const link=useRef<HTMLInputElement>(null),email=useRef<HTMLInputElement>(null)
  const requisition=useRef<HTMLInputElement>(null),source=useRef<HTMLTextAreaElement>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  const primary=useRef<HTMLButtonElement>(null),original=useRef<HTMLButtonElement>(null)
  const returnTo=useRef<'primary'|'original'|null>(null)
  const busy=!!hub.saving
  // Keep keyboard traversal inside this archive dialog, including its Close
  // button and any controls revealed by expanding the history or notes.
  useEffect(()=>{
    const dialog=heading.current?.closest('dialog')
    if(!dialog)return
    function wrap(event:KeyboardEvent){
      if(event.key!=='Tab'||event.ctrlKey||event.metaKey||event.altKey)return
      const controls=Array.from(dialog.querySelectorAll<HTMLElement>(
        'button,a[href],input,textarea,select,summary,[tabindex]'
      )).filter(el=>!el.matches(':disabled,[tabindex="-1"]')&&el.getClientRects().length)
      const first=controls[0],last=controls[controls.length-1]
      if(!first||document.activeElement!==(event.shiftKey?first:last))return
      event.preventDefault()
      const destination=event.shiftKey?last:first
      destination.focus()
    }
    dialog.addEventListener('keydown',wrap)
    return ()=>dialog.removeEventListener('keydown',wrap)
  },[])
  useEffect(()=>{
    if(mode!=='idle'){
      if(mode!=='review')returnTo.current=mode==='original'?'original':'primary'
      heading.current?.focus()
    }else if(returnTo.current&&!busy){
      const trigger=returnTo.current==='original'?original:primary
      trigger.current?.focus()
      returnTo.current=null
    }
  },[mode,busy])
  function changeMode(next:typeof mode){
    warn('');notify('');review(null);confirm(false);show(next)
  }
  async function persist(change,success:string){
    try{
      await hub.save([change])
      changeMode('idle')
      notify(success)
    }catch{
      warn('Could not verify the private save. Close and refresh the archive before trying again.')
    }
  }
  // Only the validation functions supply user-facing errors. Never retain a pasted URL or dashboard in React state.
  function openPortal(){
    warn('')
    const value=link.current.value.trim()
    link.current.value=''
    try{
      if(mode==='original'){
        const url=verifiedLink(home,value,record.applicationRef)
        window.open(url,'_blank','noopener,noreferrer')
        changeMode('idle')
        return
      }
      const {url,change}=connectManual(hub,row,{link:value,email:email.current.value,requisition:requisition.current.value,confirmed})
      window.open(url,'_blank','noopener,noreferrer')
      void persist(change,'Sign in on Workday, then return here to check your status.')
    }catch(e){confirm(false);warn(e.message)}
  }
  function reviewStatus(){
    warn('')
    const text=source.current.value
    source.current.value=''
    try{
      const result=checkManual(hub,row,{text,confirmed})
      changeMode('review')
      review(result)
    }catch(e){confirm(false);warn(e.message)}
  }
  function expired(){
    warn('');notify('')
    try{void persist(refreshManual(hub,row),'Sign in again on Candidate Home before checking your status.')}
    catch(e){warn(e.message)}
  }
  const cancel=<button type="button" disabled={busy} className={s.btn} onClick={()=>changeMode('idle')}>Cancel</button>
  return <section className={w.panel} aria-label="Workday tracking" aria-busy={busy}>
    <div className={w.heading}><h3 ref={heading} tabIndex={-1}>Workday</h3><small>Private · Read only</small></div>
    {model.error?<p role="alert">{model.error}</p>:<>
      {!record&&mode==='idle'&&<div className={w.start}>
        <p>Check the status and tasks for this application in Candidate Home.</p>
        <button ref={primary} className={s.btn} disabled={busy} type="button" onClick={()=>changeMode('setup')}>Connect Workday</button>
      </div>}
      {record&&mode==='idle'&&<>
        <Result record={record}/>
        <small>Requisition {record.requisition} · {record.email}</small>
        <div className={s.row}>
          <button ref={primary} type="button" className={s.primary} disabled={busy} onClick={()=>changeMode('check')}>Check status</button>
          <a href={home} target="_blank" rel="noopener noreferrer">Candidate Home ↗</a>
        </div>
        <div className={w.utilities}>
          <button ref={original} type="button" className={s.link} disabled={busy} onClick={()=>changeMode('original')}>Use confirmation link</button>
          {!record.needsRefresh&&<button type="button" className={s.link} disabled={busy} onClick={expired}>Sign-in expired</button>}
        </div>
        {record.history.length>0&&<details className={w.details}>
          <summary>Status history</summary>
          <ol className={w.tasks}>{record.history.map((event,i)=><li key={i}>
            <span>{event.status}</span><small>{dateTime(event.at)}</small>
          </li>)}</ol>
        </details>}
      </>}
      {(mode==='setup'||mode==='original')&&<>
        <p>Use the Candidate Home link from your confirmation for {row.company}. You’ll sign in directly on Workday. Ascend saves the general portal address, filing email, requisition and any Workday application ID privately. The confirmation link is discarded.</p>
        <label>{mode==='setup'?'Candidate Home link':'Application link'}
          <input ref={link} type="url" name={mode==='setup'?'workdayLink':'workdayOriginal'} autoComplete="off" spellCheck={false}
            defaultValue={mode==='setup'?home:''} placeholder="https://…" disabled={busy} onChange={()=>confirm(false)}/>
        </label>
        {mode==='setup'&&<>
          <label>Original application email
            <input ref={email} type="email" name="workdayEmail" autoComplete="off" spellCheck={false} readOnly={!!model.email}
              defaultValue={model.email} disabled={busy} onChange={()=>confirm(false)}/>
          </label>
          <label>Requisition ID
            <input ref={requisition} name="workdayRequisition" autoComplete="off" spellCheck={false} readOnly={!!model.requisition}
              defaultValue={model.requisition} disabled={busy} onChange={()=>confirm(false)}/>
          </label>
          <label className={w.confirm}>
            <input type="checkbox" name="workdayReceipt" checked={confirmed} onChange={e=>confirm(e.target.checked)} disabled={busy}/>
            I checked my receipt and confirm this employer, role, requisition and email match my application.
          </label>
        </>}
        <div className={s.row}>
          <button className={s.primary} type="button" disabled={busy||mode==='setup'&&!confirmed} onClick={openPortal}>
            {mode==='setup'?'Open Candidate Home':'Open application'}
          </button>
          {cancel}
        </div>
      </>}
      {mode==='check'&&<>
        <p>Sign in to <a href={home} target="_blank" rel="noopener noreferrer">Candidate Home ↗</a> as {record.email}. Copy the following lines from Workday for {record.requisition}.</p>
        <ol className={w.instructions}>
          <li>The employer name ({row.company}) and signed-in email, one per line</li>
          <li>My Applications, followed by the headings and status row with tab-separated columns</li>
          <li>The tasks table or a visible “No tasks” message, if available</li>
        </ol>
        <details className={w.details}>
          <summary>Example and optional Chrome reader</summary>
          <pre>{'Example Studio\napplicant@example.org\nMy Applications\nRequisition ID\tApplication Status\nR123\tIn Review\nRequisition ID\tTask\tDue Date\nR123\tAssessment\t2026-12-20'}</pre>
          <p>Or download and unzip the <a href="/ascend-workday-reader.zip" download>Ascend Workday Reader for Chrome</a>. Open chrome://extensions, enable Developer mode and choose Load unpacked. Select the unzipped folder. Run the reader on Candidate Home and paste its result below. It includes the portal identity.</p>
        </details>
        <label>Candidate Home text
          <textarea ref={source} name="workdayText" rows={4} autoComplete="off" spellCheck={false} disabled={busy} onChange={()=>confirm(false)}/>
        </label>
        <small>Omit passwords, verification codes and links. Ascend discards the pasted text after review.</small>
        <label className={w.confirm}>
          <input type="checkbox" name="workdayConfirmed" checked={confirmed} disabled={busy} onChange={e=>confirm(e.target.checked)}/>
          I checked the employer and signed-in account, all available active and inactive lists, and my tasks.
        </label>
        <div className={s.row}>
          <button type="button" className={s.primary} disabled={busy||!confirmed} onClick={reviewStatus}>Review status</button>
          {cancel}
        </div>
      </>}
      {mode==='review'&&pending&&<>
        <strong>Review before saving</strong>
        <Result record={pending.preview}/>
        {pending.message&&<p className={s.warn}>{pending.message}</p>}
        <p>Only your private Workday check will change. This won’t update the application stage or submit anything.</p>
        <div className={s.row}>
          <button type="button" className={s.primary} disabled={busy||!pending.change} onClick={()=>persist(pending.change,'Check saved privately.')}>Save check</button>
          {cancel}
        </div>
      </>}
      {error&&<p role="alert">{error}</p>}
      {(busy||notice)&&<p role="status">{busy?'Saving…':notice}</p>}
    </>}
  </section>
}
