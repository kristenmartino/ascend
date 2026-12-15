import {useState} from 'react'
import {collectAnswers} from './answer-memory.mjs'
import c from './ReviewTools.module.css'
import s from './Workspace.module.css'

export function SaveAnswers({rows,forms,disabled,batch=false}:any){
  const [notice,tell]=useState('')
  const [problem,warn]=useState('')
  const plan=collectAnswers(rows,forms.saved)
  const count=plan.changes.size
  async function persist(){
    tell('');warn('')
    try{
      if(await forms.persist(plan))tell(count===1?'1 answer saved.':count+' answers saved.')
      else warn('Couldn’t save. Your entries are still here. Check the workspace message.')
    }catch(e){warn(e.message)}
  }
  const conflict=plan.conflicts[0]
  return <div className={c.save}>
    <div className={c.bar}>
      <button type="button" className={s.btn} disabled={!count||!!conflict||disabled} onClick={persist}>
        {batch?'Save answers across '+rows.length+' applications':'Save all answers'}{count?' ('+count+')':''}
      </button>
      {conflict?<small role="alert">Different responses for “{conflict}”. Resolve them before saving together.</small>:
        !count&&plan.count>0?<small role="status">{notice||'All filled answers saved.'}</small>:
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
  if(!items.length)return null
  const matches=items.filter(r=>[r.label,r.value,r.company,r.title].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a,b)=>b.savedAt.localeCompare(a.savedAt))
  async function remove(id){
    warn('')
    if(await forms.forget(id))confirm('')
    else warn('Couldn’t remove this answer. Check your connection and workspace status.')
  }
  return <details className={c.saved}>
    <summary>Saved answers ({items.length})</summary>
    <p>Both workspace members can see these answers. Edit an answer on a form and save it again to update it. Forgetting stops future use and leaves open forms unchanged.</p>
    <input type="search" value={search} placeholder="Find a question, answer or company" aria-label="Search saved answers" onChange={e=>filter(e.target.value)}/>
    <div className={c.list}>
      {!matches.length&&<p>No matching answers.</p>}
      {matches.map(item=><div key={item.id} className={c.history}>
        <div className={c.bar}>
          <small>{item.company?item.company+' · '+item.title:'Reusable'} · {new Date(item.savedAt).toLocaleDateString()}</small>
          {item.id===pending?<div className={c.bar}>
            <button type="button" className={s.link} disabled={disabled} onClick={()=>confirm('')}>Cancel</button>
            <button type="button" className={s.btn} disabled={disabled} onClick={()=>remove(item.id)}>Confirm removal</button>
          </div>:<button type="button" className={s.link} disabled={disabled} onClick={()=>confirm(item.id)}>Forget</button>}
        </div>
        <b>{item.label}</b><div>{item.value}</div>
      </div>)}
    </div>
    {error&&<p role="alert">{error}</p>}
  </details>
}
