import {ReviewSteps,steps} from './DraftFlow'
import s from './Workspace.module.css'
import BlankFormReview from './BlankFormReview'
import {eligibleReview} from './public-comparison.mjs'
import PrivateUsDefaults from './PrivateUsDefaults'
import {useState,useEffect,useRef} from 'react'
import {training,intro,ready,hasReplacement,pin,replacement} from './signed-materials.mjs'
import p from './PrivatePacket.module.css'
import m from './SignedMaterials.module.css'

export default function SignedMaterials({access,issue,open,close,onSummary,Dialog,show}:any){
  const [step,setStep]=useState(0)
  const top=useRef<HTMLDivElement>(null)
  const [entry,setEntry]=useState<any>(null)
  const [working,busy]=useState(true)
  const [problem,warn]=useState('')
  const [expires,until]=useState(0)
  const [version,remount]=useState(0)
  const epoch=useRef(0)
  const dirty=useRef(false)
  const running=useRef(false)
  const displayed=useRef<any>(null)
  const channel=useRef<BroadcastChannel|null>(null)
  const again=useRef(false)
  const refresh=useRef<()=>void>(()=>{})
  async function run(action='read',change?:any,returning=false){
    if(running.current)return
    running.current=true
    const id=++epoch.current
    busy(true)
    if(!returning)warn('')
    try{
      const result=await access(action,change)
      if(id!==epoch.current)return
      if(!Number.isSafeInteger(result.expires)||result.expires<=Date.now())throw Error()
      until(result.expires)
      const prior=displayed.current,next=result.saved
      if(prior){
        if(!next)throw Error()
        // Revisions are local to a verified packet. Only a forward
        // replacement can restart them, with an up-to-date original.
        const parent=x=>x.conflict?.revision??x.state.parentRevision??0
        if(next.packet.source!==prior.packet.source){
          const first=prior.packet.source===pin&&next.packet.source===replacement.source&&
            parent(next)>=prior.state.revision
          const second=prior.packet.source===replacement.source&&next.packet.source===intro.source&&
            next.state.revision>prior.state.revision&&parent(next)>=parent(prior)
          const third=prior.packet.source===intro.source&&next.packet.source===training.source&&
            next.state.revision>prior.state.revision&&parent(next)>=parent(prior)
          if(!hasReplacement||!(first||second||third))throw Error()
        }else{
          if(next.state.revision<prior.state.revision||parent(next)<parent(prior))throw Error()
          if(next.state.revision===prior.state.revision){
            const expected=next.conflict?{...prior.state,approval:null}:prior.state
            if(JSON.stringify(expected)!==JSON.stringify(next.state)||(prior.conflict&&!next.conflict))throw Error()
            if(returning&&JSON.stringify(prior.conflict)===JSON.stringify(next.conflict))return
          }
        }
        if(returning&&dirty.current){
          warn('A newer private revision was saved elsewhere. Your unsaved answers are still shown here. Copy any edits you want to keep before reloading.')
          return
        }
      }
      dirty.current=false
      displayed.current=next
      warn('')
      remount(id)
      setEntry(next)
      // No identity or content in cross-tab messages. Announce initial
      // verified reads and explicit changes only. A refresh never echoes.
      if(!returning&&next){
        try{channel.current?.postMessage('refresh')}catch{}
      }
    }catch{
      if(id!==epoch.current)return
      warn(action==='read'?'Could not open your private materials. Use the Chrome profile that saved them and check your sign-in.':
        'Could not verify the save. Keep a copy of your edits and reload the saved review before trying again.')
    }finally{
      if(id===epoch.current){
        running.current=false
        if(again.current){
          again.current=false
          if(!document.hidden){refresh.current();return}
        }
        busy(false)
      }
    }
  }
  refresh.current=()=>{
    if(document.hidden)return
    if(running.current){again.current=true;return}
    void run('read',undefined,true)
  }
  useEffect(()=>{
    const revisit=()=>refresh.current()
    try{
      channel.current=new BroadcastChannel('ascend.private-review.refresh.v1')
      channel.current.onmessage=e=>{if(e.data==='refresh')revisit()}
    }catch{channel.current=null}
    const restored=(e:PageTransitionEvent)=>{if(e.persisted)revisit()}
    window.addEventListener('focus',revisit)
    window.addEventListener('pageshow',restored)
    document.addEventListener('visibilitychange',revisit)
    return ()=>{
      channel.current?.close()
      channel.current=null
      window.removeEventListener('focus',revisit)
      window.removeEventListener('pageshow',restored)
      document.removeEventListener('visibilitychange',revisit)
    }
  },[])
  useEffect(()=>{
    const leave=(e:Event)=>{
      if(running.current||(dirty.current&&!window.confirm('Discard unsaved private answers?')))e.preventDefault()
    }
    window.addEventListener('ascend-leave-review',leave)
    void run()
    const unload=(e:BeforeUnloadEvent)=>{if(dirty.current||running.current){e.preventDefault();e.returnValue=''}}
    const clear=()=>{
      ++epoch.current;running.current=false;dirty.current=false;displayed.current=null;again.current=false
      setEntry(null);busy(false);warn('Reopen your private review to check access.')
    }
    window.addEventListener('beforeunload',unload)
    window.addEventListener('pagehide',clear)
    return ()=>{window.removeEventListener('ascend-leave-review',leave);++epoch.current;running.current=false;window.removeEventListener('beforeunload',unload);window.removeEventListener('pagehide',clear)}
  },[])
  useEffect(()=>{
    if(!expires)return
    const expire=()=>{
      ++epoch.current;running.current=false;displayed.current=null;again.current=false;setEntry(null);busy(false)
      warn('Your review session expired. Reopen to check access.')
    }
    const timer=setTimeout(expire,Math.min(2147483647,Math.max(0,expires-Date.now())))
    return ()=>clearTimeout(timer)
  },[expires])
  function reload(){
    if(!dirty.current||window.confirm('Discard unsaved edits and reopen the saved review?'))void run()
  }
  useEffect(()=>{
    const d=entry?.packet.draft
    onSummary(d?{id:'private-materials',title:d.role,company:d.employer,location:entry.packet.listing.categories.location,
      status:entry.state.approval&&!entry.conflict?'Approved':'Preparing',source:'Private · Only you'}:null)
    return ()=>onSummary(null)
  },[entry,onSummary])
  useEffect(()=>{
    if(!open)setStep(0)
    if(top.current)top.current.parentElement.scrollTop=0
  },[open,step])
  function leave(){
    if(working||dirty.current&&!window.confirm('Discard unsaved private answers?'))return
    dirty.current=false
    close()
  }
  const draft=entry?.packet.draft
  const normal=!!entry&&!entry.conflict
  if(!open)return !draft?<div className={s.privateTools}>
    {working?<span role="status">Checking private drafts…</span>:
     <button className={s.link} type="button" onClick={show}>{problem||issue?'Reopen private draft':'Import private draft'}</button>}
  </div>:null
  return <Dialog wide title={draft?.role||'Private draft'} subtitle={(draft?.employer||'Review')+' · Only you'}
    busy={working} close={leave} dismiss="Close"
    tabs={normal?<ReviewSteps section={steps[step]} move={t=>setStep(steps.indexOf(t))} disabled={working}/>:null}
    footer={normal?<>{step>0&&<button className={s.btn} disabled={working} onClick={()=>setStep(step-1)}>Back</button>}
      {step<2&&<button className={s.primary} disabled={working} onClick={()=>setStep(step+1)}>{step===0?'Review questions':'Review application'}</button>}</>:null}>
    <div ref={top}/>
    <section className={m.panel} aria-label="Private materials review">
    <div className={m.top}>
      <span className={p.kicker}>Private materials · Only you</span>
      <strong className={m.pause}>Sending paused</strong>
    </div>
    {problem&&<div role="alert" className={m.card}><p className={m.warn}>{problem}</p>
      <button type="button" className={m.secondary} disabled={working} onClick={reload}>Reload saved review</button></div>}
    {entry?.conflict?<CompareAnswers key={version} {...entry} run={run} disabled={working||!!problem}/>:entry?<Review step={step} access={access} key={version} {...entry} run={run} dirty={dirty} working={working} problem={problem}/>:
      working?<p role="status">Checking your private materials…</p>:!problem&&<section className={m.card}>
        <h2>{issue?'Private import unconfirmed':'Add a private review'}</h2>
        <p>Choose the original packet only once. It is encrypted in this Chrome profile and saved to your private account. Clearing site data can make this review unavailable.</p>
        <label>Choose review packet<input type="file" className={m.choice} accept=".json,application/json" onChange={e=>{
          const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void run('import',file)
        }}/></label>
      </section>}
  </section></Dialog>
}

function Review({step,access,packet,state,run,dirty,working,problem,minimumVerified=false}){
  const {draft:d,listing,notice,bytes,source}=packet
  const [values,setValues]=useState<string[]>(state.answers)
  const [checked,setChecked]=useState([false,false,false])
  const [opened,setOpened]=useState(false)
  const [pdf,setPdf]=useState('')
  const approved=!!state.approval&&!working&&!problem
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
  function act(action:string,userSave=false){
    void run(action,{source,answers:values,revision:state.revision,opened,checks:checked,userSave})
  }
  const complete=ready(values,[true,true,true])
  const salary=listing.salaryRange
  const labels=['Full name','Email','Phone','Current location','LinkedIn']
  const checks=['I checked my contact details and current location.','I reviewed all four answers for this job.','I opened and reviewed the attached résumé.']
  return <>
    {step===2&&<p className={s.notice}>{d.destination}</p>}
    <p className={m.subtitle}>{listing.categories.location} · {listing.workplaceType} · ${salary.min}–${salary.max} per hour · Private revision {state.revision}</p>
    <div className={m.stack}>
      <div className={m.stack}>
        {step===2&&approved&&eligibleReview({packet,state,conflict:null})&&
          <BlankFormReview access={access} packet={packet} state={state}/>}
        {step!==1&&<section className={m.card}>
          <h2>Contact details</h2>
          <dl className={p.facts}>{['name','email','phone','location','LinkedIn'].map((key,i)=>
            <div key={key} className={m.row}><dt>{labels[i]}</dt><dd>{d.contact[key]}</dd></div>)}</dl>
          <p>Lever still needs a matching location selection before submission.</p>
          <small>Left blank · {d.optionalFieldsLeftBlank.join(', ')}</small>
        </section>}
        {step!==0&&<section className={m.card}>
          <h2>Employer questions</h2>
          {step===1&&<p>{approved?'Clear materials approval to edit these answers.':'Select both eligibility answers and check the written responses.'}</p>}
          {d.questions.map((q,i)=>step===2?<div key={i}><b>{i+1}. {q.prompt}</b><p className={s.pre}>{values[i]||'Needs an answer'}</p></div>:<fieldset disabled={disabled} key={i} className={m.field}>
            <legend>{i+1}. {q.prompt}</legend>
            {i<2?<div className={m.options}>{['Yes','No'].map(v=><label key={v}>
              <input type="radio" name={'question-'+i} checked={values[i]===v} onChange={()=>edit(i,v)}/>{v}
            </label>)}</div>:<textarea readOnly={disabled} aria-label={q.prompt} value={values[i]} spellCheck={false} autoComplete="off"
              maxLength={5000} rows={9} onChange={e=>edit(i,e.target.value)}/>}
          </fieldset>)}
          <details><summary>Employer’s AI disclosure and application destination</summary><p>{notice}</p><small>{d.destination}</small></details>
          {step===1&&!approved&&<button type="button" className={m.secondary} disabled={disabled||!dirty.current} onClick={e=>act('save',e.isTrusted&&dirty.current)}>Save private draft</button>}
        </section>}
        {step===1&&<PrivateUsDefaults access={access} packet={packet} answers={values} disabled={working||!!problem}/>}
      </div>
      {step!==1&&<aside className={m.stack}>
        <section className={m.card}>
          {(source===intro.source||source===training.source)&&!working&&!problem&&
            <p role="status">{source===training.source?'Training and demos':'Revised opening'} · {approved?'This PDF is approved for private review.':'Open this PDF and check the contents before approving.'}</p>}
          {source===replacement.source&&state.parentRevision&&!working&&!problem&&<p>Updated résumé and contact email · Based on original private revision {state.parentRevision}.{!approved&&' A separate review is required for this version.'}</p>}
          <span className={p.kicker}>Verified attachment</span><h2>Résumé</h2>
          <div>{d.resume.filename}<br/><small>PDF · {Math.ceil(bytes.length/1024)} KB · {d.resume.sha256.slice(0,12)}</small></div>
          {pdf&&<a className={m.pdf} href={pdf} target="_blank" rel="noopener noreferrer" onClick={()=>setOpened(true)}>Open résumé PDF ↗</a>}
          {source===intro.source&&!working&&!problem&&<details className={m.copy}>
            <summary>Update résumé · Training and demos</summary>
            <p>Choose the reviewed PDF with fingerprint {training.pdf.slice(0,12)} to replace this attachment privately. This saves a new revision with the same contact details and answers. You’ll need to review and approve it separately.</p>
            {dirty.current&&<p>Save your edited draft first.</p>}
            <label>Choose training and demos PDF<input type="file" accept=".pdf,application/pdf"
              disabled={working||!!problem||dirty.current} onChange={e=>{
                const file=e.currentTarget.files?.[0];e.currentTarget.value=''
                if(!file||working||problem||dirty.current)return
                if(window.confirm('Replace the private résumé and reset materials approval only if the PDF matches? Nothing will go to the employer.'))
                  void run('replaceTraining',{file,source,answers:values,revision:state.revision,confirmReplace:true})
              }}/></label>
          </details>}
          {source===replacement.source&&!approved&&<details className={m.copy}>
            <summary>Update résumé opening</summary>
            <p>Choose the revised PDF to save it privately. Your answers stay the same. Review checks start over.</p>
            {dirty.current&&<p>Save your edited draft first.</p>}
            <label>Choose revised PDF<input type="file" accept=".pdf,application/pdf"
              disabled={disabled||dirty.current} onChange={e=>{
                const file=e.currentTarget.files?.[0];e.currentTarget.value=''
                if(file&&!disabled&&!dirty.current)void run('replaceIntro',{file,source,revision:state.revision})
              }}/></label>
          </details>}
          {hasReplacement&&source===pin&&<details className={m.copy}>
            <summary>Update résumé from a verified packet</summary>
            <p>Choosing the revised packet updates the résumé and contact email in a separate review with this job’s saved answers. The original stays private. Approval and review checks start over.</p>
            {dirty.current&&<p>Save your edited draft first.</p>}
            <label>Choose revised review packet<input type="file" accept=".json,application/json"
              disabled={working||!!problem||dirty.current} onChange={e=>{
                const file=e.currentTarget.files?.[0];e.currentTarget.value=''
                if(file&&!dirty.current)void run('replaceResume',{file,source,revision:state.revision})
              }}/></label>
          </details>}
        </section>
        {(step===2||approved)&&<section className={m.card}>
          <h2>Materials approval</h2>
          <p>Only your account can access this review in this Chrome profile. Keep this browser’s site data to retain access.</p>
          <p>Approval covers only these materials. Nothing is sent to the employer.</p>
          {state.approval&&(working||problem)?<p role="status">{working?'Checking your saved decision…':'Current decision unavailable. Reopen the saved review.'}</p>:approved?<div className={m.result}>
            <strong>Materials approved · Sending paused</strong>
            <p>Saved {new Date(state.approval.at).toLocaleString()}. No application sent.</p>
            <button type="button" disabled={working||!!problem} onClick={()=>act('clear')}>Clear approval to edit</button>
          </div>:<>
            {checks.map((label,i)=><label className={m.check} key={i}>
              <input type="checkbox" disabled={disabled||i===1&&!complete||i===2&&!opened} checked={checked[i]} onChange={()=>toggle(i)}/>{label}
            </label>)}
            <button type="button" className={m.secondary} disabled={disabled||!dirty.current} onClick={e=>act('save',e.isTrusted&&dirty.current)}>Save private draft</button>
            <button type="button" className={m.approve} disabled={disabled||!opened||!ready(values,checked)} onClick={()=>act('approve')}>Approve materials · sending paused</button>
          </>}
          {minimumVerified&&!working&&!problem&&!dirty.current&&<small role="status">One-time save size verified.</small>}
          <small role="status">{working?'Verifying saved version…':problem?'Reload before making a decision.':dirty.current?'Unsaved edits. Save before leaving Review.':'Saved privately · Revision '+state.revision}</small>
        </section>}
        {step===2&&<section className={m.card}>
          <h2>What remains before applying</h2>
          <p>Review of a filled employer form is unavailable. The blank form comparison cannot transfer files or apply.</p>
          <p>Once available, you’ll need to check the live questions and location, authorize any résumé transfer, verify the processed file and answers, then give separate final permission. Sending remains paused.</p>
        </section>}
      </aside>}
    </div>
  </>
}


function CompareAnswers({packet,state,conflict,run,disabled}){
  const [choices,select]=useState<string[]>(()=>state.answers.map((v,i)=>v===conflict.answers[i]?'same':''))
  return <section className={m.card}>
    <h2>{packet.draft.employer} · Compare saved answers</h2>
    <p>The original review changed in another tab. Choose what to keep with the updated résumé. This saves an unapproved draft and leaves the original intact.</p>
    {packet.draft.questions.map((q,i)=><fieldset className={m.field} key={i} disabled={disabled}>
      <legend>{i+1}. {q.prompt}</legend>
      {choices[i]==='same'?<p>Same in both · {state.answers[i]||'Unanswered'}</p>:
       [['original','Latest original',conflict.answers[i]],['revised','Updated résumé draft',state.answers[i]]].map(([key,label,text])=>
        <label key={key} className={m.compare}>
          <input type="radio" name={'merge-'+i} checked={choices[i]===key}
            onChange={()=>select(choices.map((v,k)=>k===i?key:v))}/>
          <span><strong>{label}</strong><br/>{text||'Unanswered'}</span>
        </label>)}
    </fieldset>)}
    <button type="button" className={m.secondary} disabled={disabled||choices.some(v=>!v)}
      onClick={()=>void run('reconcile',{source:packet.source,revision:state.revision,parentRevision:conflict.revision,choices})}>
      Save answers for fresh review
    </button>
  </section>
}
