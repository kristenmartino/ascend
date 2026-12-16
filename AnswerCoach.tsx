import {createContext,useContext,useEffect,useRef,useState} from 'react'
import {selection,eligible,onDevice,references,validate} from './answer-engine.mjs'
import {accepts,screenTime} from './screening.mjs'
import c from './ReviewTools.module.css'
import s from './Workspace.module.css'

export const AnswerProvider=createContext(false)
export default function AnswerCoach({job,question,forms,check,value,disabled,onUse}:any){
  if(!eligible(question)||check.reason||check.liveTitle||check.confirmed)return null
  const styles=references(forms.saved,question.label)
  const {input,reasons,profileStatus}=selection(job,question,forms.profile)
  const identity=JSON.stringify([job.id,job.url,job.reqId,job.company,question.key,forms.profile?.version,profileStatus,job.tailoring?.version,job.versions?.at(-1)?.number,check.digest,check.at,value,input,styles])
  return <Editor key={identity} {...{input,reasons,profileStatus,styles,question,disabled,onUse}} expires={check.at+screenTime}/>
}

function Editor({input,reasons,profileStatus,styles,question,disabled,onUse,expires}:any){
  const showPreview=useContext(AnswerProvider)
  const [open,toggle]=useState(false)
  const [style,choose]=useState('')
  const [cloud,select]=useState(false)
  const [result,show]=useState<any>(null)
  const [working,busy]=useState(false)
  const active=useRef<AbortController|null>(null)
  useEffect(()=>()=>active.current?.abort(),[])
  const payload={...input,style:styles.find(x=>x.id===style)?.style||null}
  function clear(){show(null)}
  function current(){
    const now=Date.now()
    return Number.isFinite(expires)&&now<expires&&expires-screenTime<=now+30000
  }
  async function generate(){
    if(disabled||working||active.current||cloud)return
    if(!current())return show({gap:'Recheck the questions before drafting.'})
    const control=new AbortController()
    active.current=control
    busy(true);clear()
    try{
      const signal=AbortSignal.any([control.signal,AbortSignal.timeout(55000)])
      const output=await onDevice(payload,(window as any).LanguageModel,signal)
      if(signal.aborted||!current())throw Error()
      if(output.text&&(validate(input,output.paragraphs)||output.text!==output.paragraphs.map(p=>p.text).join('\n\n')||
          !accepts(question,output.text)))throw Error()
      show(output)
    }catch{
      if(!control.signal.aborted)show({gap:'No usable response. Check the on-device model or write your answer manually.'})
    }finally{active.current=null;busy(false)}
  }
  return <div className={c.tool}>
    <button type="button" className={c.ask} aria-expanded={open} onClick={()=>toggle(!open)}>Draft with evidence</button>
    {open&&<div className={c.panel}>
      <strong>{input.kind==='process'?'Explain your process':input.kind==='motivation'?'Connect your experience to the role':'Give a specific example'} · {input.limit} characters</strong>
      <small>{input.full?'Selected passages from the full posting.':'Posting may be incomplete. Verify employer details.'} </small>
      <small>{profileStatus}</small>
      {!!input.posting&&<details><summary>Posting context only</summary>{input.posting}</details>}
      {input.evidence.map(e=><details key={e.id}><summary>{e.id} {e.org} · {reasons.get(e.id)}</summary>{e.text}
        {e.limits.map((l,i)=><p key={i}><b>Scope</b> · {l}</p>)}</details>)}
      {!input.evidence.length?<p>Which example or steps can you confirm? Add supporting evidence to your profile or résumé.</p>:<>
        {!!styles.length&&<label>Answer Bank style only
          <select value={style} disabled={working} onChange={e=>{choose(e.target.value);clear()}}>
            <option value="">No reference</option>{styles.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}
          </select><small>Only paragraph count and sentence length guide the draft.
          {payload.style&&<> Selected format · {payload.style.paragraphs} paragraph(s), {payload.style.shortSentences?'short':'longer'} sentences.</>}</small></label>}
        {showPreview&&<label>Drafting model<select disabled={working} value={cloud?'hosted':'local'} onChange={e=>{select(e.target.value==='hosted');clear()}}>
          <option value="local">On device</option><option value="hosted">Hosted · preview only</option></select></label>}
        {cloud&&<><p>GPT-6.3 Astra is preferred. Hosted drafting is locked. This preview stays on this device. Future requests would include these inputs and, for follow-up checks, the generated draft and feedback.</p>
          <div className={c.excerpt}>{JSON.stringify(payload,null,2)}</div>
          <button type="button" className={s.link} onClick={()=>{select(false);clear()}}>Return to on-device drafting</button></>}
        {!cloud&&<div className={c.bar}>
          <button type="button" className={s.btn} disabled={disabled||working} onClick={generate}>{working?'Drafting and checking…':'Generate proposal'}</button>
          {working&&<button type="button" className={s.link} onClick={()=>active.current?.abort()}>Cancel</button>}
        </div>}
        {result?.gap&&<p role="alert">{result.gap}</p>}
        {result?.text&&<div className={c.reply} aria-live="polite">
          <b>{result.revised?'Revised proposal':'Proposal'} · {result.text.length}/{input.limit}</b>
          {result.paragraphs.map((part,i)=><p key={i}>{part.text}</p>)}
          <p>Sources by paragraph · {result.paragraphs.map(p=>p.source).join(', ')}</p>
          <p>{result.feedback}</p>
          <small>Check your contribution and results. Using the proposal replaces the current answer. You can edit it before confirmation.</small>
          <div><button type="button" className={s.btn} disabled={disabled} onClick={()=>{
            if(!current())return show({gap:'Recheck questions before using this draft.'})
            onUse(result.text);clear()
          }}>Use proposal</button></div>
        </div>}
        {result?.usage&&<small>Reported tokens · {result.usage.inputTokens} in / {result.usage.outputTokens} out · Estimated USD {result.usage.estimatedUSD.toFixed(5)} · Maximum USD {result.usage.maximumUSD.toFixed(5)}</small>}
      </>}
    </div>}
  </div>
}
