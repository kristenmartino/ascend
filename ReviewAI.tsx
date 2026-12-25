import CareerEvidence from './CareerEvidence'
import {useModels} from './routing/ModelContext'
import {reviewTask,selectModel} from './routing/models.mjs'
import {guidance,sections} from './resume-sections.mjs'
import {useEffect,useMemo,useRef,useState} from 'react'
import {lookupKind,directReply,resolvePosting,payPassages,askReview,passages,reviewInput,reviewMode,revise} from './review-ai.mjs'
import {languageOptions} from './tailor.mjs'
import s from './Workspace.module.css'
import c from './ReviewTools.module.css'

type Turn={sectioned?:boolean,source:string,request:string,feedback:string,draft:string,original:string}
export default function ReviewAI(props:any){
  const [open,toggle]=useState(false)
  const [selection,select]=useState(0)
  const {field,value,q,disabled,job}=props
  const mode=reviewMode(q)
  const parts=useMemo<Array<{start:number,text:string,section?:string}>>(()=>open?passages(field,value,job.resume):[],[open,field,value,job.resume])
  const index=Math.min(selection,Math.max(0,parts.length-1))
  if(mode==='off')return null
  return <div className={c.tool}>
    <button type="button" className={c.ask} aria-expanded={open} disabled={!open&&disabled} onClick={()=>toggle(!open)}>
      <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" aria-hidden="true"><path d="M8 3Q9 10 15 11Q9 12 8 19Q7 12 1 11Q7 10 8 3ZM15 1Q15.5 4.5 19 5Q15.5 5.5 15 9Q14.5 5.5 11 5Q14.5 4.5 15 1Z"/></svg>
      {open?'Close AI':mode==='explain'?'Ask AI to explain':field==='resume'?'Ask AI about one résumé line':'Ask AI'}
    </button>
    {open&&<div className={c.panel}>
      {parts.length>1&&<label>Line to review
        <select value={index} onChange={e=>select(Number(e.target.value))}>{parts.map((p,i)=>
          <option value={i} key={p.start}>{i+1}. {p.section?sections[p.section].label+' · ':''}{p.text.slice(0,88)}{p.text.length>88?'…':''}</option>)}</select>
      </label>}
      {field&&parts[index]&&parts[index].text!==value&&<div className={c.excerpt}>{parts[index].text}</div>}
      {parts[index]?<Conversation {...props} key={index+':'+(props.profile?.version||'resume')} part={parts[index]} mode={mode}/>:
        <p>There’s no passage to review without contact details. You can edit this document in Materials.</p>}
    </div>}
  </div>
}
function Conversation({readPosting,job,profile,field,q,label,value,part,mode,onUse,disabled,stage}:any){
  const models=useModels()
  const [turns,setTurns]=useState<Turn[]>([])
  const [question,write]=useState('')
  const [draft,edit]=useState('')
  const [status,setStatus]=useState('checking')
  const [progress,report]=useState('')
  const [error,warn]=useState('')
  const [used,setUsed]=useState(false)
  const pending=useRef<AbortController|null>(null)
  const prompt=useRef<HTMLTextAreaElement>(null)
  const [resolved,setResolved]=useState<any>(null)
  const role=resolved?.original===job?resolved.role:job
  const base=useMemo(()=>reviewInput({job:role,profile,q,label,part,text:part.text,request:question,turns}),[role,profile,q,label,part,turns,question])
  const input={...base,request:question}
  const lookup=lookupKind(input)
  const {route:routing,client}=selectModel(models,reviewTask(input,field))
  const backend=routing.provider
  useEffect(()=>{
    let active=true
    Promise.resolve().then(()=>backend==='browser'?client?.availability(languageOptions):'available').then(v=>{
      if(active)setStatus(v||'unavailable')
    }).catch(()=>{if(active)setStatus('unavailable')})
    return ()=>{active=false;pending.current?.abort()}
  },[models,backend])
  const payQuestion=/salary|compensation|\bpay\b/i.test(q?.label||'')
  const last=turns.at(-1)
  const changed=last&&last.original!==value
  const working=!!progress
  const available=['available','downloadable','downloading'].includes(status)
  const download=status==='downloadable'||status==='downloading'
  const explain=mode==='explain'
  const menu=!explain&&input.choices.length>1
  const starters=menu?['What supports this choice?', 'What would I need to verify?']:explain?['What does this mean?','What should I verify?']:['Does this address the role?','Make it more concise','Use a stronger example']
  async function ask(preset?:string){
    const request=preset||question
    const context=preset?{...input,request}:input
    const direct=lookupKind(context)
    if(!request.trim()||pending.current||(!available&&!direct)||disabled)return
    const ctrl=new AbortController()
    pending.current=ctrl
    const update=(msg:string)=>{if(!ctrl.signal.aborted)report(msg)}
    warn('');update('Checking posting…')
    try{
      const found=role.reviewHost?role:await resolvePosting(job,readPosting,ctrl.signal,direct==='pay')
      if(ctrl.signal.aborted)return
      setResolved({original:job,role:found})
      const full=reviewInput({job:found,profile,q,label,part,text:part.text,request,turns})
      const result=direct?directReply(direct,found):await askReview(models,full,ctrl.signal,update,field)
      if(ctrl.signal.aborted)return
      if(!direct)setStatus('available')
      setTurns(old=>[...old,{...result,source:full.source,request:request.trim(),original:value}].slice(-6))
      edit(result.draft);write('');setUsed(false)
    }catch(e:any){
      if(!ctrl.signal.aborted)warn(e?.message==='review-capacity'||e?.name==='QuotaExceededError'?'The full review exceeded this browser’s capacity. No answer was generated. Try a shorter question or start a fresh chat.':'AI couldn’t return a usable response. Try a shorter question or edit the text yourself.')
    }finally{if(pending.current===ctrl){pending.current=null;report('')}}
  }
  let next='',issue=''
  if(draft&&!changed){
    try{next=revise(value,part,draft,q,job,profile)}catch(e){issue=e.message}
  }
  return <>
    <div className={c.bar}><b>{field?label:explain?'Understand this question':'Review this answer'}</b>
      <small>{status==='checking'?'Checking AI…':available?lookup?'Posting lookup · No model':routing.label+' · '+routing.persona:'On-device AI unavailable'}</small>
    </div>
    <CareerEvidence career={input.career} hosted={backend!=='browser'}/>
    {part.section&&<small>{guidance(part.section)}</small>}
    {status==='unavailable'&&<p>Open Ascend in a browser with built-in AI, such as a supported desktop version of Chrome. You can still edit and save your answers here.</p>}
    {download&&<p>The first request downloads the browser’s AI model, which can take several GB.</p>}
    {explain&&available&&<p>AI can clarify the question. The decision is yours.</p>}
    {payQuestion&&payPassages(input.posting).length>0&&<div className={c.reply}><b>Pay in posting</b>{payPassages(input.posting).map(line=><p key={line}>{line}</p>)}</div>}
    <details><summary>Posting text · {input.source}</summary>
      <p>Every AI review uses all available posting text with contact details removed. Long descriptions are reviewed in sections. For incomplete records, Ascend checks supported public postings using only the URL.</p>
      <div className={c.excerpt} style={{whiteSpace:'pre-wrap',maxHeight:280,overflow:'auto'}}>{input.posting||'No saved description'}</div>
    </details>
    {turns.length>1&&<details><summary>Earlier messages ({turns.length-1})</summary>
      {turns.slice(0,-1).map((t,i)=><div className={c.history} key={i}><b>{t.request}</b><p>{t.feedback}</p>{t.draft&&<p>{t.draft}</p>}</div>)}
    </details>}
    {last&&<div className={c.reply} aria-live="polite"><b>{last.request}</b><small>{last.source}{last.sectioned?' Reviewed in sections using selected passages.':''}</small><div>{last.feedback}</div></div>}
    {last?.draft&&!used&&(changed?<p>The text has changed. Ask again to review the latest version.</p>:<>
      <label>Suggested revision
        <textarea aria-label="Suggested revision" rows={Math.min(10,Math.max(3,Math.ceil(draft.length/72)))} value={draft}
          disabled={disabled||working} onChange={e=>edit(e.target.value)}/></label>
      <div className={c.bar}><small>{draft.length} / {input.limit} characters · Check facts before using</small>
        <button type="button" className={s.primary} disabled={disabled||working||!next||next===value}
          onClick={()=>{onUse(next);if(!stage)setUsed(true)}}>{stage?'Review in Materials':field?'Use revision':'Use answer'}</button>
      </div>
      {!next&&<p role="alert">{issue||'Check the length, format or available choices before using this revision.'}</p>}
    </>)}
    {used&&<p role="status">{field?'Revision inserted. Save to keep this edit.':'Answer updated. Save to remember it.'}</p>}
    {!explain&&<small>
      {input.evidenceSource==='Career profile'?'Career profile · '+profile.items.length+' examples searched':
        profile?'Résumé only · The profile name doesn’t match this résumé.':'Résumé only · Connect your career profile in Review to include more examples.'}
      {!input.evidence.length&&' No matching examples found.'}
    </small>}
    {menu&&input.incompleteChoices&&<small>Some options are too long or incomplete. Compare them on the employer form.</small>}
    {!!input.evidence.length&&<details open={!available&&status!=='checking'}><summary>Relevant examples ({input.evidence.length})</summary>
      {input.evidence.map((e,i)=><div key={i} className={c.history}><b>{e.employer||'Résumé'}</b><p>{e.example}</p>{e.limits&&<small>{e.limits}</small>}</div>)}
    </details>}
    {payQuestion&&!question&&<button type="button" className={c.ask} disabled={disabled||working} onClick={()=>void ask("What is the posted salary band?")}>What is the posted salary band?</button>}
    {(available||payQuestion)&&<>
      {!last&&<div className={c.prompts}>
        {available&&menu&&!input.incompleteChoices&&!question&&<button type="button" disabled={disabled||working}
          onClick={()=>void ask('Compare the choices against my experience. Recommend the best supported answer and suggest the exact option if fully supported.')}>Compare choices</button>}
        {starters.map(item=><button type="button" key={item} disabled={disabled||working}
        onClick={()=>{write(item);prompt.current?.focus()}}>{item}</button>)}</div>}
      <div className={c.compose}>
        <textarea ref={prompt} rows={2} maxLength={1000} aria-label="Ask AI a question" value={question}
          onChange={e=>write(e.target.value)} disabled={disabled||working}
          placeholder={last?'Ask a follow-up…':explain?'Ask about this question…':menu?'Which choice fits my experience?':'What would you change for this role?'}
          onKeyDown={e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();void ask()}}}/>
        {working?<button type="button" className={s.btn} onClick={()=>{pending.current?.abort();pending.current=null;report('')}}>Stop</button>:
          <button type="button" className={s.primary} disabled={disabled||!question.trim()||(!available&&!lookup)} onClick={()=>void ask()}>{download&&!lookup?'Download & ask':'Ask'}</button>}
      </div>
    </>}
    {working&&<small role="status">{progress}</small>}
    {error&&<p role="alert">{error}</p>}
  </>
}
