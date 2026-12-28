import {useEffect,useRef,useState} from 'react'
import {useHosted,useModels} from '../routing/ModelContext'
import {publicPosting,capturePosting} from '../posting.mjs'
import {researchFor} from './automatic-research.mjs'
import {planReviewMessage} from './application-plan.mjs'
import {hostedStrategy} from './hosted-strategy.mjs'
import s from './Quality.module.css'

export default function StrategyPreview({profile,readPosting,disabled,visible}:any){
 const {automatic}=useHosted()
 const models=useModels()
 const [input,edit]=useState('')
 const [results,set]=useState<any[]>([])
 const [note,status]=useState('')
 const [busy,wait]=useState(false)
 const running=useRef<AbortController|null>(null)
 const used=useRef(new Set<string>())
 useEffect(()=>()=>{running.current?.abort()},[profile,models])
 async function start(){
   if(!automatic||!models||running.current||disabled||!profile)return
   const links=input.trim().split(/\s+/).map(url=>publicPosting(url)?.url)
   if(!input.trim()||links.length>5||links.some(url=>!url)||new Set(links).size!==links.length)
     return status('Use one to five different supported public posting links.')
   if(links.some(url=>used.current.has(url)))return status('A link already ran in this preview. Check the previous outcome and charges first.')
   const controller=new AbortController()
   const {signal}=controller
   running.current=controller
   wait(true)
   try{
     const openings=new Set<string>()
     for(const [i,url] of links.entries()){
       signal.throwIfAborted()
       const step=(text:string)=>status('Job '+(i+1)+' of '+links.length+' · '+text)
       step('Checking the job and company…')
       const live=await readPosting(url,signal)
       signal.throwIfAborted()
       if(!live?.company||!live.title||publicPosting(live.url)?.url!==url||
         live.validThrough&&Date.parse(live.validThrough)<Date.now())throw Error('Expired or unmatched posting.')
       const job=capturePosting({company:live.company,title:live.title,url,reqId:live.reqId||'',description:'',descriptionKind:'empty'},live)
       const research=await researchFor(job,readPosting,signal,{retrieved:live})
       signal.throwIfAborted()
       used.current.add(url)
       const stages:string[]=[]
       const result={company:job.company,title:job.title,url,research,checkedAt:live.checkedAt}
       try{
         const draft=await hostedStrategy({profile,job,research,models,signal,openings,status:step,onStage:(stage:string)=>stages.push(stage)})
         signal.throwIfAborted()
         set(rows=>[...rows,{...result,draft}])
       }catch(e:any){
         if(signal.aborted)throw e
         const review=planReviewMessage(e)
         const issue=review||(e?.code==='HOSTED_SIZE'?'Request too large.':'Check the hosted usage notice before another request.')
         set(rows=>[...rows,{...result,issue,stages}])
         // Do not repeat a metered failure or run another job after an unknown charge.
         if(review)continue
         throw e
       }
     }
     status('Preview finished. Review each outcome below. Nothing was saved or submitted.')
   }catch{
     status(signal.aborted?'Stopped. Check usage before restarting.':'Stopped. Check the listing, prior results and usage before another run.')
   }finally{running.current=null;wait(false)}
 }
 return <div hidden={!visible}><details className={s.panel}>
   <summary>Compare tailored drafts</summary>
   <p>Paste up to five public job links. Ascend checks each posting and looks for a company source. If none matches, it uses the posting alone.</p>
   <p>Astra High writes and revises both documents. With critique and factual review, a job normally uses four paid requests. A copied résumé summary or a flagged letter can receive one targeted correction per job, followed by a fresh review of both documents. Each job uses at most six paid requests. OpenAI receives job text, a research note when available, writing preferences, relevant skills and up to twelve career examples with scope limits. Ascend adds contact details and your career timeline locally. The résumé targets two pages and keeps each position with its dates.</p>
   <label>Public job links<textarea rows={5} value={input} onChange={e=>edit(e.target.value)} disabled={busy}/></label>
   {!profile&&<p>Connect a career profile to prepare drafts.</p>}
   {!automatic&&<p>Enable hosted drafting to use this preview.</p>}
   <div className={s.actions}>{busy?<button onClick={()=>running.current?.abort()}>Stop comparison</button>:
     <button disabled={disabled||!profile||!input.trim()||!automatic} onClick={start}>Generate paid previews</button>}</div>
   <p role="status">{note}</p>
   <small>Private to this tab. Copy any drafts you want to keep before refreshing or signing out. This preview does not save, approve or submit applications.</small>
   {results.map(({company,title,research,draft,issue,stages,url})=><article className={s.priority} key={url}>
    <h3>{company} · {title}</h3>
    <a href={url} target="_blank" rel="noreferrer">Job posting</a>
    {research.reference?<p><a href={research.reference.url} target="_blank" rel="noreferrer">Company source</a> · {research.reference.checkedOn}<br/>{research.reference.note}</p>:<p>{research.message}</p>}
    {issue?<p role="alert">{issue} {stages.length>0&&"Completed steps · "+stages.join(" · ")}</p>:<>
      <p>{draft.foundation} · {draft.log.map((x:any)=>x.stage+' '+x.effort).join(' · ')}</p>
      <p>{draft.strategy.caseForInterview}</p>
      <p>{draft.strategy.researchEffect}</p>
      <p>Check before use · {draft.strategy.gap}</p>
      <details><summary>Cover letter</summary><pre>{draft.coverLetter}</pre></details>
      <details><summary>Résumé</summary><pre>{draft.resume}</pre>
       <button type="button" onClick={async()=>{
         try{
           const {makePdf}=await import('../application-pdf.mjs')
           const bytes=await makePdf({resume:draft.resume,first:draft.resume.split('\n')[0],last:'',company})
           const href=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/pdf'}))
           const link=document.createElement('a')
           link.href=href
           link.download='Resume_'+company.replace(/[^a-z0-9]+/gi,'_')+'_preview.pdf'
           link.click()
           setTimeout(()=>URL.revokeObjectURL(href),30000)
         }catch{status('Could not create the résumé PDF. Check the text and length.')}
       }}>Download résumé preview PDF</button>
      </details>
    </>}
   </article>)}
   {!!results.length&&<details><summary>Copy comparison data</summary>
    <label>Private comparison JSON<textarea readOnly rows={6} value={JSON.stringify(results)} onFocus={e=>e.target.select()}/></label>
   </details>}
 </details></div>
}
