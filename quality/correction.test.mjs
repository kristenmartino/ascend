import test from 'node:test'
import assert from 'node:assert/strict'
import {prepare} from './package.mjs'
import {workshop} from './desktop.mjs'
import {sampleJobs,sampleProfile} from '../sample-data.mjs'
const job={...sampleJobs[0],resume:'MANUAL',answers:'PRIVATE',notes:'HISTORY',versions:[{resume:'OLDER'}]}
const input={profile:sampleProfile,job,questions:[{label:'Describe a project where you used SQL to check sales reports.',limit:250}]}
const audit=({passages})=>passages.map(({part,sources})=>({part,supported:true,complete:true,reason:'Checked source.',
  citations:sources.map(({id,text})=>({id,quote:text}))}))
const draft={resume:'[CONTACT]\n• '+sampleProfile.items[0].text,coverLetter:'Dear team,\nI built internal reports.\n[NAME]',
  answers:['I used SQL to trace discrepancies.'],notes:{letterIds:['report'],answerIds:[['accuracy']],gaps:[]}}

const bad={...draft,coverLetter:'I increased sales by 40%.'}
const fixed=[{part:'letter',text:draft.coverLetter}]
const run=(revision=bad,callbacks={},ctx=prepare(input))=>workshop(ctx,{
  write:()=>draft,critique:()=>'Check the outcome.',revise:()=>revision,
  correct:()=>fixed,audit,...callbacks})
test('one correction sees only flagged copy and its sources, and the final reviewer sees the corrected draft',async()=>{
  const stages=[]
  const result=await run(bad,{correct:p=>{
    stages.push('correct')
    assert.deepEqual(p.passages.map(x=>x.part),['letter'])
    assert.deepEqual(p.passages[0].sources.map(e=>e.id),['report'])
    assert.match(p.passages[0].checks[0],/40%/)
    assert.doesNotMatch(JSON.stringify(p),/MANUAL|PRIVATE|OLDER|HISTORY|alex@example|Alex Taylor|I used SQL to trace/)
    p.passages[0].part='answer 1'
    return fixed
  },audit:p=>{
    stages.push('audit')
    assert.deepEqual(p.passages.map(x=>x.text),[draft.coverLetter,...draft.answers])
    return audit(p)
  }})
  assert.deepEqual(stages,['correct','audit'])
  assert.deepEqual(result.corrected,['letter'])
  assert.deepEqual(result.notes,draft.notes)
  assert.deepEqual(result.draft.answers,draft.answers)
  assert.equal(result.draft.resume,(await run(draft)).draft.resume)
})
test('structural errors and a clean revision never trigger a correction',async()=>{
  const correct=()=>assert.fail('unexpected correction')
  assert.ok((await run(draft,{correct})).draft)
  for(const invalid of [{...bad,notes:{...draft.notes,letterIds:['missing']}},
    {...bad,notes:{...draft.notes,answerIds:[['missing']]}},
    {...bad,resume:'• I ran a team.'},{...bad,answers:[]}]){
    assert.equal((await run(invalid,{correct})).draft,null)
  }
})
test('no retry or audit for malformed, partial, uncorrected or still unsupported replacements',async()=>{
  for(const rows of [undefined,{},[],[...fixed,...fixed],[{...fixed[0],letterIds:[]}],
    [{...fixed[0],part:'answer 1'}],[{part:'letter',text:bad.coverLetter}],
    [{part:'letter',text:'I increased sales by 60%.'}]]){
    let count=0
    const result=await run(bad,{correct:()=>{count++;return rows},audit:()=>assert.fail()})
    assert.equal(count,1)
    assert.equal(result.draft,null)
    assert.ok(result.flags.length)
  }
  assert.equal((await run(bad,{correct:undefined})).draft,null)
})
test('final vetoes are binding even after successful corrections',async()=>{
  for(const revision of [bad,draft]){
    let count=0
    const r=await run(revision,{correct:()=>{count++;return fixed},audit:p=>audit(p).map(x=>({...x,supported:false}))})
    assert.equal(r.draft,null)
    assert.equal(count,revision===bad?1:0)
  }
  assert.equal((await run(bad,{audit:undefined})).draft,null)
})
test('answer repair preserves citation scope, question and limit',async()=>{
  const long={...draft,answers:['I used SQL. '.repeat(25)]}
  const r=await run(long,{correct:({passages:[p]})=>{
    assert.equal(p.question,input.questions[0].label)
    assert.equal(p.limit,250)
    assert.deepEqual(p.sources.map(e=>e.id),['accuracy'])
    return [{part:p.part,text:draft.answers[0]}]
  }})
  assert.deepEqual(r.draft.answers,draft.answers)
  assert.deepEqual(r.corrected,['answer 1'])
})
test('changing context or cancelling during correction discards the response',async()=>{
  const c=prepare(structuredClone(input))
  await assert.rejects(run(bad,{correct:()=>{c.role.title='Changed';return fixed}},c),/Application changed/)
  const ac=new AbortController()
  await assert.rejects(run(bad,{signal:ac.signal,correct:()=>{ac.abort();return fixed}}),/abort/i)
})
