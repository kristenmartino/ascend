import assert from 'node:assert/strict'
import test from 'node:test'
import {sampleJobs,sampleProfile} from '../sample-data.mjs'
import {prepare} from './package.mjs'
import {routedPackage} from './on-device.mjs'
import {createRouter} from '../routing/models.mjs'

const letter='Dear team,\nI built internal reports.\n[NAME]'
const draft={resume:'[CONTACT]\n• '+sampleProfile.items[0].text,
  coverLetter:letter.replace('[NAME]','Your team is improving both workflows.\n[NAME]'),
  answers:['I used SQL to trace discrepancies.'],
  notes:{letterIds:['report'],answerIds:[['accuracy']],gaps:[]}}
const question={label:'Describe a project where you used SQL to check sales reports.',limit:250}
const approved=[{part:'letter',text:letter}]
const reason='The posting does not establish either specific workflow.'
const run=async({replace=()=>approved,verdict=rows=>rows,initial=false,abort=false,stale=false}={})=>{
  const ctx=prepare({profile:sampleProfile,job:sampleJobs[0],questions:[question]})
  const ac=new AbortController(),steps=[],audits=[],edits=[]
  const respond=(stage,input)=>{
    steps.push(stage)
    if(stage==='critic')return 'Keep the example.'
    if(stage==='writer'||stage==='revision')return initial?{...draft,coverLetter:'I increased revenue by 30%.'}:draft
    if(stage==='correction'){
      if(initial&&!audits.length)return [{part:'letter',text:draft.coverLetter}]
      edits.push(input)
      if(abort)ac.abort()
      if(stale)ctx.role.title='Changed title'
      return replace(input)
    }
    assert.equal(stage,'audit')
    audits.push(input)
    const rows=input.passages.map(({part,records},i)=>({part,reviewId:input.reviewId,
      supported:audits.length>1||i!==0,complete:true,reason:i===0&&audits.length===1?reason:'Checked.',
      references:Object.fromEntries(records.flatMap(r=>Object.keys(r.evidence).map(k=>[k,true])))}))
    return {rows:verdict(rows,audits)}
  }
  const models=createRouter({connectors:['high','medium'].map(effort=>({model:'gpt-6.3-astra',effort,
    open:({persona})=>({prompt:body=>{const out=respond(persona,JSON.parse(body))
      return typeof out==='string'?out:JSON.stringify(out)},destroy(){}})}))})
  return {result:await routedPackage(ctx,models,ac.signal),steps,audits,edits}
}

test('hosted factual objection gets one focused edit and fresh full review even after an earlier correction',async()=>{
  for(const initial of [false,true]){
    const {result,steps,edits,audits}=await run({initial})
    assert.deepEqual(steps,['writer','critic','revision',...(initial?['correction']:[]),'audit','correction','audit'])
    assert.deepEqual(edits[0].passages.map(p=>p.part),['letter'])
    assert.deepEqual(edits[0].passages[0].sources.map(s=>s.id),['report'])
    assert.ok(edits[0].passages[0].checks.includes(reason))
    assert.doesNotMatch(JSON.stringify(edits),/I used SQL to trace|alex@example/)
    assert.notEqual(audits[0].reviewId,audits[1].reviewId)
    assert.deepEqual(audits[1].passages.map(p=>p.text),[letter,...draft.answers])
    assert.doesNotMatch(JSON.stringify(audits[1]),/either specific workflow|improving both workflows|Keep the example/)
    assert.deepEqual(result.notes,draft.notes)
    assert.deepEqual(result.draft.answers,draft.answers)
    assert.deepEqual(result.rechecked,['letter'])
  }
})

test('multiple unsupported passages keep their own evidence and field limits',async()=>{
  const {result,edits}=await run({verdict:(rows,history)=>history.length>1?rows:rows.map(r=>({...r,supported:false})),
    replace:()=>[...approved,{part:'answer 1',text:'I used SQL to trace discrepancies. '.repeat(9)}]})
  assert.equal(edits.length,1)
  assert.equal(edits[0].passages[1].limit,250)
  assert.deepEqual(edits[0].passages[1].sources.map(s=>s.id),['accuracy'])
  assert.equal(result.draft,null)
  assert.match(result.flags[0],/Shorten answer 1/)
  const answer='I used SQL to trace discrepancies between warehouse records and sales reports, then added checks for duplicate returns.'
  const valid=await run({verdict:(rows,h)=>h.length>1?rows:rows.map(r=>({...r,supported:false})),
    replace:()=>[...approved,{part:'answer 1',text:answer}]})
  assert.deepEqual(valid.result.draft.answers,[answer])
  assert.deepEqual(valid.result.rechecked,['letter','answer 1'])
})

test('a new veto, stale review or missing citation after correction ends the run',async()=>{
  for(const change of [(r)=>({...r,supported:false}),(r,h)=>({...r,reviewId:h[0].reviewId}),
    r=>({...r,references:{P1E1:false}}),r=>({...r,complete:false})]){
    const {result,edits,audits}=await run({verdict:(rows,h)=>h.length===1?rows:[change(rows[0],h),rows[1]]})
    assert.equal(edits.length,1)
    assert.equal(audits.length,2)
    assert.equal(result.draft,null)
  }
})
test('malformed reviews and evidence-only or completeness-only failures do not trigger paid fixes',async()=>{
  for(const verdict of [()=>[],rows=>[rows[0]],rows=>[rows[0],null],
    rows=>[{...rows[0],supported:'false'},rows[1]],rows=>[{...rows[0],reason:''},rows[1]],
    rows=>[{...rows[0],supported:true,complete:false},rows[1]],
    rows=>[{...rows[0],supported:true,references:{P1E1:false}},rows[1]]]){
    const {result,steps}=await run({verdict})
    assert.equal(result.draft,null)
    assert.deepEqual(steps,['writer','critic','revision','audit'])
  }
})
test('bad edits, cancellation and stale context do not trigger a second review',async()=>{
  for(const replacement of [[],[{part:'letter',text:draft.coverLetter}],[{part:'answer 1',text:letter}],
    [{part:'letter',text:'I increased revenue by 60%.'}],[{part:'letter',text:letter,notes:{}}]]){
    const {result,audits,edits}=await run({replace:()=>replacement})
    assert.equal(result.draft,null)
    assert.equal(edits.length,1)
    assert.equal(audits.length,1)
  }
  await assert.rejects(run({abort:true}),/abort/i)
  await assert.rejects(run({stale:true}),/Application changed/)
})
