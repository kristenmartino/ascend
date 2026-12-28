import {changedReview,manualFinish,twoStepReview,reviewNotice} from './review-transport.mjs'
import {workKeys} from './us-work.mjs'
import ReviewAI from './ReviewAI'
import {SaveAnswers} from './SavedAnswers'
import {commonAnswer,savedAnswer,canRemember} from './answer-memory.mjs'
import c from './ReviewTools.module.css'
import {useState} from 'react'
import {accepts,reusableKey,screenStatus} from './screening.mjs'
import {formMessages} from './assist.mjs'
import s from './Workspace.module.css'
import q from './DailyQueue.module.css'

export function Questions({readPosting,row,forms,disabled,inspect,expanded=false}:any){
  const {job,check,target,version}=row
  const [copied,tell]=useState('')
  const busy=forms.reading===job.id
  if(!version||!target)return null
  const questions=check?.questions||[]
  const missing=questions.filter((f,i)=>!accepts(f,check.answers?.[i])).length
  const drafts=Object.keys(check?.origins||{}).length
  const reused=Object.keys(forms.bank).length
  const change=(i,value)=>{
    const answers=[...check.answers]
    answers[i]=value
    const origins={...check.origins}
    delete origins[i]
    forms.update(job,{...check,answers,origins,edited:{...check.edited,[i]:true},confirmed:false})
    tell('')
  }
  function confirm(){
    const filled={...check,confirmed:true}
    if(screenStatus(filled).proof)forms.update(job,filled)
  }
  const reuse=questions.some((f,i)=>reusableKey(f,job)&&!check.edited?.[i]&&!check.answers[i]&&accepts(f,forms.bank[reusableKey(f,job)]))
  async function copy(){
    const text=questions.map((f,i)=>f.label+'\n'+(check.answers[i]||'Complete on site')).join('\n\n')
    try{await navigator.clipboard.writeText(text);tell('Copied your question list and entered answers.')}catch{tell('Copy the answers from the fields below.')}
  }
  return <div className={q.assist}>
    {check?.liveTitle&&<p className={q.warn}>Employer title · {check.liveTitle}</p>}
    <div className={q.actions}>
      {forms.inspect&&<button disabled={disabled} className={s.btn} onClick={inspect}>{busy?'Checking…':check?'Recheck questions':'Check questions'}</button>}
      <a className={s.link} target="_blank" rel="noopener noreferrer" href={target.url}>Open employer form ↗</a>
    </div>
    {(!row.held||check?.letter===true||check?.verificationRequired)&&(manualFinish(target,check)||twoStepReview(check))&&<p className={q.warn}>{reviewNotice(check)}</p>}
    {check?.reason&&<p className={q.warn}>{formMessages[check.reason]||'Check the posting on the employer site.'}</p>}
    {drafts>0&&!check.confirmed&&<div className={q.draftLine}>{drafts} suggested {drafts===1?'answer':'answers'} · Review before confirming</div>}
    {!!questions.length&&<details className={q.questions} open={expanded||undefined}>
      <summary>{changedReview(job,check)?'Review changes · New approval required':check.confirmed?'Review confirmed answers':'Review questions'} · {questions.length-missing} of {questions.length} answered</summary>
      {expanded?<p>Review application confirms these answers for the preview. They stay in this window until you save or approve the shared draft.</p>:<p>Review saved preferences before reuse. Written examples stay available for reference. Unsaved responses stay in this view. Confirming is separate from applying.</p>}
      {reuse&&<button className={s.btn} disabled={disabled} onClick={()=>forms.reuse(job)}>Use matching answers ({reused} saved in this view)</button>}
      {questions.map((f,i)=>{
        const value=check.answers[i]||''
        const common={'aria-label':f.label,value,disabled,onChange:e=>change(i,e.target.value)}
        const canReuse=commonAnswer(f,job)
        const saved=savedAnswer(job,f,forms.approvedBook)
        const remember=!expanded&&canRemember(f,job)&&!!canReuse&&!!reusableKey(f,job)&&accepts(f,value)&&!saved
        return <div className={q.entry} key={f.key+'-'+i}>
          <label><span>{i+1}. {f.label}</span>
            {f.personal||f.blocked?<small>{f.personal?'Personal choice or acknowledgement. Complete on the employer site.':f.problem||'Complete this step on the employer site.'}</small>:
              f.choices.length?<select {...common}><option value="">Choose an answer</option>{f.choices.map(c=><option key={c} value={c}>{c}</option>)}</select>:
              f.kind==='textarea'?<textarea {...common} rows={Math.min(10,Math.max(4,Math.ceil(value.length/72)+1))} maxLength={Math.min(f.limit||2500,2500)}/>:
              <input type="text" {...common} maxLength={Math.min(f.limit||2500,2500)} placeholder={f.kind==='city'?'City, State':''}/>}
          </label>
          {!f.personal&&!f.blocked&&<div className={c.bar}>
            <span className={c.scope}>{!canRemember(f,job)?'Not saved':workKeys.has(canReuse)?'U.S. only':canReuse?'Matching question':'This role only'}{saved?.value===value?' · Saved':saved?' · Changed':''}</span>
            {check.origins?.[i]&&!check.restored?.[i]&&<span className={q.source}>Suggested · {check.origins[i]}</span>}
          </div>}
          <ReviewAI key={check.digest} {...{readPosting,job,value,disabled}} q={f} profile={forms.profile} onUse={text=>change(i,text)}/>
          {remember&&<button className={s.link} disabled={disabled||forms.bank[reusableKey(f,job)]===value}
            onClick={()=>forms.remember(f,value,job)}>{forms.bank[reusableKey(f,job)]===value?'Available to reuse':'Reuse in this view only'}</button>}
        </div>
      })}
      {!expanded&&<SaveAnswers rows={[row]} forms={forms} disabled={disabled}/>}
      <div className={q.actions}>
        {!expanded&&!check.blocked&&<button className={s.btn} disabled={disabled||!!missing||check.confirmed||!screenStatus({...check,confirmed:true}).proof} onClick={confirm}>{check.confirmed?'Answers confirmed':'Confirm these answers'}</button>}
        <button className={s.link} disabled={disabled} onClick={copy}>Copy questions and answers</button>
      </div>
      {copied&&<p role="status">{copied}</p>}
    </details>}
    {check?.screen&&!questions.length&&!check.blocked&&<p>No additional required fields detected.</p>}
  </div>
}
