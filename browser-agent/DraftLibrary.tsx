import ApproveDraft from './ApproveDraft'
import {useRef,useState} from 'react'
import s from './DraftLibrary.module.css'

function download(d:any){
 const url=URL.createObjectURL(new Blob([d.bytes],{type:'application/pdf'}))
 const link=document.createElement('a')
 link.download=d.name
 link.href=url
 link.click()
 setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function DocumentView({item}:{item:any}){
 const {materials:m,answers,documents,review,resume,coverLetter,sources}=item
 return <article className={s.item}>
   <small>Private draft · {item.id.slice(0,10)}</small>
   <h3>{m.company}</h3>
   <p>{m.title} {m.reqId&&' · '+m.reqId}</p>
   <p>Saved separately from the employer. Check the current posting and form before reusing any entries.</p>
   <div className={s.bar}>{documents.map((d:any)=><button key={d.kind} onClick={()=>download(d)}>
    {d.kind==='resume'?'Download résumé':'Download cover letter'} · PDF</button>)}</div>
   {resume&&<details><summary>Résumé</summary><pre>{resume}</pre></details>}
   {coverLetter&&<details><summary>Cover letter</summary><pre>{coverLetter}</pre></details>}
   {answers.length>0&&<details open><summary>Saved form entries ({answers.length})</summary>
    <dl>{answers.map((a:any,i:number)=><div key={i}><dt>{a.label}</dt><dd>{a.value||'Blank'}</dd></div>)}</dl>
   </details>}
   {sources.length>0&&<details><summary>Research sources</summary>{sources.map((r:any,i:number)=><p key={i}><a rel="noreferrer" href={r.url} target="_blank">{new URL(r.url).hostname} · {r.checkedOn}</a><br/>{r.note}</p>)}</details>}
   {review&&<details><summary>Earlier portal review · historical copy</summary><pre>{review}</pre></details>}
 </article>
}
export default function DraftLibrary({access,jobs,disabled}:any){
 const [visible,show]=useState(false),[rows,list]=useState<any[]>([]),[offset,page]=useState(0)
 const [item,open]=useState<any>(null),[message,say]=useState(''),[busy,working]=useState(false)
 const [job,choose]=useState(''),locked=useRef(false)
 const eligible=jobs.filter((j:any)=>j.url&&j.description?.trim().length>=180&&j.descriptionKind!=='summary'&&
  !j.appliedAt&&!j.dispatch&&!j.attemptIds?.length&&!/applied|interview|rejected|submitted|offer/i.test(j.status))
 const run=async(action:string,arg:any)=>{
  if(locked.current||disabled)return
  locked.current=true
  working(true);open(null);show(true)
  say(action==='prepare'?'Researching and writing. Keep this view open while Ascend reviews and saves the draft.':'Loading private drafts…')
  try{
   if(action==='list'){list(await access('list',arg));page(arg)}
   if(action==='open')open(await access('open',arg))
   if(action==='prepare'){
    const {id}=await access('prepare',arg)
    choose('');list(await access('list',0));page(0)
    open(await access('open',id))
   }
   say('')
  }catch{say(action==='prepare'?'Preparation interrupted. Refresh saved versions and check AI usage before trying again.':'Could not verify these drafts. Refresh or sign in again.')}
  finally{working(false);locked.current=false}
 }
 const off=busy||disabled
 return <section className={s.box} aria-label="Private application drafts">
  <div className={s.bar}><strong>Private application drafts</strong>
   <button disabled={off} aria-expanded={visible} onClick={()=>visible?(show(false),list([]),open(null),choose('')):run('list',0)}>{visible?'Close drafts':'Open saved drafts'}</button>
  </div>
  {visible&&<>
   <p>Only you can open these saved versions. Opening a draft doesn’t visit an employer website or send an application.</p>
   <div role="status">{message}</div>
   {item?<><button disabled={off} onClick={()=>open(null)}>Back to versions</button><DocumentView item={item}/><ApproveDraft key={item.id} item={item} access={access} onBusy={working} disabled={off}/></>:<>
    {rows.map(r=><button className={s.row} key={r.version_id} disabled={off} onClick={()=>run('open',r.version_id)}>
     <strong>{r.company} · {r.title}</strong>
     <span>{r.req_id} · {new Date(r.created_at).toLocaleString()} · {r.version_id.slice(0,10)}</span>
    </button>)}
    {!message&&!rows.length&&<p>No versions on this page.</p>}
    <div className={s.bar}>
    {offset>0&&<button disabled={off} onClick={()=>run('list',offset-50)}>Newer</button>}
    {rows.length===50&&<button disabled={off} onClick={()=>run('list',offset+50)}>Older</button>}
    <button disabled={off} onClick={()=>run('list',0)}>Refresh versions</button></div>
    {eligible.length>0&&<details><summary>Prepare a new résumé and letter</summary>
     <p>Uses public company research, your saved profile and the selected posting. Astra High writing, independent reviews and fact checks use paid AI. The result saves privately.</p>
     <select disabled={off} aria-label="Choose a posting" value={job} onChange={e=>choose(e.target.value)}>
      <option value="">Choose a posting</option>{eligible.map((j:any)=><option key={j.id} value={j.id}>{j.company} · {j.title}</option>)}
     </select>
     <button disabled={off||!job} onClick={()=>run('prepare',job)}>Prepare and save · Paid AI</button>
    </details>}
   </>}
  </>}
 </section>
}
