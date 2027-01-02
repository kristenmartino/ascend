import {useEffect,useMemo,useRef,useState} from 'react'
import {previewPostings,recoverPostings,recoveryLimit,recoveryRows} from './posting-recovery.mjs'
import q from './DailyQueue.module.css'
import s from './Workspace.module.css'

export default function PostingRecovery({data,actor,busy,readPosting,save}:any){
  const rows=useMemo(()=>recoveryRows(data),[data])
  const [ids,pick]=useState<string[]>([])
  const [batch,setBatch]=useState<any>(null)
  const [loading,wait]=useState(false)
  const [note,tell]=useState('')
  const current=useRef<AbortController|null>(null)
  const saving=useRef(false)
  useEffect(()=>{
    pick([]);setBatch(null)
    return ()=>{current.current?.abort()}
  },[data])
  if(!readPosting||!save)return null
  if(!rows.length)return note?<p role="status" className={q.setup}>{note}</p>:null
  const preview=batch?.data===data?batch.rows:null
  const list=preview||rows
  const choices=list.filter(row=>!row.issue).map(row=>row.job.id)
  const disabled=busy||loading
  async function check(){
    if(current.current||disabled)return
    const controller=new AbortController()
    current.current=controller;wait(true);tell('')
    try{
      const results=await previewPostings(data,ids,readPosting,controller.signal)
      if(!controller.signal.aborted){setBatch({data,rows:results});pick([])}
    }catch{tell(controller.signal.aborted?'Check cancelled. Nothing saved.':'Review your selection and check again.')}
    finally{current.current=null;wait(false)}
  }
  async function commit(){
    if(saving.current||disabled||!preview)return
    saving.current=true
    try{
      const next=recoverPostings(data,preview,ids,actor)
      if(await save(next))tell('Saved '+ids.length+' full postings. Review existing drafts against the new details.')
      else tell('Could not confirm the save. Refresh and check the roles.')
    }catch{tell('The roles or postings changed. Check again before saving.')}
    finally{saving.current=false}
  }
  return <details className={q.setup}>
    <summary>Recover full postings · {rows.length} incomplete</summary>
    <p>Check up to {recoveryLimit} public posting links. Preview the text before saving. Existing drafts stay unchanged. No applications are sent.</p>
    <div className={q.line}>
      <button type="button" className={s.link} disabled={disabled||!choices.length}
        onClick={()=>pick(ids.length?[]:choices.slice(0,recoveryLimit))}>{ids.length?'Clear selection':'Select '+Math.min(choices.length,recoveryLimit)+' available'}</button>
      {loading?<button type="button" className={s.btn} onClick={()=>current.current?.abort()}>Cancel check</button>:
        <button type="button" className={s.btn} disabled={disabled||!ids.length} onClick={preview?commit:check}>
          {preview?'Save selected postings':'Preview full postings'} ({ids.length})
        </button>}
      {preview&&<button type="button" className={s.link} disabled={disabled} onClick={()=>{setBatch(null);pick([]);tell('')}}>Back to roles</button>}
    </div>
    <div className={q.options}>{list.map(({job,issue,result})=><div key={job.id}>
      <label><input type="checkbox" checked={ids.includes(job.id)} disabled={disabled||!!issue||(!ids.includes(job.id)&&ids.length>=recoveryLimit)}
        onChange={e=>pick(e.target.checked?[...ids,job.id]:ids.filter(id=>id!==job.id))}/>
        <span>{job.company} · {job.title}<small>{issue||job.status+' · '+(result?'Verified match':job.description?'Summary or short text':'Missing description')}</small></span>
      </label>
      {result&&<details style={{padding:'0 12px 12px 40px'}}>
        <summary>Read posting · {new URL(result.url).hostname}</summary>
        <p style={{whiteSpace:'pre-wrap'}}>{result.description}</p>
      </details>}
    </div>)}</div>
    <p role="status">{loading?'Checking public postings…':note||(preview?choices.length+' matched. Select the postings to save.':'')}</p>
  </details>
}
