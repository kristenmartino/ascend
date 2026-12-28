import assert from 'node:assert/strict'
import test from 'node:test'
import {checkPassage,proposedOnly} from './factual.mjs'
import {auditIssues} from './audit.mjs'
import {reviewEvidence} from './evidence-review.mjs'
import {prepare} from './package.mjs'
import {writerPacket,workshop} from './desktop.mjs'
import {sampleJobs,sampleProfile} from '../sample-data.mjs'

const project={id:'lab',job:'demo',employer:'Independent software projects',
  contribution:'personal, AI-assisted',limits:['Synthetic data only. No production launch.'],
  text:'Transit performance reporting: Built a BI solution using synthetic data, combining maps and route totals to track performance and investigate service gaps.'}
const claim='In an independent transit reporting project using synthetic data and AI assistance, I combined maps and route totals to track performance and investigate service gaps.'
const base=prepare({profile:sampleProfile,job:sampleJobs[0]})
const ctx={...base,evidence:[...base.evidence,project]}
const check=(s,e=project)=>checkPassage({...ctx,evidence:[e]},s,[e.id]).issues

test('project wording is derived from one approved item and keeps the assistance and simulated scope',()=>{
  assert.deepEqual(check(claim),[])
  assert.equal(writerPacket(ctx).evidence.find(e=>e.id==='lab').firstPerson,claim)
  for(const patch of [{contribution:'team'},{employer:'Travel Services'},{others:'Staff built the model.'},
    {text:project.text.replace('synthetic data','real data')},{text:project.text.replace('Built','Tested')}]){
    assert.ok(check(claim,{...project,...patch}).length)
  }
  for(const line of [claim.replace('synthetic data','live data'),claim.replace('AI assistance','no assistance'),
    claim.replace('route totals','SQL queries'),claim.replace('investigate','eliminate'),
    claim+' I deployed it to 30 customers.',claim.replace('independent','client')]){
    assert.ok(check(line).length,line)
  }
})
test('proposed automation as a modifier does not excuse historical actions or results',()=>{
  for(const text of ['I would choose an automated rule.','I would use an automated check to compare totals.',
    'I would compare manual review with an automated rule.'])assert.equal(proposedOnly(text),true,text)
  for(const text of ['I automated a rule.','I would check totals. An automated rule already runs.','I would use a check. I automated the report.',
    'I would choose an automated rule that reduced costs.','I would choose an automated rule I built.',
    'I would choose an automated rule and deployed it.','I would use a rule my team automated.',
    'I would use an automated rule. It improved accuracy.'])assert.equal(proposedOnly(text),false,text)
})
test('a missing attestation identifies the exact local source without overriding the review',async()=>{
  const packet={passages:[{part:'letter',text:claim,sources:[project,{id:'reports',text:'Built team reports.'}]}]}
  const ask=({reviewId})=>[{reviewId,part:'letter',supported:true,complete:true,reason:'Reviewed.',
    references:{P1E1:true,P1E2:false}}]
  const rows=await reviewEvidence(packet,ask)
  assert.deepEqual(rows[0].citations,[])
  assert.match(auditIssues(packet,rows)[0],/letter.*reports.*work/i)
  assert.ok(auditIssues(packet,[{...rows[0],supported:false}])[0].startsWith('Review letter'))
  const others='The manager approved the reports.'
  const withActor={passages:[{part:'letter',text:'I built team reports. '+others,
    sources:[{id:'team',text:'Built team reports.',others}]}]}
  assert.match(auditIssues(withActor,await reviewEvidence(withActor,ask))[0],/team.*other actor/i)
  const unknown=await reviewEvidence(withActor,input=>[{...ask(input)[0],references:{P1E1:true,fake:true}}])
  assert.deepEqual(unknown,[null])
})

test('the released copy must match its source and pass independent review after correction',async()=>{
  const draft={resume:'[CONTACT]\n• '+sampleProfile.items[0].text,
    coverLetter:'Dear team,\nI deployed the system to 90 clients.\n[NAME]',
    answers:[],notes:{letterIds:[project.id],answerIds:[],gaps:[]}}
  const run=({accept=true,wording=claim}={})=>workshop(ctx,{
    write:()=>draft,critique:()=>'Check deployment.',revise:()=>draft,
    correct:({passages:[letter]})=>{
      assert.deepEqual(letter.sources.map(e=>e.firstPerson),[claim])
      return [{part:'letter',text:'Dear team,\n'+wording+'\n[NAME]'}]
    },
    audit:packet=>reviewEvidence(packet,({reviewId,passages:[p]})=>{
      assert.ok(p.text.includes(claim))
      assert.equal(p.records[0].evidence.P1E1.work,project.text)
      return [{reviewId,part:'letter',reason:'Checked against the project.',supported:true,
        complete:true,references:{P1E1:accept}}]
    })})
  const ok=await run()
  assert.ok(ok.draft?.coverLetter.includes(claim))
  assert.equal(ok.auditRows[0].citations[0].quote,project.text)
  assert.equal((await run({accept:false})).draft,null)
  assert.equal((await run({wording:claim.replace('synthetic data','live data')})).draft,null)
})
