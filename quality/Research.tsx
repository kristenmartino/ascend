import {useEffect,useRef,useState} from 'react'
import {suggestDetails} from './letter-guide.mjs'
import s from './Quality.module.css'

export default function Research({job,readPosting,research,update,automatic,chooseAuto}:any){
  const [options,show]=useState<any>()
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const pending=useRef<AbortController|null>(null)
  useEffect(()=>()=>pending.current?.abort(),[])
  async function lookup(){
    const request=pending.current=new AbortController()
    wait(true);fail('');show(null)
    try{
      const page=await readPosting(research.url,request.signal,'company-page')
      const notes=suggestDetails(page.blocks,job)
      if(!notes.length)throw Error()
      if(!request.signal.aborted)show({notes,checkedOn:page.checkedOn})
    }catch{
      if(!request.signal.aborted)fail('No usable detail found. Try another public page or enter the date and a detail you verified.')
    }finally{if(!request.signal.aborted)wait(false)}
  }
  return <details>
    <summary>Research {job.company} · {automatic?'Automatic':research.note?'Detail selected':'Posting only'}</summary>
    <label className={s.option}><input type="checkbox" checked={automatic} disabled={busy} onChange={e=>chooseAuto(e.target.checked)}/>Find a company detail automatically for this preview</label>
    {automatic?<p>Ascend checks the posting and looks for a matching company page. Review the result before starting AI review. Turn this off for a manual source or a posting-only preview.</p>:<>
    <p>Choose an official product page, customer story or announcement. Ascend reads that page once and compares it with the posting on this device. Check the company, date and context before selecting a detail.</p>
    <label>Public employer source<input type="url" value={research.url} disabled={busy} maxLength={1000}
      placeholder="https://…" onChange={e=>{show(null);fail('');update({url:e.target.value,checkedOn:'',note:''})}}/></label>
    {readPosting&&<button className={s.pick} type="button" disabled={busy||!research.url} onClick={lookup}>{busy?'Reading page…':'Find details for this job'}</button>}
    {error&&<p role="alert">{error}</p>}
    {options?.notes.map(text=><div className={s.priority} key={text}><p>{text}</p>
      <button className={s.pick} type="button" aria-pressed={research.note===text} onClick={()=>update({...research,note:text,checkedOn:options.checkedOn})}>Use this detail</button>
    </div>)}
    <label>Date checked<input type="date" value={research.checkedOn} onChange={e=>update({...research,checkedOn:e.target.value})}/></label>
    <label>Relevant employer detail<textarea rows={3} maxLength={500} value={research.note} onChange={e=>update({...research,note:e.target.value})}/></label>
    <small>Only the selected detail and date go to the AI writer. Without a source, keep company claims within the posting.</small>
    <button type="button" className={s.pick} disabled={busy} onClick={()=>{show(null);fail('');update({url:'',checkedOn:'',note:''})}}>Use posting only</button></>}
  </details>
}
