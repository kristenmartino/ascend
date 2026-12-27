import {readLetter} from './letter-file.mjs'
import {useState} from 'react'
import {defaultDirections,guideFor,updateLetters,voice} from './letter-guide.mjs'
import s from './Quality.module.css'

export default function LetterLibrary({profile,job,family,disabled,save}:any){
  const book=profile.library?.letters||{directions:defaultDirections,examples:[]}
  const [directions,setDirections]=useState(book.directions)
  const [entry,setEntry]=useState<any>(null)
  const [reading,read]=useState(false)
  const [error,warn]=useState('')
  const [message,tell]=useState('')
  const busy=disabled||reading
  const guide=guideFor(profile,family)
  const blank=()=>({id:crypto.randomUUID(),title:'',family,star:true,body:''})
  const patch=delta=>setEntry({...entry,...delta})
  async function change(patch,notice){
    warn('');tell('')
    try{
      const next=updateLetters(profile,{...book,...patch})
      if(await save(next)){tell(notice);return true}
      warn('The change was not confirmed. Check your profile before trying again.')
    }catch(e){warn(e.message)}
    return false
  }
  async function store(row){
    const item={...row,title:row.title.trim(),body:row.body.trim()}
    const rest=book.examples.filter(x=>x.id!==item.id)
    if(rest.some(x=>x.family===item.family&&x.body===item.body))return warn('This letter is already in this role family. Edit or star the saved copy.')
    if(await change({examples:[item,...rest]},'Letter saved.'))setEntry(null)
  }
  async function upload(file){
    if(!file)return
    read(true);warn('');tell('')
    try{setEntry({...blank(),body:await readLetter(file)})}
    catch(e){warn('Could not read this letter. Paste its text or choose a readable file up to 5 MB.')}
    finally{read(false)}
  }
  return <details className={s.panel}>
    <summary>Foundational cover letters · {book.examples.filter(x=>x.star).length} starred</summary>
    <p>Save examples in your private profile. The writer sees a description of your style. Your example text stays private. Remove old contact details before saving.</p>
    {guide.example&&<p><b>Style for this role · {guide.example.title}</b><br/>{guide.voice}</p>}
    <label>Standing cover letter instructions<textarea rows={5} maxLength={800} value={directions} disabled={busy}
      onChange={e=>setDirections(e.target.value)}/></label>
    <small>Full application AI uses these instructions, including in hosted review. Leave out private details. Quick drafts use a template.</small>
    <div className={s.actions}>
      <button type="button" disabled={busy||directions===defaultDirections} onClick={()=>setDirections(defaultDirections)}>Restore defaults</button>
      <button type="button" disabled={busy||directions===book.directions} onClick={async()=>{if(await change({directions:directions.trim()},'Instructions saved.'))setDirections(directions.trim())}}>Save instructions</button>
    </div>
    {!entry?<><div className={s.actions}>
      <button type="button" disabled={busy} onClick={()=>{warn('');tell('');setEntry(blank())}}>Paste a letter</button>
      {!!job.coverLetter?.trim()&&<button type="button" disabled={busy} onClick={()=>store({...blank(),title:job.title.slice(0,100),body:job.coverLetter})}>Star this cover letter</button>}
    </div>
    <label>Upload a letter · DOCX, PDF, TXT or MD
      <input type="file" disabled={busy} accept=".docx,.pdf,.txt,.md" onChange={e=>{void upload(e.target.files?.[0]);e.target.value=''}}/>
    </label>{reading&&<small role="status">Reading text on this device…</small>}</>:
    <div className={s.priority}>
      <label>Letter title<input value={entry.title} disabled={busy} maxLength={100} placeholder="Warm product introduction" onChange={e=>patch({title:e.target.value})}/></label>
      <label>Use for<select value={entry.family} disabled={busy} onChange={e=>patch({family:e.target.value})}>
        <option value="">All roles</option>{profile.roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <label>Letter text<textarea rows={9} maxLength={12000} disabled={busy} value={entry.body} onChange={e=>patch({body:e.target.value})}/></label>
      {entry.body.trim().length>=40&&<small>{voice(entry.body)}</small>}
      <label className={s.option}><input type="checkbox" checked={entry.star} disabled={busy} onChange={e=>patch({star:e.target.checked})}/>Star as a writing example</label>
      <div className={s.actions}>
        <button type="button" disabled={busy} onClick={()=>{setEntry(null);warn('')}}>Cancel</button>
        <button type="button" disabled={busy} onClick={()=>store(entry)}>Save letter</button>
      </div>
    </div>}
    {error?<p role="alert">{error}</p>:message&&<small role="status">{message}</small>}
    {!!book.examples.length&&<small>The latest starred example for this role family takes priority over a star for all roles.</small>}
    {book.examples.map(x=><div key={x.id} className={s.priority}>
      <details><summary>{x.star?'★ ':''}{x.title} · {profile.roles.find(r=>r.id===x.family)?.name||'All roles'}</summary><pre>{x.body}</pre></details>
      <div className={s.actions}>
        <button type="button" disabled={busy||!!entry} onClick={()=>store({...x,star:!x.star})}>{x.star?'Unstar':'Star'}</button>
        <button type="button" disabled={busy||!!entry} onClick={()=>{warn('');tell('');setEntry(x)}}>Edit</button>
        <button type="button" disabled={busy||!!entry} onClick={()=>{if(window.confirm('Remove this example from your private profile?'))void change({examples:book.examples.filter(y=>y.id!==x.id)},'Letter removed.')}}>Remove</button>
      </div>
    </div>)}
  </details>
}
