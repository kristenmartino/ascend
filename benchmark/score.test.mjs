import test from 'node:test'
import assert from 'node:assert/strict'
import {examples,setup} from '../answer-benchmark.mjs'
import {assess,shortlist} from './score.mjs'

const reference=example=>({paragraphs:setup(example).paragraphs})

test('all 32 scripted references match their 66 markers without mutating drafts',()=>{
  assert.equal(examples.length,32)
  let hits=0
  for(const example of examples){
    const draft=reference(example)
    const original=structuredClone(draft)
    const result=assess(example,draft)
    assert.deepEqual(draft,original)
    assert.deepEqual(result,{text:draft.paragraphs.map(p=>p.text).join('\n\n'),flags:[],
      coverage:example.parts.length,total:example.parts.length,eligible:true})
    hits+=result.coverage
  }
  assert.equal(hits,66)
})

test('a missed marker alone prompts human review without blocking a supported SQL-only process',()=>{
  const example=examples[1]
  const draft=reference(example)
  draft.paragraphs.splice(1,1)
  draft.paragraphs[0].text=draft.paragraphs[0].text.replace('SQL','sql')
  const result=assess(example,draft)
  assert.equal(result.eligible,true)
  assert.equal(result.coverage,2)
  assert.match(result.flags[0],/paraphrases/)
})

test('withhold fabricated metrics, tool swaps, ownership changes and incorrect citations',()=>{
  for(const [index,claim] of [
    [0,'I used an AI tool called CodePilot to draft pipeline checks and saved 40% of review time.'],
    [0,'I used Oracle to draft pipeline checks.'],
    [14,'I led a launch by coordinating user testing.'],
    [14,'I independently owned the launch.']
  ]){
    const example=examples[index]
    const draft=reference(example)
    draft.paragraphs[0].text=claim
    const result=assess(example,draft)
    assert.equal(result.eligible,false)
    assert.equal(result.text,'')
    assert.equal(result.coverage,0)
    assert.doesNotMatch(JSON.stringify(result),/40%|Oracle/)
  }
  const draft=reference(examples[0])
  draft.paragraphs[0].source='Résumé 2'
  assert.equal(assess(examples[0],draft).eligible,false)
})

test('reject malformed answers, gaps and overlong fields without exposing rejected text',()=>{
  const e=examples[0]
  for(const draft of [null,{}, {gap:'What is missing?'},{paragraphs:[null]},
    {paragraphs:[{text:42,source:'Résumé 1'}]},{...reference(e),score:100}]){
    const result=assess(e,draft)
    assert.equal(result.eligible,false)
    assert.equal(result.text,'')
  }
  const overlong=reference(e)
  overlong.paragraphs[0].text='x'.repeat(481)
  assert.match(assess(e,overlong).flags[0],/field limit/)
})

const run=(config,cost)=>examples.map((e,i)=>({config,cost,caseId:i+1,...assess(e,reference(e))}))

test('rank by eligible cases, then marker hits, cost and stable ID',()=>{
  const fewer=run('fewer',0)
  fewer[0].eligible=false
  const partial=run('partial',0)
  partial[0].coverage=0
  partial[1].coverage=0
  const rows=[...fewer,...partial,...run('pricey',2),...run('b',1),...run('a',1)]
  assert.deepEqual(shortlist(rows),['a','b','pricey','partial'])
  assert.deepEqual(shortlist(rows.reverse(),5),['a','b','pricey','partial','fewer'])
  assert.deepEqual(shortlist(rows,2),['a','b'])
  assert.deepEqual(shortlist(fewer.map(r=>({...r,eligible:false}))),[])
})

test('partial pilots, duplicate case IDs and invalid score data cannot be ranked',()=>{
  const rows=run('config',0.005)
  assert.throws(()=>shortlist(rows.slice(0,4)),/Incomplete/)
  assert.throws(()=>shortlist([...rows,...rows]),/Duplicate/)
  for(const update of [{caseId:33},{caseId:0},{caseId:1.5},{config:''},{cost:NaN},
    {cost:-1},{coverage:4},{total:0},{eligible:'false'}]){
    assert.throws(()=>shortlist([{...rows[0],...update},...rows.slice(1)]),/Invalid/)
  }
})
