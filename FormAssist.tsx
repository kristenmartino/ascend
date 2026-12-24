import {prepareSaved} from './draft-review.mjs'
import {draftAnswers} from './answer-drafts.mjs'
import {reusableKey,reuseAnswers,screenTime} from './screening.mjs'
import {answerIndex,restoreAnswers,withAnswers,sessionPreference,recheckValues,sponsorConflict} from './answer-memory.mjs'
import {useState,useRef,useEffect,useMemo} from 'react'
import {planForm,fieldNames,handoff,validCheck,assistedFillTask} from './assist.mjs'
import s from './Workspace.module.css'
import q from './DailyQueue.module.css'

// No account tokens, contact data, private answers or PDFs in the handoff.
export function FormAssist({job,route,check,inspect,disabled,running,eligible=false,approved=false}:any){
  const [copyState,setCopy]=useState('')
  if(!route)return null
  const needs=check?.needs||[]
  const ok=validCheck(check)
  const canScan=route.scan&&inspect&&job.versions?.at(-1)?.number
  async function copy(fill=false){
    try{
      await navigator.clipboard.writeText(fill?assistedFillTask(job,route):handoff(job,route,needs))
      setCopy(fill?'Instructions copied. Paste them into your browser assistant and keep Ascend open.':'Review task copied. Paste it into your browser assistant.')
    }
    catch{setCopy('Clipboard unavailable. Use the employer link instead.')}
  }
  return <div className={q.assist}>
    {ok&&<div className={q.mapped}><b>{check.ai?'On-device AI checked the form':'Matched public form'}</b>
      <p>{check.keys.map(k=>fieldNames[k]).join(' · ')}</p>
      <p>{eligible?'Select this job to include it in your approval. ':''}Ascend checks the same fields again before sending.</p>
    </div>}
    {!ok&&needs.length>0&&<p>Needed on site · {needs.join(' · ')}</p>}
    {check?.reason&&route.label==='Review consent'&&<p>{route.text}</p>}
    <div className={q.actions}>
      {canScan&&<button type="button" className={s.btn} disabled={disabled} onClick={inspect}>{running?'Checking…':check?'Recheck form':'Check form'}</button>}
      <a className={s.link} target="_blank" rel="noopener noreferrer" href={route.url}>Open {route.provider==='jobvite'?'Jobvite form':new URL(route.url).hostname.replace(/^www\./,'')} ↗</a>
      {!ok&&<button type="button" className={s.link} disabled={disabled} onClick={()=>copy()}>Copy review task</button>}
    </div>
    {approved&&!ok&&<div className={q.fill}>
      <b>Continue with a browser assistant</b>
      <p>Paste these instructions into Dot or another browser assistant. It will be asked to wait for confirmation before entering contact details or attaching files, and stop before submission.</p>
      <button type="button" className={s.btn} disabled={disabled} onClick={()=>copy(true)}>Copy fill instructions</button>
    </div>}
    {copyState&&<p role="status">{copyState}</p>}
        {!approved&&!ok&&!copyState&&<p className={q.hint}>{job.status==='Approved'?'Open Apply for browser filling instructions.':'For help filling this form, choose Edit → Approve only, then open Apply.'}</p>}
  </div>
}
export function useFormChecks(data,checkForm,profile:any=null,save=null){
  const saved=useMemo(()=>answerIndex(data),[data.answerBook])
  const [reviewed,setReviewed]=useState(new Map<string,string>())
  const ambiguous=(data.answerBook?.length||0)!==saved.size
  const approvedBook=useMemo(()=>{
    const result=new Map()
    if(!ambiguous)for(const [id,entry] of saved as Map<string,any>){
      if(reviewed.get(id)===JSON.stringify(entry)&&sessionPreference(entry)&&
        !(id.startsWith('common:sponsor')&&sponsorConflict(saved)))result.set(id,entry)
    }
    return result
  },[saved,reviewed,ambiguous])
  function enable(entries){
    setReviewed(old=>{
      const next=new Map(old)
      for(const entry of entries)if(sessionPreference(entry))next.set(entry.id,JSON.stringify(entry))
      return next
    })
  }
  useEffect(()=>{
    if(!approvedBook.size)return
    setReports(previous=>{
      const next={...previous}
      for(const job of data.jobs){
        const id=key(job)
        if(next[id]?.screen)next[id]=restoreAnswers(job,next[id],approvedBook)
      }
      return next
    })
  },[approvedBook])
  async function persist(plan){
    if(ambiguous||!save||!plan.changes.size)return false
    const ok=await save(withAnswers(data,plan))
    if(ok&&!plan.manual){
      rememberInTab({})
      enable(plan.changes.values())
    }
    return ok
  }
  async function forget(id){
    if(ambiguous||!save||!saved.has(id))return false
    const ok=await save({...data,answerBook:data.answerBook.filter(item=>item.id!==id)})
    if(ok){
      setReviewed(old=>{const next=new Map(old);next.delete(id);return next})
      if(!id.startsWith('draft:'))rememberInTab({})
    }
    return ok
  }
  const [bank,rememberInTab]=useState<any>({})
  const [reports,setReports]=useState<any>({})
  // Saving new materials invalidates form proof. A fresh check of this
  // same form can keep in-progress answers without restoring confirmation.
  const recent=useRef(new Map<string,any>())
  const scope=job=>JSON.stringify([job.id,job.url,job.title,job.company,job.reqId,job.country,job.location])
  const [reading,setReading]=useState('')
  const active=useRef<AbortController|null>(null)
  const [,refresh]=useState(0)
  useEffect(()=>{
    if(!Object.keys(reports).length)return
    const timer=setInterval(()=>refresh(n=>n+1),15000)
    return ()=>clearInterval(timer)
  },[reports])
  useEffect(()=>{
    return ()=>active.current?.abort()
  },[data])
  function key(job){
    return JSON.stringify([scope(job),job.versions?.at(-1)?.number,job.dispatch?.id,job.updatedAt])
  }
  function report(job){
    const value=reports[key(job)]
    if(value?.screen)return Date.now()-value.at>screenTime?{...value,reason:'expired',confirmed:false}:value
    return value&&!value.reason&&!validCheck(value)?{reason:'expired'}:value
  }
  async function inspect(jobs,onlyDrafts=false,source=profile){
    if(active.current||!checkForm)return
    const ctrl=new AbortController()
    active.current=ctrl
    try{
      for(const job of jobs){
        if(ctrl.signal.aborted)break
        setReading(job.id)
        let value
        try{
          const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(55000)])
          const info=onlyDrafts?report(job):await checkForm(job.id,job.versions.at(-1).number,signal)
          if(info?.screen){
            const previous=reports[key(job)]?.screen?reports[key(job)]:recent.current.get(scope(job))
            value=recheckValues(previous,info)
            if(!info.liveTitle&&!info.reason){
              value=restoreAnswers(job,value,approvedBook)
              value=await draftAnswers(job,value,source,(window as any).LanguageModel,signal).catch(()=>value)
              value=prepareSaved(job,value)
            }
          }else if(onlyDrafts)continue
          else value=await planForm(info,(window as any).LanguageModel,signal)
        }catch{value={reason:'unavailable'}}
        if(ctrl.signal.aborted)break
        update(job,value)
        if(value.reason==='stale')break
      }
    }finally{active.current=null;setReading('')}
  }
  function update(job,value){
    if(value?.screen&&!value.liveTitle&&!value.reason)recent.current.set(scope(job),value)
    setReports(old=>({...old,[key(job)]:value}))
  }
  function remember(field,value,job){
    const id=reusableKey(field,job)
    if(id)rememberInTab(old=>({...old,[id]:value}))
  }
  function reuse(job){
    const old=report(job)
    if(old?.screen){
      const next=reuseAnswers(old,bank,job).report
      const origins={...old.origins}
      next.answers.forEach((v,i)=>{if(v&&!old.answers[i])origins[i]='Reused at your request'})
      update(job,{...next,origins,confirmed:false})
    }
  }
  return {report,reading,profile,saved,ambiguous,approvedBook,enable,persist,forget,inspect:checkForm?inspect:null,cancel:()=>active.current?.abort(),bank,remember,update,reuse}
}
