import assert from 'node:assert/strict'
import test from 'node:test'
import {sampleJobs,sampleProfile} from '../sample-data.mjs'
import {prepare} from './package.mjs'
import {rewriteGuidance} from './letter-overlap.mjs'
import {projectPurpose,projectStatement,firstPerson} from './phrasing.mjs'
import {checkPassage} from './factual.mjs'
import {repeatedProse} from './editorial.mjs'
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
const run=async({replace=()=>approved,verdict=rows=>rows,initial=false,copy=false,abort=false,stale=false}={})=>{
  const ctx=prepare({profile:sampleProfile,job:sampleJobs[0],questions:[question]})
  const ac=new AbortController(),steps=[],audits=[],edits=[]
  const respond=(stage,input)=>{
    steps.push(stage)
    if(stage==='critic')return 'Keep the example.'
    if(copy&&stage==='revision')return {...draft,coverLetter:copied}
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

const copied='Dear team,\nI built '+sampleProfile.items[0].text.slice(6)+'\n[NAME]'
const pass=rows=>rows.map(r=>({...r,supported:true,reason:'Checked.'}))
test('a supported letter copying the assembled résumé gets one rewrite and a new full audit',async()=>{
  const {result,steps,edits,audits}=await run({copy:true,verdict:pass})
  assert.deepEqual(steps,['writer','critic','revision','audit','correction','audit'])
  assert.equal(edits[0].passages.length,1)
  const [part]=edits[0].passages
  assert.equal(part.part,'letter')
  assert.equal(part.text,copied)
  assert.match(part.checks[0],/repeats 12/)
  assert.equal(part.sources[0].firstPerson,undefined)
  assert.doesNotMatch(JSON.stringify(edits),/I used SQL|alex@example|\[CONTACT\]/)
  assert.notEqual(audits[0].reviewId,audits[1].reviewId)
  assert.deepEqual(audits[1].passages.map(p=>p.text),[letter,...draft.answers])
  assert.equal(result.rewroteLetter,true)
  assert.ok(result.draft.resume.includes(sampleProfile.items[0].text))
  assert.deepEqual(result.draft.answers,draft.answers)
  assert.deepEqual(result.notes,draft.notes)
})

test('overlap and factual objections share the same correction budget',async()=>{
  const {result,edits}=await run({copy:true})
  assert.equal(edits.length,1)
  assert.equal(edits[0].passages.length,1)
  assert.equal(edits[0].passages[0].checks[0],reason)
  assert.equal(result.rewroteLetter,true)
  const changed=await run({replace:()=>[{part:'letter',text:copied}]})
  assert.equal(changed.result.draft,null)
  assert.match(changed.result.flags[0],/repeats 12/)
})

test('persistent overlap, invalid first verdict and stale or failed recheck stay withheld',async()=>{
  const same=await run({copy:true,verdict:pass,replace:()=>[{part:'letter',text:copied.replace('weekly targets','weekly, targets')}]})
  assert.equal(same.result.draft,null)
  assert.equal(same.audits.length,1)
  assert.equal(same.edits.length,1)
  const missing=await run({copy:true,verdict:()=>[]})
  assert.equal(missing.edits.length,0)
  assert.equal(missing.result.draft,null)
  for(const change of [(row,h)=>({...row,reviewId:h[0].reviewId}),row=>({...row,supported:false})]){
    const failed=await run({copy:true,verdict:(rows,h)=>h.length===1?pass(rows):[change(rows[0],h),rows[1]]})
    assert.equal(failed.result.draft,null)
    assert.equal(failed.audits.length,2)
    assert.equal(failed.edits.length,1)
  }
})

test('alternate phrasing keeps project scope and planning purpose without moving the audience',()=>{
  const project={id:'project',employer:'Independent projects',contribution:'personal, AI-assisted',limits:[],
    text:'Inventory reporting: Built a BI solution using synthetic data, combining store records, product categories, and order totals to track returns and investigate seasonal differences.'}
  const planning={id:'planning',contribution:'personal',limits:[],
    text:'Built sales reports for inventory planning, tracking orders, returns, stock, and delivery dates. Developed shipping reports and presented weekly totals to store managers.'}
  const resume=planning.text+'\n'+project.text
  const sources=[{...project,firstPerson:projectStatement(project)},{...planning,firstPerson:firstPerson(planning.text)}]
  const ctx={profile:{jobs:[]},evidence:[project,planning]}
  for(const s of sources)assert.ok(repeatedProse(s.firstPerson,resume))
  rewriteGuidance(ctx,{sources},resume)
  for(const s of sources){
    assert.ok(s.firstPerson)
    assert.ok(!repeatedProse(s.firstPerson,resume))
    assert.deepEqual(checkPassage(ctx,s.firstPerson,[s.id]).issues,[])
  }
  assert.match(sources[0].firstPerson,/^To track returns .* independent inventory reporting project using synthetic data and AI assistance\.$/)
  assert.doesNotMatch(sources[1].firstPerson,/store managers/)
  assert.equal(projectPurpose({...project,contribution:'personal'}),undefined)
  assert.equal(projectPurpose({...project,text:project.text.replace('to track','not to track')}),undefined)
  assert.ok(checkPassage(ctx,sources[0].firstPerson.replace('synthetic data','client data'),['project']).issues.length)
})
