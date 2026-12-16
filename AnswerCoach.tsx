import {createContext,useContext,useEffect,useRef,useState} from 'react'
import {context,eligible,onDevice,references,validate} from './answer-engine.mjs'
import {accepts,screenTime} from './screening.mjs'
import c from './ReviewTools.module.css'
import s from './Workspace.module.css'

export const AnswerProvider=createContext<any>(null)
export default function AnswerCoach({job,question,forms,check,value,disabled,onUse}:any){
  if(!eligible(question)||check.reason||check.liveTitle||check.confirmed)return null
  const styles=references(forms.saved,question.label)
  const input=context(job,question,forms.profile)
  const identity=JSON.stringify([job.id,job.versions?.at(-1)?.number,check.digest,check.at,value,input,styles])
  return <Editor key={identity} {...{input,styles,question,disabled,onUse}} expires={check.at+screenTime}/>
}

function Editor({input,styles,question,disabled,onUse,expires}:any){
  const remote=useContext(AnswerProvider)
  const [open,toggle]=useState(false)
  const [style,choose]=useState('')
  const [cloud,select]=useState(false)
  const [consent,agree]=useState(false)
  const [result,show]=useState<any>(null)
  const [working,busy]=useState(false)
  const active=useRef<AbortController|null>(null)
  useEffect(()=>()=>active.current?.abort(),[])
  const payload={...input,style:styles.find(x=>x.id===style)?.style||null}
  function clear(){agree(false);show(null)}
  function current(){return Number.isFinite(expires)&&Date.now()<expires}
  async function generate(){
    if(disabled||working||active.current||cloud&&!consent)return
    if(!current())return show({gap:'Recheck the questions before drafting.'})
    const control=new AbortController()
    active.current=control
    busy(true);clear()
    try{
      const signal=AbortSignal.any([control.signal,AbortSignal.timeout(55000)])
      const output=cloud?await remote(payload,signal):await onDevice(payload,(window as any).LanguageModel,signal)
      if(signal.aborted||!current())throw Error()
      if(output.text&&(validate(input,output.paragraphs)||output.text!==output.paragraphs.map(p=>p.text).join('\n\n')||
          !accepts(question,output.text)))throw Error()
      show(output)
    }catch{
      if(!control.signal.aborted)show({gap:cloud?'Hosted drafting is unavailable. Choose on-device drafting.':'No usable response. Check the on-device model or write your answer manually.'})
    }finally{active.current=null;busy(false)}
  }
  return <div className={c.tool}>
    <button type="button" className={c.ask} aria-expanded={open} onClick={()=>toggle(!open)}>Draft with evidence</button>
    {open&&<div className={c.panel}>
      <strong>{input.kind==='process'?'Explain your process':input.kind==='motivation'?'Connect your experience to the role':'Give a specific example'} · {input.limit} characters</strong>
      <small>{input.full?'Selected passages from the full posting.':'Posting may be incomplete. Verify employer details.'} Sources ranked by overlap with the question and role.</small>
      {input.evidence.map(e=><details key={e.id}><summary>{e.id} {e.org}</summary>{e.text}
        {e.limits.map((l,i)=><p key={i}>{l}</p>)}</details>)}
      {!input.evidence.length?<p>Which example or steps can you confirm? Add supporting evidence to your profile or résumé.</p>:<>
        {!!styles.length&&<label>Answer Bank style only
          <select value={style} disabled={working} onChange={e=>{choose(e.target.value);clear()}}>
            <option value="">No reference</option>{styles.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}
          </select><small>Only paragraph count and sentence length guide the draft.</small></label>}
        {remote&&<label>Drafting model<select disabled={working} value={cloud?'hosted':'local'} onChange={e=>{select(e.target.value==='hosted');clear()}}>
          <option value="local">On device</option><option value="hosted">Hosted · preview only</option></select></label>}
        {cloud&&<><p>Hosted calls are locked pending shared budget controls. Preview of the data for OpenAI, including any selected style settings. Follow-up checks also use generated proposals and feedback.</p>
          <div className={c.excerpt}>{JSON.stringify(payload,null,2)}</div>
          <label><span><input type="checkbox" disabled={working} checked={consent} onChange={e=>agree(e.target.checked)}/> Allow this data for one hosted drafting cycle</span></label></>}
        <div className={c.bar}>
          <button type="button" className={s.btn} disabled={disabled||working||cloud&&!consent} onClick={generate}>{working?'Drafting and checking…':'Generate proposal'}</button>
          {working&&<button type="button" className={s.link} onClick={()=>active.current?.abort()}>Cancel</button>}
        </div>
        {result?.gap&&<p role="alert">{result.gap}</p>}
        {result?.text&&<div className={c.reply}>
          <b>{result.revised?'Revised proposal':'Proposal'} · {result.text.length}/{input.limit}</b>
          {result.text}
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
