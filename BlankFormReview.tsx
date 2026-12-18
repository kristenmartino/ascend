import {useEffect,useRef,useState} from 'react'
import m from './SignedMaterials.module.css'

export default function BlankFormReview({access,packet,state}){
  const [phase,show]=useState('idle')
  const [stamp,setStamp]=useState(0)
  const turn=useRef(0)
  const running=useRef(false)
  useEffect(()=>{
    function forget(){++turn.current;show('idle');setStamp(0)}
    document.addEventListener('visibilitychange',forget)
    return ()=>{++turn.current;document.removeEventListener('visibilitychange',forget)}
  },[])
  useEffect(()=>{
    if(!stamp)return
    const timer=setTimeout(()=>{show('idle');setStamp(0)},120000)
    return ()=>clearTimeout(timer)
  },[stamp])
  async function inspect(){
    if(running.current||document.hidden)return
    running.current=true
    const id=++turn.current
    setStamp(0);show('reading')
    try{
      const {checkedAt}=await access('comparePublicForm',{packet,state})
      if(turn.current===id&&!document.hidden&&Number.isSafeInteger(checkedAt)){
        setStamp(checkedAt);show('match')
      }
    }catch{if(turn.current===id)show('failed')}
    finally{running.current=false}
  }
  const d=packet.draft
  return <section className={m.card} aria-label="Public form comparison">
    <h2>Compare the blank employer form</h2>
    <p>Compare the public fields and questions with your private review. Your answers and résumé stay private.</p>
    <button className={m.secondary} type="button" onClick={inspect} disabled={phase==='reading'}>
      {phase==='reading'?'Checking the public form…':stamp?'Check again':'Check public form'}
    </button>
    <div role="status">
      {phase==='failed'&&<p>Couldn’t confirm a match. The form or your saved review may have changed, or the page may be unavailable. No information was entered.</p>}
      {stamp>0&&<div className={m.result}>
        <strong>13 fields match the saved form · {new Date(stamp).toLocaleTimeString()}</strong>
        <span>9 required · 4 optional · Private revision {state.revision}</span>
        <p>All four questions, choices and the AI notice match. This checks the initial page only. Later questions and the selected location are unverified.</p>
      </div>}
    </div>
    {stamp>0&&<>
      <details className={m.copy} open>
        <summary>Compare the four required questions</summary>
        {d.questions.map((q,i)=><div key={i}>
          <p><strong>{i+1}. {q.prompt}</strong></p>
          {packet.options[i].length>0&&<small>Choices · {packet.options[i].join(' / ')}</small>}
          <p style={{whiteSpace:'pre-wrap'}}>Saved answer · {state.answers[i]}</p>
        </div>)}
      </details>
      <details className={m.copy}>
        <summary>Contact, links and résumé · 9 fields</summary>
        <p><strong>Required</strong></p>
        <p>Résumé · Saved privately, no file attached to the employer form.</p>
        <p>Full name · {d.contact.name}</p><p>Email · {d.contact.email}</p><p>Phone · {d.contact.phone}</p>
        <p>Current location · {d.contact.location}. Lever still needs a matching city selection.</p>
        <p><strong>Optional</strong></p>
        <p>LinkedIn URL · {d.contact.LinkedIn}</p>
        <p>Left blank · {d.optionalFieldsLeftBlank.join(', ')}</p>
      </details>
    </>}
    <small>Read-only · No fields filled, files attached or application sent.</small>
  </section>
}
