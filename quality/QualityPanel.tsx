import WritingReview from './WritingReview'
import {originalDraft,browserGenerator} from './original.mjs'
import {writingRules} from './application-story.mjs'
import {researchFor} from './automatic-research.mjs'
import Research from './Research'
import {coverageNote,repeatedProse} from './editorial.mjs'
import {localWorkshop} from './local-writer.mjs'
import {useEffect,useRef,useState} from 'react'
import {prepare,renderPackage} from './package.mjs'
import {useHosted,useModels} from '../routing/ModelContext'
import {selectModel} from '../routing/models.mjs'
import {onDevice,routedPackage} from './on-device.mjs'
import {styleOptions} from './library.mjs'
import {instructions} from './desktop.mjs'
import s from './Quality.module.css'

export default function QualityPanel({profile,job,readPosting,ids,family,focus,sample,status,courseChoices,localGenerate}:any){
  const [questions,change]=useState<any[]>([])
  const [library,load]=useState<any>({})
  const [styleCodes,selectStyle]=useState<string[]>(profile.library?.styles||[])
  const [reason,explain]=useState('')
  const [autoResearch,choose]=useState(!!readPosting&&!sample)
  const [research,note]=useState({url:'',checkedOn:'',note:''})
  const [error,fail]=useState('')
  const [preview,show]=useState<any>()
  const [busy,wait]=useState(false)
  const [stage,progress]=useState('')
  const [alternative,offer]=useState<any>()
  const offline=!sample&&typeof localGenerate==='function'
  const active=useRef<AbortController|null>(null)
  function cancel(){
    active.current?.abort()
    active.current=null
    progress('')
  }
  const models=useModels()
  const {automatic}=useHosted()
  const packageRoute=(persona:string)=>selectModel(models,{task:'package',persona,complex:questions.length>1}).route
  const writer=packageRoute('writer'),critic=packageRoute('critic'),auditor=packageRoute('audit')
  const hostedReview=!offline&&[writer,critic,auditor].every(route=>route.provider!=='browser')
  async function write(routed=false,context=preview?.ctx){
    if(active.current||!context||routed&&!hostedReview)return
    const controller=new AbortController()
    active.current=controller
    let step='Checking model availability'
    function report(message:string){
      step=message.replace(/…$/,'')
      progress(message)
    }
    fail('');offer(null);report(step+'…')
    try{
      const result=offline?await localWorkshop(context,localGenerate,controller.signal,report):
        routed?await routedPackage(context,models,controller.signal,report):
        await onDevice(context,(window as any).LanguageModel,controller.signal,report)
      if(!controller.signal.aborted)offer({...result,routed,auditLabel:auditor.label})
    }catch(error:any){
      if(controller.signal.aborted)return
      const reason=error?.code==='HOSTED_SIZE'?
        'This step needs '+error.bytes+' bytes and allows '+error.limit+'. Nothing was sent for this step. Try fewer examples or questions.':
        error?.code==='HOSTED_INPUT'?'The input failed validation before this step was sent.':
        'The selected models could not produce a checked package.'
      fail(step+' stopped. '+reason+' No application was saved.')
    }finally{if(active.current===controller)cancel()}
  }
  const revision=useRef(0)
  useEffect(()=>()=>{revision.current++;active.current?.abort()},[])
  function invalidate(){cancel();offer(null);show(null);fail('')}
  async function read(key:string,file?:File){
    const request=++revision.current
    invalidate()
    const next={...library,[key]:undefined}
    load(next)
    if(!file)return
    wait(true)
    try{
      if(file.size>2000000)throw Error()
      const data=JSON.parse(await file.text())
      if(request===revision.current)load({...next,[key]:data})
    }catch{if(request===revision.current)fail('Choose a readable Career Library JSON file under 2 MB.')}
    finally{if(request===revision.current)wait(false)}
  }
  async function generate(preferredId?:string,direct=false){
    if(direct&&(active.current||busy||!automatic||!hostedReview||sample))return
    invalidate()
    const controller=new AbortController()
    active.current=controller
    try{
      const useAuto=autoResearch&&readPosting&&!sample
      if(useAuto)progress('Checking the job and company…')
      const found=useAuto?await researchFor(job,readPosting,controller.signal):null
      if(controller.signal.aborted)return
      const source=useAuto?found?.reference:Object.values(research).some(Boolean)?{...research,company:job.company.trim()}:null
      const ctx=prepare({styleCodes,preferredId,reason,profile,job,family,focus,courseChoices,allowedIds:ids,questions,research:source,...library})
      if(direct){
        // Reuse the same review and cancellation path without starting a
        // preliminary browser writer. Only the explicit paid action enters here.
        if(controller.signal.aborted||active.current!==controller)return
        show({ctx,writingIssues:{},researchMessage:found?.message})
        active.current=null
        await write(true,ctx)
        return
      }
      let draft=null,notice='',writingIssues={}
      try{draft=renderPackage(ctx)}catch(e){notice=e.message}
      if(draft){
        const generate=offline?localGenerate:status==='available'?browserGenerator((window as any).LanguageModel):undefined
        if(generate){
          const research=source?{reference:ctx.reference,message:found?.message||'Manually supplied source.'}:found
          const result=await originalDraft(ctx.profile,ctx.role,ctx.plan,research,{generate,signal:controller.signal,
            preferredId,focus,style:ctx.style.length?ctx.style:undefined,status:progress})
          if(controller.signal.aborted)return
          draft={...draft,resume:result.resume,coverLetter:result.coverLetter,letterIds:result.trace.letter[0]||[]}
          writingIssues={summaryIssue:result.summaryIssue,letterIssue:result.letterIssue}
          if(!result.coverLetter)notice=result.notice
        }
      }
      show({ctx,draft,notice,writingIssues,researchMessage:found?.message})
    }catch(e){if(!controller.signal.aborted)fail(e.message)}
    finally{if(active.current===controller)cancel()}
  }
  const ctx=preview?.ctx,draft=preview?.draft
  const update=(i:number,patch:any)=>{invalidate();change(questions.map((q,j)=>i===j?{...q,...patch}:q))}
  return <details className={s.panel}>
    <summary>Plan the full application</summary>
    <p>Compare the job’s priorities with your selected examples. This preview stays in this tab. It never updates your materials or answers.</p>
    {!sample&&<>
      <Research {...{job,readPosting,research}} automatic={autoResearch} chooseAuto={enabled=>{invalidate();choose(enabled)}} update={source=>{invalidate();note(source)}}/>
      <label>Why this company or role? · Optional
        <textarea rows={3} maxLength={400} placeholder="What caught your attention? Is there a customer, product or problem you care about?" value={reason}
          onChange={e=>{invalidate();explain(e.target.value)}}/>
      </label>
      <small>For this application only. AI review uses this reason, your saved letter instructions and the selected employer detail. Hosted review shares them with the selected providers.</small>
      <details><summary>Career Library files</summary>
      <p>Optional, matching snapshots only. Story topics help rank evidence. Raw preferences stay private. Select writing options below.</p>
      {['stories','preferences','libraryProfile'].map((key,i)=><label key={key}>{['Interview stories','Résumé preferences','Earlier profile matching the story file (optional)'][i]}
        <input type="file" accept=".json" disabled={busy} onChange={e=>read(key,e.target.files?.[0])}/></label>)}
      </details>
    </>}
    <details><summary>Writing preferences · {styleCodes.length} selected</summary>
      <p>Choose how the writer and reviewer should approach this application. Preview the package to see suggestions from a matching preference file.</p>
      {styleOptions.map(({code,label,instruction})=><label key={code} className={s.option}>
        <input type="checkbox" checked={styleCodes.includes(code)} onChange={e=>{
          invalidate();selectStyle(e.target.checked?[...styleCodes,code]:styleCodes.filter(c=>c!==code))
        }}/>
        <span>{label}{preview?.ctx.hints.suggestedStyleCodes.includes(code)?' · Suggested':''}<small>{instruction}</small></span>
      </label>)}
    </details>
    {questions.map((q,i)=><div key={i} className={s.question}>
      <label>Professional question {i+1}<textarea value={q.label} maxLength={800} rows={2} onChange={e=>update(i,{label:e.target.value})}/></label>
      <label>Character limit<input type="number" min="1" max="10000" value={q.limit||''} onChange={e=>update(i,{limit:Number(e.target.value)})}/></label>
      <button type="button" onClick={()=>{invalidate();change(questions.filter((_,j)=>i!==j))}}>Remove</button>
    </div>)}
    {!sample&&automatic&&hostedReview&&!preview&&<div>
      <p>Start a paid review with {writer.label} for drafting and revision, {critic.label} for critique and {auditor.label} for final fact-checking. Selected evidence, questions and research go to hosted AI. Repeated résumé wording or unsupported claims can add one paid correction and a fresh factual check. Results stay in this tab.</p>
      <button type="button" disabled={busy||!!stage} onClick={()=>generate(undefined,true)}>Start hosted review</button>
    </div>}
    <div className={s.actions}>
      <button type="button" disabled={busy||questions.length>=12} onClick={()=>{invalidate();change([...questions,{label:'',limit:0}])}}>Add a question</button>
      <button type="button" disabled={busy||!!stage} onClick={()=>generate()}>Preview package</button>
      {stage&&!preview&&<button type="button" onClick={cancel}>Cancel · {stage}</button>}
    </div>
    {error&&<p role="alert">{error}</p>}
    {ctx&&<section aria-label="Package preview">
        <details><summary>How Ascend writes the two drafts</summary><ol>{writingRules.map(rule=><li key={rule}>{rule}</li>)}</ol></details>
      <h4>Cover letter guidance for AI review</h4>
      {ctx.reference?<p>{ctx.reference.note}<small>{preview.researchMessage||ctx.reference.url+' · Checked '+ctx.reference.checkedOn}</small></p>:
        <p>{preview.researchMessage||'Posting only. Add a dated company source for research beyond the job description.'}</p>}
      {ctx.style.map((line,i)=><small key={i}>{line}</small>)}
      <h4>What the job calls for</h4>
      {ctx.hints.notice&&<p>{ctx.hints.notice}</p>}
      {ctx.strategy.priorities.map(({text,ids},i)=><div className={s.priority} key={i}>
        <b>{text}</b>
        {!ids.length&&<p>Missing direct evidence</p>}
        {ids.map(id=>{const e=ctx.evidence.find(e=>e.id===id),hint=ctx.hints.byItem[id]
          return <div key={id}><p>{e.employer} · {e.id} · {e.text}</p>
            <small>{[...e.limits,...(hint?.cautions||[]),...(hint?.storyIds||[])].join(' · ')}</small>
            <button className={s.pick} type="button" aria-pressed={(ctx.strategy.preferredId||draft?.letterIds[0])===id}
              onClick={()=>generate(id)}>{(ctx.strategy.preferredId||draft?.letterIds[0])===id?'Lead example':'Lead with this example'}</button>
          </div>})}
      </div>)}
      <WritingReview {...preview.writingIssues}/>
      {preview.notice&&<p role="alert">{preview.notice}</p>}
      {draft&&<>
        <h4>Drafts for review</h4>
        <p>{draft.coverLetter?'Original on-device draft. Review the summary and proposed wording.':'Résumé and evidence preview. Request an AI review for an original letter.'}</p>
        <details><summary>Résumé</summary><pre>{draft.resume}</pre></details>
        {draft.coverLetter&&<details><summary>Cover letter</summary><pre>{draft.coverLetter}</pre><small>Sources · {draft.letterIds.join(', ')}</small></details>}
        {draft.answers.map((a,i)=><div className={s.priority} key={i}><b>{a.label}</b>
          <pre>{a.text||'No answer drafted'}</pre><small>{a.text.length} / {a.limit} · {a.ids.join(', ')} {a.review}</small></div>)}
      </>}
      {stage?<button type="button" onClick={cancel}>Cancel · {stage}</button>:<>
        {(offline||status==='available')&&<>
          <p>{offline?'Local AI uses the job, professional questions and selected evidence on this Mac.':'Optional on-device review uses the posting, professional questions, employer note, selected examples, employment and education.'} Review all claims before use.</p>
          <button type="button" onClick={()=>write()}>{offline?'Draft and audit with local AI':'Draft, critique and revise on device'}</button>
        </>}
        {hostedReview&&<>
          <p>Automatic selection uses {writer.label} for writing and {critic.label} for critique. {auditor.label} checks the final claims in a separate hosted session. {automatic?'Starting review sends the selected material to hosted models for several paid steps. Repeated résumé wording or unsupported claims can add one paid correction and a fresh factual check.':'Each hosted request requires your permission.'}</p>
          <button type="button" onClick={()=>write(true)}>Review with automatic model selection</button>
        </>}
      </>}
      {alternative&&<div className={s.priority}>
        <h4>{alternative.routed?'Routed revision':offline?'Local revision':'On-device revision'} · Human review required</h4>
        {alternative.rechecked?.length>0&&<p>Revised flagged passages and repeated the full factual review · {alternative.rechecked.join(', ')}</p>}
        {!alternative.draft?<p role="alert">Revision withheld. {alternative.flags.join(' · ')}</p>:<>
          {alternative.restored.length>0&&<p>Restored approved wording to preserve the original scope · {alternative.restored.join(', ')}</p>}
          {alternative.rewroteLetter&&<p>Rewrote repeated résumé wording in the cover letter.</p>}
          {alternative.corrected.length>0&&<p>Rechecked after a focused correction · {alternative.corrected.join(', ')}</p>}
          {alternative.coverageIds?.length>0&&<p>Selected examples added for relevant earlier roles · {alternative.coverageIds.join(', ')}</p>}
          {alternative.timelineSource&&<p>One selected example fills in the work history between two roles · {alternative.timelineSource}</p>}
          {alternative.editorialChange&&<p>The letter focuses on the outcome. The method is in {alternative.editorialChange.part}.
            {alternative.editorialChange.omittedAttribution&&' The answer keeps your contribution and leaves the separate implementation credit in the source notes.'}</p>}
          <p>Source IDs are suggestions. Check attribution, numbers, limits and any proposed actions.</p>
          {alternative.limitations.length>0&&<p>Check these statements of limited experience · {alternative.limitations.join(', ')}</p>}
          {repeatedProse(alternative.draft.coverLetter,alternative.draft.resume)&&<p role="alert">The letter still repeats a résumé passage. Check whether a decision or personal connection would add more.</p>}
          <pre>{alternative.draft.resume}</pre><pre>{alternative.draft.coverLetter}</pre>
          {alternative.draft.answers.map((text,i)=><div key={i}><b>{questions[i].label}</b><pre>{text}</pre>
            <small>{coverageNote(questions[i].label,text,alternative.draft.coverLetter)}</small>
            <small>{text.length} / {questions[i].limit} · {alternative.samples.includes(i+1)?'Writing sample · Verify against employer note':alternative.proposals.includes(i+1)?'Proposed action · Check any stated gaps':alternative.notes.answerIds[i].join(', ')}</small></div>)}
          <details><summary>Critique and open questions</summary>
            <p>Letter sources · {alternative.notes.letterIds.join(', ')}</p>
            <h5>Final factual review{alternative.routed?' · '+alternative.auditLabel:''}</h5>
            {alternative.auditRows.map(row=><div key={row.part}><b>{row.part}</b> · {row.reason}
              {row.citations.map((c,i)=><p key={i}>{c.id} · {c.quote}</p>)}</div>)}
            <h5>Feedback on the first draft</h5><p>{alternative.feedback}</p><p>{alternative.notes.gaps.join(' · ')}</p>
          </details>
        </>}
      </div>}
      <details><summary>Review notes and sources</summary>
        {ctx.reference&&<p>{ctx.reference.note} · {ctx.reference.url} · {ctx.reference.checkedOn}</p>}
        {(draft?.checks||ctx.strategy.gaps).map((t,i)=><p key={i}>{t}</p>)}
        <p>{instructions.reviewer}</p>
        {ctx.hints.rules.map((t,i)=><p key={i}>{t}</p>)}
        {ctx.hints.rejected.map((t,i)=><p key={i}>Avoid · {t}</p>)}
        {ctx.evidence.map(e=><p key={e.id}>{e.id} · {e.employer} · {e.text} {e.limits.join(' ')}</p>)}
      </details>
    </section>}
  </details>
}
