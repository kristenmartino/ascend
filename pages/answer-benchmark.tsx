import Head from 'next/head'
import {useEffect,useState} from 'react'
import {compare,examples,fixture,unsupported} from '../answer-benchmark.mjs'
import {promptVersion} from '../answer-engine.mjs'
import c from '../AnswerBenchmark.module.css'

const roles=['All roles',...new Set(examples.map(e=>e.role))]
const criteria=['Factual accuracy','Specificity','Completeness','Natural writing','Least editing']
const choices=['A','B','Tie','Neither']

export default function Benchmark(){
  const [role,filter]=useState(roles[0])
  const [index,select]=useState(0)
  const [stress,challenge]=useState(false)
  const [votes,setVotes]=useState<Record<string,string>>({})
  const [pair,setPair]=useState<any>(null)
  const cases=examples.filter(e=>role===roles[0]||role===e.role)
  const example=cases[index]
  const id=examples.indexOf(example)
  const key=id+'-'+stress
  useEffect(()=>{
    let current=true
    compare(example,stress?unsupported:undefined).then(data=>{
      if(current)setPair({key,...data})
    }).catch(()=>{if(current)setPair({key,error:true})})
    return ()=>{current=false}
  },[key,example,stress])
  const current=pair?.key===key?pair:null
  const reviewed=examples.filter((e,i)=>criteria.every(t=>votes[i+'-false-'+t])).length
  const tally=(v:string)=>Object.values(votes).filter(x=>x===v).length
  return <main className={c.page}>
    <Head><title>Answer comparison · Ascend</title></Head>
    <header><b>ASCEND　 /　 REVIEW LAB</b><span>Hosted access locked</span></header>
    <h1>Compare answers</h1>
    <a href="/answer-review">Try a blind review · Four practice questions</a>
    <p>Review fictional examples against the same facts. A uses the original matcher. B is scripted. No model runs here.</p>
    <div className={c.info}><strong>Preferred · GPT-6.3 Astra</strong><span>Alternative · GPT-5.4 mini</span><span>Neither model tested here · $0 spent</span></div>
    <div className={c.controls}>
      <label>Role<select value={role} onChange={e=>{filter(e.target.value);select(0)}}>{roles.map(r=><option key={r}>{r}</option>)}</select></label>
      <label>Question<select value={index} onChange={e=>select(Number(e.target.value))}>{cases.map((e,i)=><option key={i} value={i}>{i+1}. {e.question}</option>)}</select></label>
      <button disabled={!index} onClick={()=>select(index-1)}>Previous</button>
      <button disabled={index===cases.length-1} onClick={()=>select(index+1)}>Next</button>
    </div>
    <div className={c.question}>
      <b>{example.role} · {index+1} of {cases.length}</b>
      <h2>{example.question}</h2>
      <details open><summary>Fictional evidence</summary>
        <ol>{example.bullets.map((b,i)=><li key={i}>{b}</li>)}</ol>
      </details>
      <label><input type="checkbox" checked={stress} onChange={e=>challenge(e.target.checked)}/> Test a fabricated 40% saving with Oracle</label>
    </div>
    <div aria-live="polite">
      {!current?<p>Preparing comparison…</p>:current.error?<p role="alert">This example could not be evaluated.</p>:<>
        <div className={c.columns}>{[current.baseline,current.result.text].map((value,i)=>{
          const answer=value||''
          return <section key={i}>
            <b>{i?stress?'B · Unsupported mock':'B · Scripted proposal':'A · Original matcher'}</b>
            <p>{answer||(i?'Withheld. '+current.result.gap:'No suggestion returned.')}</p>
            <small>{answer.length} / {current.input.limit} characters {i&&answer?' · '+current.result.paragraphs.map(p=>p.source).join(', '):''}</small>
            <ul>{example.parts.map(p=><li key={p.source}>{p.test(answer)?'✓ Found':'– Missing'} · {p.source}</li>)}</ul>
          </section>
        })}</div>
        <small>Phrase checks only. Verify meaning and ownership against the evidence. B used {current.requests} simulated steps.</small>
      </>}
    </div>
    {!stress&&<div className={c.review}>
      <h2>Which answer works better?</h2>
      <p>Choices stay in this tab until you reload. No answers or ratings are saved to Ascend.</p>
      {criteria.map(t=>{
        const k=key+'-'+t
        return <div role="group" aria-label={t} key={t}><strong>{t}</strong>
          {choices.map(v=><button key={v} aria-pressed={votes[k]===v} disabled={!current||current.error} onClick={()=>setVotes(previous=>({...previous,[k]:previous[k]===v?'':v}))}>{v}</button>)}
        </div>
      })}
      <p>{reviewed} of {examples.length} fully reviewed · Votes across all criteria</p>
      <div className={c.info}>{choices.map(v=><b key={v}>{v} · {tally(v)}</b>)}</div>
    </div>}
    <footer>{fixture}　/　{promptVersion}　/　Synthetic data only</footer>
  </main>
}
