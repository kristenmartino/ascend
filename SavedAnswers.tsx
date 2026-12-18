import {useState} from 'react'
import {answerScope,collectAnswers,currentForm,sessionPreference,sponsorConflict} from './answer-memory.mjs'
import {workKeys} from './us-work.mjs'
import c from './ReviewTools.module.css'
import s from './Workspace.module.css'

function Changes({entries,saved}:any){
  return <div className={c.panel} aria-live="polite">
    <b>Review changes · Shared with workspace members</b>
    {entries.map(entry=><div key={entry.id} className={c.history}>
      <small>{answerScope(entry)}{sessionPreference(entry)?' · Enabled in this view':' · Reference only'}</small>
      <div><b>{entry.label}</b></div>
      <div>Before · {saved.get(entry.id)?.value??'No saved answer'}</div>
      <div>After · {entry.value}</div>
    </div>)}
    <small>Past submissions stay unchanged. Saving never confirms a form or sends anything.</small>
  </div>
}

export function SaveAnswers({rows,forms,disabled,batch=false}:any){
  const [problem,warn]=useState('')
  const [review,preview]=useState('')
  const plan=collectAnswers(rows,forms.saved)
  const count=plan.changes.size
  const snapshot=()=>JSON.stringify([rows.map(({job,check})=>[
    job.id,job.country,job.location,job.url,job.reqId,job.company,job.title,job.updatedAt,check
  ]),[...forms.saved]])
  const stale=rows.some(({check})=>!currentForm(check))||review&&review!==snapshot()
  const conflict=plan.conflicts[0]
  const blocked=disabled||stale||!!conflict||!count||forms.ambiguous
  async function persist(){
    warn('')
    if(blocked||review!==snapshot()||rows.some(({check})=>!currentForm(check)))return warn('Recheck the form and preview the latest answers.')
    try{
      if(!await forms.persist(plan))warn('Couldn’t save. Your entries are still here. Check the workspace message.')
      else preview('')
    }catch(e){warn(e.message)}
  }
  return <div className={c.save}>
    {review&&!stale&&<Changes entries={[...plan.changes.values()]} saved={forms.saved}/>}
    <div className={c.bar}>
      {review?<><button type="button" className={s.btn} disabled={!!blocked} onClick={persist}>Confirm save</button>
        <button type="button" className={s.link} disabled={disabled} onClick={()=>{preview('');warn('')}}>Cancel preview</button></>:
        <button type="button" className={s.btn} disabled={!!blocked} onClick={()=>preview(snapshot())}>
          {batch?'Save answers across '+rows.length+' applications':'Save all answers'}{count?' ('+count+')':''} · Preview
        </button>}
      {stale?<small role="alert">Form or saved answers changed. Recheck before saving.</small>:
        conflict?<small role="alert">Different responses for “{conflict}”. Review saved facts and resolve differences before saving together.</small>:
        !count&&plan.count>0?<small role="status">All eligible filled answers saved.</small>:
        <small>Preview shared answers first. Blanks never erase a saved value.</small>}
    </div>
    {problem&&<p role="alert">{problem}</p>}
  </div>
}

export function SavedAnswers({forms,disabled}:any){
  const [search,filter]=useState('')
  const [pending,confirm]=useState<any>(null)
  const [error,warn]=useState('')
  const items=Array.from(forms.saved.values()) as any[]
  const [draft,setDraft]=useState<any>(null)
  const [notice,tell]=useState('')
  const [saving,setSaving]=useState(false)
  const [proposal,propose]=useState<any>(null)
  const [removed,undo]=useState<any>(null)
  const locked=disabled||saving||forms.ambiguous
  const fact=draft?.id&&!draft.id.startsWith('draft:')
  function proposeChange(entry){
    const next=new Map(forms.saved)
    next.set(entry.id,entry)
    if(entry.id.startsWith('common:sponsor')&&sponsorConflict(next))
      return warn('Conflicting U.S. sponsorship answers. Correct or forget the related value first.')
    propose({entry,baseline:JSON.stringify([...forms.saved])})
  }
  const manual=(item:any)=>item.id.startsWith('draft:')
  function edit(item:any){
    warn('');tell('');confirm(null)
    setDraft(item);propose(null)
  }
  async function saveDraft(){
    const label=draft.label.trim(),value=draft.value.trim()
    const key=(v:string)=>v.trim().replace(/\s+/g,' ').toLowerCase()
    if(!label||!value)return warn('Enter both a question and an answer.')
    if(!fact&&items.some(item=>manual(item)&&item.id!==draft.id&&key(item.label)===key(label)))
      return warn('That question is already in the bank. Edit its draft instead.')
    if(draft.id&&forms.saved.get(draft.id)?.savedAt!==draft.savedAt)
      return warn('This draft changed. Reopen the latest version before editing.')
    const id=draft.id||'draft:'+crypto.randomUUID()
    if(value.includes('\0')||label.includes('\0'))return warn('Remove invalid characters.')
    const entry={...(fact?draft:{}),id,label,value,savedAt:new Date().toISOString()}
    if(fact&&sessionPreference(draft)&&!sessionPreference(entry))return warn('Use the original answer format.')
    return proposeChange(entry)
  }
  async function commit(entry){
    if(proposal&&proposal.baseline!==JSON.stringify([...forms.saved]))return warn('Saved answers changed. Reopen the latest value.')
    const {id}=entry
    setSaving(true);warn('')
    try{
      if(!await forms.persist({changes:new Map([[id,entry]]),conflicts:[],manual:manual(entry)}))
        return warn('Couldn’t save this answer. Check your connection and try again.')
      setDraft(null);filter('');propose(null);undo(null)
      tell(manual(entry)?'Draft saved to Answer Bank.':'Saved answer updated.')
    }catch{warn('Couldn’t save this answer. Your text is still here.')}
    finally{setSaving(false)}
  }
  const matches=items.filter(r=>[r.label,r.value,r.company,r.title,answerScope(r)].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a,b)=>String(b.savedAt).localeCompare(String(a.savedAt)))
  async function copyAnswer(item){
    warn('');tell('')
    try{
      await navigator.clipboard.writeText(item.value)
      tell('Answer copied. Check the wording for this job before pasting.')
    }catch{warn('Select the answer text and copy it manually.')}
  }
  async function remove(id){
    warn('')
    if(JSON.stringify(pending)!==JSON.stringify(forms.saved.get(id)))return warn('This answer changed. Review the current value first.')
    if(await forms.forget(id)){undo(forms.saved.get(id));confirm(null);tell('Answer forgotten.')}
    else warn('Couldn’t remove this answer. Check your connection and workspace status.')
  }
  return <details className={c.saved}>
    <summary>{items.length?'Saved answers ('+items.length+') · Answer Bank':'Answer Bank'}</summary>
    <p>Workspace members can read and change these answers. Review preferences again after reopening. Forgetting stops future use and leaves open forms unchanged.</p>
    <p>Bank drafts are shared for reference only. They never fill forms automatically. Leave sensitive details out.</p>
    {forms.ambiguous&&<p role="alert">Duplicate records prevent safe changes. Review the workspace before continuing.</p>}
    {sponsorConflict(forms.saved)&&<p role="alert">U.S. sponsorship answers conflict. Correct or forget a conflicting value to resume reuse.</p>}
    {removed&&!draft&&!proposal&&!forms.saved.has(removed.id)&&<button className={s.link} disabled={locked} onClick={()=>proposeChange(removed)}>Restore forgotten answer</button>}
    {proposal?<div>
      <Changes entries={[proposal.entry]} saved={forms.saved}/>
      <button className={s.btn} disabled={locked} onClick={()=>commit(proposal.entry)}>Save reviewed change</button>
      <button className={s.link} disabled={locked} onClick={()=>propose(null)}>Back</button>
    </div>:draft?<div className={c.panel}>
      {fact?<b>{draft.label}</b>:<label>Bank question<textarea rows={2} maxLength={1000} disabled={locked} value={draft.label} onChange={e=>setDraft({...draft,label:e.target.value})}/></label>}
      {fact&&workKeys.has(draft.id.slice(7))?<label>Correct answer<select disabled={locked} value={draft.value} onChange={e=>setDraft({...draft,value:e.target.value})}>
        <option>Yes</option><option>No</option></select></label>:
      <label>{fact?'Correct answer':'Draft answer'}<textarea rows={7} maxLength={fact?2500:15000} disabled={locked} value={draft.value} onChange={e=>setDraft({...draft,value:e.target.value})}/></label>}
      <div className={c.bar}>
        <button type="button" className={s.btn} disabled={locked} onClick={saveDraft}>{draft.id?'Preview change':'Save draft to bank'}</button>
        <button type="button" className={s.link} disabled={locked} onClick={()=>edit(null)}>Cancel</button>
      </div>
    </div>:<button type="button" className={s.btn} disabled={locked} onClick={()=>edit({label:'',value:''})}>Add answer</button>}
    {notice&&<p role="status">{notice}</p>}
    <input type="search" value={search} placeholder="Find a question, answer or company" aria-label="Search saved answers" onChange={e=>filter(e.target.value)}/>
    <div className={c.list}>
      {!matches.length&&<p>No matching answers.</p>}
      {matches.map(item=><div key={item.id} className={c.history}>
        <div className={c.bar}>
          <small>{answerScope(item)}{!manual(item)&&(forms.approvedBook.has(item.id)?' · Enabled here':sessionPreference(item)?' · Review to restore':' · Reference only')} · {new Date(item.savedAt).toLocaleDateString()}</small>
          <button type="button" className={s.link} disabled={locked||!!draft||!!proposal}
            onClick={()=>copyAnswer(item)}>Copy answer</button>
          {sessionPreference(item)&&!forms.approvedBook.has(item.id)&&<button type="button" className={s.link}
            disabled={locked||!!draft||!!proposal||(item.id.startsWith('common:sponsor')&&sponsorConflict(forms.saved))}
            onClick={()=>{forms.enable([item]);tell('Available on matching unedited fields in this view.')}}>Restore in this view</button>}
          <button type="button" className={s.link} disabled={locked||!!draft||!!proposal} onClick={()=>edit(item)}>{manual(item)?'Edit draft':'Edit saved answer'}</button>
          {item.id===pending?.id?<div className={c.bar}>
            <button type="button" className={s.link} disabled={disabled} onClick={()=>confirm(null)}>Cancel</button>
            <button type="button" className={s.btn} disabled={locked||!!proposal||!!draft} onClick={()=>remove(item.id)}>Confirm removal</button>
          </div>:<button type="button" className={s.link} disabled={locked||!!draft||!!proposal} onClick={()=>{tell('');confirm(item)}}>Forget</button>}
        </div>
        <b>{item.label}</b><div>{item.value}</div>
      </div>)}
    </div>
    {error&&<p role="alert">{error}</p>}
  </details>
}
