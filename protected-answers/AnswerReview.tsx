import {useState,useRef} from 'react'
import s from './AnswerReview.module.css'

export type Choice={label:string,value:string,group:string,saved:boolean,blocked:boolean,token:string|null}
type Diff={token:string,changes:{label:string,before:string|null,after:string|null}[]}

type Props={
  choices:Choice[], savedOnly:boolean, execute:(input:object)=>Promise<unknown>
}

// The host must unmount on logout, lost access or a change of role.
// Each fresh read issues new tickets, including after a successful change.
export default function AnswerReview(props:Props){
  return <Editor key={JSON.stringify([props.savedOnly,props.choices.map(c=>[c.group,c.token])])} {...props}/>
}

function Editor({choices,savedOnly,execute}:Props){
  const locked=useRef(false)
  const [busy,setBusy]=useState(false)
  const [done,finish]=useState(false)
  const [search,filter]=useState('')
  const [selected,select]=useState<Record<string,string>>({})
  const [preview,show]=useState<Diff|null>(null)
  const [editing,edit]=useState('')
  const [failed,fail]=useState(false)
  const groups=Array.from(new Set(choices.map(c=>c.group)))
  const rows=groups.map(group=>choices.filter(c=>c.group===group))
    .filter(row=>(!savedOnly||row.some(c=>c.saved))&&row.some(c=>
      (c.label+' '+c.value).toLowerCase().includes(search.trim().toLowerCase())))
  const tokens=Object.values(selected)
  async function request(input:{op:string,token?:string,tokens?:string[],forget?:boolean}){
    if(locked.current)return
    locked.current=true
    setBusy(true)
    try{
      const result=await execute(input)
      if(input.op==='cancelAnswers'){
        if((result as {cancelled?:boolean})?.cancelled!==true)throw Error()
        show(null)
        select({})
      }else if(preview){
        if((result as {saved?:boolean})?.saved!==true)throw Error()
        finish(true)
      }else{
        const diff=result as Diff
        if(!diff?.token||!Array.isArray(diff.changes)||!diff.changes.length)throw Error()
        show(diff)
      }
    }catch{fail(true)}
    finally{locked.current=false;setBusy(false)}
  }
  const review=(tokens:string[],forget=false)=>request({op:'previewAnswers',tokens,forget})
  const save=()=>request({op:'confirmAnswers',token:preview.token})
  if(done)return <p role="status">Changes saved. Reopen saved answers to review them.</p>
  if(failed)return <p role="alert">Review unavailable or expired. Reopen saved answers to check the current values.</p>
  return <section data-testid="answers">
    <h3>{preview?'Review changes':savedOnly?'Saved answers':'Review answers'}</h3>
    <p>Only you can see these preferences. They apply to this role and question only. Confirm each form separately.</p>
    {preview?<div aria-live="polite">
      {preview.changes.map(({label,before,after},i)=><section key={i}>
        <h3>{label}</h3>
        <small>Currently saved</small><p className={s.text}>{before??'No saved answer'}</p>
        <small>After saving</small><p className={s.text}>{after??'Forgotten'}</p>
      </section>)}
      <p>Past submissions stay unchanged. Forgetting removes the preference. You can save an eligible answer again from Review answers.</p>
      <div className={s.actions}>
        <button type="button" className={s.primary} data-action="confirm-answers" disabled={busy} onClick={save}>
          {preview.changes[0].after===null?'Confirm removal':'Save changes'}</button>
        <button type="button" disabled={busy} data-action="cancel-answers" onClick={()=>request({op:'cancelAnswers',token:preview.token})}>Back to answers</button>
      </div>
    </div>:<>
      <p>Only independently reviewed wording is available. Common facts and U.S. work eligibility require separate review here.</p>
      <label>Find a question or answer
        <input type="search" value={search} onChange={e=>filter(e.target.value)} disabled={busy}
          style={{display:'block',width:'100%',padding:10,marginTop:8}}/>
      </label>
      {!rows.length&&<p role="status">{search?'No matching answers.':savedOnly?'No saved answers. Choose Review answers to see eligible options.':'No eligible answers for this role.'}</p>}
      {rows.map(row=>{
        const {group,label,blocked}=row[0]
        const current=row.find(c=>c.saved)
        const alternatives=row.filter(c=>!c.saved)
        return <section key={group}>
          <h3>{label}</h3>
          {blocked?<p className={s.warning}>Existing record unavailable. Independent review required.</p>:<>
            {current&&<>
              <span className={s.scope}>Saved · This role only</span>
              <p className={s.text}>{current.value}</p>
              <div className={s.actions}>
                <button type="button" disabled={busy} data-action="edit-answer" onClick={()=>{
                  if(editing)select(old=>{const next={...old};delete next[editing];return next})
                  edit(editing===group?'':group)
                }}>
                  {editing===group?'Close edit':'Edit answer'}</button>
                <button type="button" disabled={busy||!!tokens.length} data-action="forget-answer" onClick={()=>review([current.token],true)}>Forget</button>
              </div>
            </>}
            {(!current||editing===group)&&<>
              {!alternatives.length&&<p>No reviewed replacement yet. You can forget this answer to stop reuse.</p>}
              {alternatives.map(({token,value})=><label key={token} style={{display:'block',marginBlock:12}}>
                <input type="checkbox" disabled={busy} checked={selected[group]===token}
                  onChange={()=>select(old=>{
                    const next={...old}
                    if(next[group]===token)delete next[group]
                    else next[group]=token
                    return next
                  })}/> {value}
              </label>)}
            </>}
          </>}
        </section>
      })}
      {!!tokens.length&&<div className={s.actions}>
        <button type="button" className={s.primary} data-action="save-answer" disabled={busy} onClick={()=>review(tokens)}>Preview changes ({tokens.length})</button>
        <button type="button" disabled={busy} onClick={()=>select({})}>Clear selection</button>
      </div>}
    </>}
  </section>
}
