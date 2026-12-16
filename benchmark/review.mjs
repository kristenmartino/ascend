import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomInt} from 'node:crypto'
import {examples,setup} from '../answer-benchmark.mjs'
import {configs,hash,pilot} from './plan.mjs'
import {shortlist} from './score.mjs'

const illustration=[
  'I found duplicate rows in the pipeline and fixed the join key. I checked the new totals against the source. CodePilot helped me draft the pipeline checks.',
  'I start by reviewing KPI definitions with Finance. Then I compare the results with the ledger totals.',
  'I coordinated user testing to support a launch. I also flagged a risk to the launch when translations ran late.',
  'I’m interested in helping research teams find relevant information. I’ve built retrieval workflows and created tests for conflicting sources.'
]
function item(id,a,b){
  const example=examples[id-1]
  return {id,role:example.role,question:example.question,evidence:example.bullets,
    answers:(a.config==='Scripted reference'?[1,22].includes(id):randomInt(2))?[a,b]:[b,a]}
}
export function demo(){
  return {mode:'Practice',pairs:pilot.map((id,i)=>item(id,
    {config:'Scripted reference',text:setup(examples[id-1]).paragraphs.map(p=>p.text).join(' ')},
    {config:'Edited example',text:illustration[i]})),summary:[]}
}

// Before a full run, show a calibration sample without declaring finalists.
// Rotate pairs and minimize repeat exposure. Do not compare duplicate text.
export function review(rows){
  const full=rows.length===examples.length*configs.length
  const ids=full?examples.map((_,i)=>i+1):pilot
  if(rows.length!==ids.length*configs.length)throw Error('No complete review set yet.')
  const index=new Map(rows.map(r=>[r.config+'#'+r.caseId,r]))
  const summary=configs.map(({id})=>{
    const run=ids.map(i=>index.get(id+'#'+i))
    if(run.some(r=>!r))throw Error('Missing or duplicate results.')
    return {config:id,passed:run.filter(r=>r.eligible).length,total:ids.length,
      hits:run.reduce((s,r)=>s+r.coverage,0),possible:run.reduce((s,r)=>s+r.total,0),
      cost:run.reduce((s,r)=>s+r.cost,0),ms:Math.round(run.reduce((s,r)=>s+r.ms,0)/ids.length)}
  })
  const pool=full?shortlist(rows):configs.map(c=>c.id)
  const seen=new Map(pool.map(name=>[name,0])),matches=new Map(),pairs=[]
  const skipped=[]
  for(const id of ids){
    const options=pool.map(c=>index.get(c+'#'+id)).filter(r=>r.eligible)
    const possible=[]
    for(const [i,a] of options.entries())for(const b of options.slice(i+1)){
      if(a.text.trim().replace(/\s+/g,' ')===b.text.trim().replace(/\s+/g,' '))continue
      const key=a.config+'|'+b.config
      const score=seen.get(a.config)+seen.get(b.config)+(matches.get(key)||0)
      possible.push({a,b,key,score,tie:randomInt(1000000)})
    }
    const choice=possible.sort((a,b)=>a.score-b.score||a.tie-b.tie)[0]
    if(!choice){skipped.push(id);continue}
    const {a,b,key}=choice
    for(const row of [a,b])seen.set(row.config,seen.get(row.config)+1)
    matches.set(key,(matches.get(key)||0)+1)
    const pick=({config,text})=>({config,text})
    pairs.push(item(id,pick(a),pick(b)))
  }
  if(!pairs.length)throw Error('No distinct eligible pairs. Inspect the diagnostic report.')
  return {mode:full?'Finalists':'Pilot',pairs,summary,skipped}
}

export function html(data){
  const key=hash(data)
  const json=JSON.stringify({...data,key}).replaceAll('<','\\u003c')
  return readFileSync(join(process.cwd(),'benchmark','review.html'),'utf8').replace('/*PACKET*/null',()=>json)
}
