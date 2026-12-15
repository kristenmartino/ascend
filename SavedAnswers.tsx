import {useState} from 'react'
import {collectAnswers} from './answer-memory.mjs'
import c from './ReviewTools.module.css'
import s from './Workspace.module.css'

export function SaveAnswers({rows,forms,disabled,batch=false}:any){
  const [problem,warn]=useState('')
  const plan=collectAnswers(rows,forms.saved)
  const count=plan.changes.size
  async function persist(){
    warn('')
    try{
      if(!await forms.persist(plan))warn('Couldn’t save. Your entries are still here. Check the workspace message.')
    }catch(e){warn(e.message)}
  }
  const conflict=plan.conflicts[0]
  return <div className={c.save}>
    <div className={c.bar}>
      <button type="button" className={s.btn} disabled={!count||!!conflict||disabled} onClick={persist}>
        {batch?'Save answers across '+rows.length+' applications':'Save all answers'}{count?' ('+count+')':''}
      </button>
      {conflict?<small role="alert">Different responses for “{conflict}”. Resolve them before saving together.</small>:
        !count&&plan.count>0?<small role="status">All filled answers saved.</small>:
        <small>{batch?'Saves filled answers and suggestions to the shared workspace. Review them first.':'Saves filled answers, including suggestions, to the shared workspace.'}</small>}
    </div>
    {problem&&<p role="alert">{problem}</p>}
  </div>
}

export function SavedAnswers({forms,disabled}:any){
  const [search,filter]=useState('')
  const [pending,confirm]=useState('')
  const [error,warn]=useState('')
  const items=Array.from(forms.saved.values()) as any[]
  const [draft,setDraft]=useState<any>(null)
  const [notice,tell]=useState('')
  const [saving,setSaving]=useState(false)
  const locked=disabled||saving
  const manual=(item:any)=>item.id.startsWith('draft:')
  function edit(item:any){
    warn('');tell('');confirm('')
    setDraft(item)
  }
  async function saveDraft(){
    const label=draft.label.trim(),value=draft.value.trim()
    const key=(v:string)=>v.trim().replace(/\s+/g,' ').toLowerCase()
    if(!label||!value)return warn('Enter both a question and an answer.')
    if(items.some(item=>manual(item)&&item.id!==draft.id&&key(item.label)===key(label)))
      return warn('That question is already in the bank. Edit its draft instead.')
    if(draft.id&&forms.saved.get(draft.id)?.savedAt!==draft.savedAt)
      return warn('This draft changed. Reopen the latest version before editing.')
    const id=draft.id||'draft:'+crypto.randomUUID()
    const entry={id,label,value,savedAt:new Date().toISOString()}
    setSaving(true);warn('')
    try{
      if(!await forms.persist({changes:new Map([[id,entry]]),conflicts:[],manual:true}))
        return warn('Couldn’t save the draft. Check your connection and try again.')
      setDraft(null);filter('');tell('Draft saved to Answer Bank.')
    }catch{warn('Couldn’t save the draft. Your text is still here.')}
    finally{setSaving(false)}
  }
  const matches=items.filter(r=>[r.label,r.value,r.company,r.title].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a,b)=>b.savedAt.localeCompare(a.savedAt))
  async function remove(id){
    warn('')
    if(await forms.forget(id))confirm('')
    else warn('Couldn’t remove this answer. Check your connection and workspace status.')
  }
  return <details className={c.saved}>
    <summary>{items.length?'Saved answers ('+items.length+') · Answer Bank':'Answer Bank'}</summary>
    <p>Both workspace members can see these answers. Edit an answer on a form and save it again to update it. Forgetting stops future use and leaves open forms unchanged.</p>
    <p>Bank drafts are shared for reference only. They never fill forms automatically. Leave sensitive details out.</p>
    {draft?<div className={c.panel}>
      <label>Bank question<textarea rows={2} maxLength={1000} disabled={locked} value={draft.label} onChange={e=>setDraft({...draft,label:e.target.value})}/></label>
      <label>Draft answer<textarea rows={7} maxLength={15000} disabled={locked} value={draft.value} onChange={e=>setDraft({...draft,value:e.target.value})}/></label>
      <div className={c.bar}>
        <button type="button" className={s.btn} disabled={locked} onClick={saveDraft}>Save draft to bank</button>
        <button type="button" className={s.link} disabled={locked} onClick={()=>edit(null)}>Cancel</button>
      </div>
    </div>:<button type="button" className={s.btn} disabled={locked} onClick={()=>edit({label:'',value:''})}>Add answer</button>}
    {notice&&<p role="status">{notice}</p>}
    <input type="search" value={search} placeholder="Find a question, answer or company" aria-label="Search saved answers" onChange={e=>filter(e.target.value)}/>
    <div className={c.list}>
      {!matches.length&&<p>No matching answers.</p>}
      {matches.map(item=><div key={item.id} className={c.history}>
        <div className={c.bar}>
          <small>{manual(item)?'Draft · Reference only':item.company?item.company+' · '+item.title:'Reusable'} · {new Date(item.savedAt).toLocaleDateString()}</small>
          {manual(item)&&<button type="button" className={s.link} disabled={locked||!!draft} onClick={()=>edit(item)}>Edit draft</button>}
          {item.id===pending?<div className={c.bar}>
            <button type="button" className={s.link} disabled={disabled} onClick={()=>confirm('')}>Cancel</button>
            <button type="button" className={s.btn} disabled={disabled} onClick={()=>remove(item.id)}>Confirm removal</button>
          </div>:<button type="button" className={s.link} disabled={locked||!!draft} onClick={()=>{tell('');confirm(item.id)}}>Forget</button>}
        </div>
        <b>{item.label}</b><div>{item.value}</div>
      </div>)}
    </div>
    {error&&<p role="alert">{error}</p>}
  </details>
}
