import {examples,setup} from '../answer-benchmark.mjs'
import {validate} from '../answer-engine.mjs'

// A passing draft is eligible for human review. Neither the language checks nor
// a literal match can establish factual correctness or judge writing quality.
export function assess(example,draft){
  const {input}=setup(example)
  const total=example.parts.length
  const reject=reason=>({text:'',flags:[reason],coverage:0,total,eligible:false})
  if(!input?.evidence.length)return reject('Missing evidence.')
  if(!draft||Object.keys(draft).length!==1)return reject('Invalid answer format.')
  if(typeof draft.gap==='string'&&draft.gap.trim())return reject('Requested clarification.')
  const {paragraphs}=draft
  if(!Array.isArray(paragraphs)||!paragraphs.length||paragraphs.length>6||
    paragraphs.some(p=>typeof p?.text!=='string'||typeof p.source!=='string'||Object.keys(p).length!==2)||
    JSON.stringify(paragraphs).length>5000)return reject('Invalid answer format.')
  const text=paragraphs.map(p=>p.text).join('\n\n')
  if(text.length>input.limit)return reject('Exceeds the field limit.')
  const issue=validate(input,paragraphs)
  // The validator can quote untrusted wording. Omit those fragments from results.
  if(issue)return reject(issue.includes('“')?'Check wording against the cited source.':issue)
  const coverage=example.parts.filter(p=>new RegExp(p.source,'i').test(text)).length
  const flags=coverage<total?['Check for missing details or paraphrases.']:[]
  return {text,flags,coverage,total,eligible:true}
}

// Never let an unfinished run, duplicate case or a cheap but withheld answer
// earn a place over a complete, eligible result. Cost includes rejected drafts.
export function shortlist(rows,count=4){
  if(!Array.isArray(rows)||!rows.length||!Number.isSafeInteger(count)||count<1)
    throw Error('Expected completed runs and a positive shortlist size.')
  const runs=new Map()
  for(const {config,caseId,cost,total,coverage,eligible} of rows){
    if(typeof config!=='string'||!config||config.trim()!==config||
      !Number.isInteger(caseId)||caseId<1||caseId>examples.length||
      !Number.isFinite(cost)||cost<0||typeof eligible!=='boolean'||
      total!==examples[caseId-1].parts.length||!Number.isInteger(coverage)||coverage<0||coverage>total)
      throw Error('Invalid benchmark row.')
    if(!runs.has(config))runs.set(config,{config,seen:new Set(),accepted:0,hits:0,cost:0})
    const run=runs.get(config)
    if(run.seen.has(caseId))throw Error('Duplicate case for a configuration.')
    run.seen.add(caseId)
    run.cost+=cost
    if(eligible){
      run.accepted++
      run.hits+=coverage
    }
  }
  const complete=[...runs.values()]
  if(complete.some(run=>run.seen.size!==examples.length))throw Error('Incomplete benchmark run.')
  return complete.filter(run=>run.accepted>0)
    .sort((a,b)=>b.accepted-a.accepted||b.hits-a.hits||
      Math.round(a.cost*1e8)-Math.round(b.cost*1e8)||a.config.localeCompare(b.config))
    .slice(0,count).map(run=>run.config)
}
