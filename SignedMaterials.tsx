import {useState,useEffect,useRef} from 'react'
import {ready} from './signed-materials.mjs'
import p from './PrivatePacket.module.css'
import m from './SignedMaterials.module.css'

export default function SignedMaterials({access,issue}){
  const [entry,setEntry]=useState<any>(null)
  const [working,busy]=useState(true)
  const [problem,warn]=useState('')
  const [expires,until]=useState(0)
  const [version,remount]=useState(0)
  const epoch=useRef(0)
  const dirty=useRef(false)
  const running=useRef(false)
  async function run(action='read',change?:any){
    if(running.current)return
    running.current=true
    const id=++epoch.current
    busy(true);warn('')
    try{
      const result=await access(action,change)
      if(id!==epoch.current)return
      dirty.current=false
      remount(id)
      setEntry(result.saved)
      until(result.expires)
    }catch{
      if(id!==epoch.current)return
      warn(action==='read'?'Could not open your private materials. Use the Chrome profile that saved them and check your sign-in.':
        'Could not verify the save. Keep a copy of your edits and reload the saved review before trying again.')
    }finally{
      if(id===epoch.current){busy(false);running.current=false}
    }
  }
  useEffect(()=>{
    const leave=(e:Event)=>{
      if(running.current||(dirty.current&&!window.confirm('Discard unsaved private answers?')))e.preventDefault()
    }
    window.addEventListener('ascend-leave-review',leave)
    void run()
    const unload=(e:BeforeUnloadEvent)=>{if(dirty.current||running.current){e.preventDefault();e.returnValue=''}}
    const clear=()=>{
      ++epoch.current;running.current=false;dirty.current=false
      setEntry(null);busy(false);warn('Reopen your private review to check access.')
    }
    window.addEventListener('beforeunload',unload)
    window.addEventListener('pagehide',clear)
    return ()=>{window.removeEventListener('ascend-leave-review',leave);++epoch.current;running.current=false;window.removeEventListener('beforeunload',unload);window.removeEventListener('pagehide',clear)}
  },[])
  useEffect(()=>{
    if(!expires)return
    const expire=()=>{
      ++epoch.current;running.current=false;setEntry(null);busy(false)
      warn('Your review session expired. Reopen to check access.')
    }
    const timer=setTimeout(expire,Math.min(2147483647,Math.max(0,expires-Date.now())))
    return ()=>clearTimeout(timer)
  },[expires])
  function reload(){
    if(!dirty.current||window.confirm('Discard unsaved edits and reopen the saved review?'))void run()
  }
  return <section className={m.panel} aria-label="Private materials review">
    <div className={m.top}>
      <span className={p.kicker}>Private materials · Only you</span>
      <strong className={m.pause}>Sending paused</strong>
    </div>
    {problem&&<div role="alert" className={m.card}><p className={m.warn}>{problem}</p>
      <button type="button" className={m.secondary} disabled={working} onClick={reload}>Reload saved review</button></div>}
    {entry?<Review key={version} {...entry} run={run} dirty={dirty} working={working} problem={problem}/>:
      working?<p role="status">Checking your private materials…</p>:!problem&&<section className={m.card}>
        <h2>{issue?'Private import unconfirmed':'Add a private review'}</h2>
        <p>Choose the original packet only once. It is encrypted in this Chrome profile and saved to your private account. Clearing site data can make this review unavailable.</p>
        <label>Choose review packet<input type="file" className={m.choice} accept=".json,application/json" onChange={e=>{
          const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void run('import',file)
        }}/></label>
      </section>}
  </section>
}

function Review({packet,state,run,dirty,working,problem}){
  const {draft:d,listing,notice,bytes}=packet
  const [values,setValues]=useState<string[]>(state.answers)
  const [checked,setChecked]=useState([false,false,false])
  const [opened,setOpened]=useState(false)
  const [pdf,setPdf]=useState('')
  const approved=!!state.approval
  const disabled=approved||working||!!problem
  useEffect(()=>{
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}))
    setPdf(url)
    return ()=>URL.revokeObjectURL(url)
  },[bytes])
  function edit(i:number,v:string){
    if(disabled)return
    const next=values.map((a,k)=>i===k?v:a)
    dirty.current=JSON.stringify(next)!==JSON.stringify(state.answers)
    setValues(next);setChecked([checked[0],false,checked[2]])
  }
  function toggle(i:number){
    if(disabled)return
    setChecked(checked.map((v,k)=>i===k?!v:v))
  }
  function act(action:string){
    void run(action,{answers:values,revision:state.revision,opened,checks:checked})
  }
  const complete=ready(values,[true,true,true])
  const salary=listing.salaryRange
  const labels=['Full name','Email','Phone','Current location','LinkedIn']
  const checks=['I checked my contact details and current location.','I reviewed all four answers for this job.','I opened and reviewed the attached résumé.']
  return <>
    <h2 className={m.title}>{d.employer} · {d.role}</h2>
    <p className={m.subtitle}>{listing.categories.location} · {listing.workplaceType} · ${salary.min}–${salary.max} per hour · Private revision {state.revision}</p>
    <div className={m.layout}>
      <div className={m.stack}>
        <section className={m.card}>
          <h2>Contact details</h2>
          <dl className={p.facts}>{['name','email','phone','location','LinkedIn'].map((key,i)=>
            <div key={key} className={m.row}><dt>{labels[i]}</dt><dd>{d.contact[key]}</dd></div>)}</dl>
          <p>Lever still needs a matching location selection before submission.</p>
          <small>Left blank · {d.optionalFieldsLeftBlank.join(', ')}</small>
        </section>
        <section className={m.card}>
          <h2>Employer questions</h2>
          <p>{approved?'Clear materials approval to edit these answers.':'Select both eligibility answers and check the written responses.'}</p>
          {d.questions.map((q,i)=><fieldset disabled={disabled} key={i} className={m.field}>
            <legend>{i+1}. {q.prompt}</legend>
            {i<2?<div className={m.options}>{['Yes','No'].map(v=><label key={v}>
              <input type="radio" name={'question-'+i} checked={values[i]===v} onChange={()=>edit(i,v)}/>{v}
            </label>)}</div>:<textarea readOnly={disabled} aria-label={q.prompt} value={values[i]} spellCheck={false} autoComplete="off"
              maxLength={5000} rows={9} onChange={e=>edit(i,e.target.value)}/>}
          </fieldset>)}
          <details><summary>Employer’s AI disclosure and application destination</summary><p>{notice}</p><small>{d.destination}</small></details>
        </section>
      </div>
      <aside className={m.stack}>
        <section className={m.card}>
          <span className={p.kicker}>Verified attachment</span><h2>Résumé</h2>
          <div>{d.resume.filename}<br/><small>PDF · {Math.ceil(bytes.length/1024)} KB · {d.resume.sha256.slice(0,12)}</small></div>
          {pdf&&<a className={m.pdf} href={pdf} target="_blank" rel="noopener noreferrer" onClick={()=>setOpened(true)}>Open résumé PDF ↗</a>}
        </section>
        <section className={m.card}>
          <h2>Materials approval</h2>
          <p>Only your account can access this review in this Chrome profile. Keep this browser’s site data to retain access.</p>
          <p>Sending stays paused. The live employer form and your final permission to apply are still required.</p>
          {approved?<div className={m.result}>
            <strong>Materials approved · Sending paused</strong>
            <p>Saved {new Date(state.approval.at).toLocaleString()}. No application sent.</p>
            <button type="button" disabled={working||!!problem} onClick={()=>act('clear')}>Clear approval to edit</button>
          </div>:<>
            {checks.map((label,i)=><label className={m.check} key={i}>
              <input type="checkbox" disabled={disabled||i===1&&!complete||i===2&&!opened} checked={checked[i]} onChange={()=>toggle(i)}/>{label}
            </label>)}
            <button type="button" className={m.secondary} disabled={disabled||!dirty.current} onClick={()=>act('save')}>Save private draft</button>
            <button type="button" className={m.approve} disabled={disabled||!opened||!ready(values,checked)} onClick={()=>act('approve')}>Approve materials · sending paused</button>
          </>}
          <small role="status">{working?'Verifying saved version…':problem?'Reload before making a decision.':dirty.current?'Unsaved edits. Save before leaving Review.':'Saved privately · Revision '+state.revision}</small>
        </section>
      </aside>
    </div>
  </>
}
