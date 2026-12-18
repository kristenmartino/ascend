import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleJobs,sampleProfile} from '../sample-data.mjs'
import {prepare} from './package.mjs'
import {reviewDraft,workshop,writerPacket} from './desktop.mjs'

function scenario(){
  const ctx=prepare({profile:structuredClone(sampleProfile),job:sampleJobs[0],questions:[{label:'How did customer feedback inform your priorities?',limit:350}]})
  ctx.profile.jobs[0].name='Orchard, Inc.'
  ctx.strategy.questions[0].ids=['accuracy']
  const setup=(id,text,limits=[])=>{
    const e=ctx.evidence.find(x=>x.id===id)
    Object.assign(e,{text,limits,contribution:'personal',employer:ctx.profile.jobs.find(j=>j.id===e.job).name})
    Object.assign(ctx.profile.items.find(x=>x.id===id),e)
    return e
  }
  const discovery=setup('accuracy','Conducted regular discovery conversations with internal customers in Dispatch and Support to understand their pain points, identify needed enhancements, and help prioritize platform work.')
  const feature=setup('mapping','Developed and tested customer-facing scheduling features in Ruby; helped document releases.',['Product was internal-customer-facing.'])
  const report=setup('report',ctx.evidence.find(e=>e.id==='report').text)
  const first={resume:report.employer+'\n• '+report.text+'\n\n'+feature.employer+'\n• '+feature.text,
    coverLetter:'I built Power BI reports for store managers to compare sales with weekly targets and investigate returns.',
    answers:[writerPacket(ctx).evidence.find(e=>e.id===discovery.id).firstPerson],
    notes:{letterIds:['report'],answerIds:[['accuracy']],gaps:[]}}
  const revision=structuredClone(first)
  revision.resume=revision.resume.replace('customer-facing scheduling features','scheduling features for internal customers')
  revision.answers=['At Orchard, I spoke regularly with internal customers in Dispatch and Support. I used their descriptions of pain points to identify needed enhancements and help prioritize platform work.']
  const run=(audit=pass)=>workshop(ctx,{write:()=>first,critique:()=>'Clarify the audience.',revise:()=>revision,
    correct:()=>assert.fail('No paid correction'),audit})
  return {ctx,first,revision,feature,discovery,run}
}
const pass=({passages})=>passages.map(({part,sources})=>({part,supported:true,complete:true,reason:'Checked source.',
  citations:sources.map(({id,text})=>({id,quote:text}))}))

test('restore each source independently, then audit the actual edited answer and render the internal scope',async()=>{
  for(const mode of ['both','answer','bullet']){
    const {ctx,first,revision,run,feature}=scenario()
    if(mode==='answer')revision.resume=first.resume
    if(mode==='bullet')revision.answers=first.answers
    const before=structuredClone(revision)
    assert.equal(reviewDraft(ctx,revision).flags.length,mode==='both'?2:1)
    const expected=revision.answers[0].replace('At Orchard, ','')
    let count=0
    const result=await run(p=>{
      count++
      assert.equal(p.passages.find(x=>x.part==='answer 1').text,expected)
      return pass(p)
    })
    assert.deepEqual(result.flags,[])
    assert.equal(count,1)
    assert.equal(result.status,'human review required')
    assert.equal(result.draft.answers[0],expected)
    assert.ok(result.draft.resume.includes('Internal customers — '+feature.text))
    assert.equal(result.draft.resume.split(feature.text).length,2)
    assert.deepEqual(revision,before)
  }
})

test('nearby changes cannot recover a draft with unsupported attribution or scope',async()=>{
  const cases=[
    s=>s.revision.resume=s.revision.resume.replace('internal','external'),
    s=>s.revision.resume=s.revision.resume.replace('helped document','owned'),
    s=>s.revision.resume=s.revision.resume.replace(s.feature.employer,'Orchard, Inc.'),
    s=>s.first.resume=s.first.resume.replace('Ruby','Python'),
    s=>s.feature.limits=[],
    s=>s.ctx.profile.jobs.push({...s.ctx.profile.jobs[1],id:'another'}),
    s=>s.ctx.profile.jobs.push({name:'Orchard',id:'other'}),
    s=>s.ctx.profile.jobs.push({name:'Orchard Group',id:'another'}),
    ...['Which employer did you work for?', 'At which firm did you conduct the interviews?',
      'Who did you work for and how did you prioritize?', 'Who employed you when you gathered feedback?',
      'Which business employed you?', 'How did you prioritize, and at which firm?',
      'For whom did you gather feedback?', 'Describe the business and its priorities.']
      .map(label=>s=>s.ctx.strategy.questions[0].label=label),
    s=>s.first.notes.answerIds=[['report']],
    s=>s.first.answers[0]='I spoke to users.',
    s=>s.discovery.contribution='team',
    s=>s.discovery.others='Others owned prioritization.',
    ...[['Orchard','Lake'],['internal','external'],['Dispatch','Marketing'],['regularly','daily'],
      ['spoke regularly with','led interviews with'],['help prioritize','own'],['work.','work. I cut costs by 50%.']]
      .map(([a,b])=>s=>s.revision.answers[0]=s.revision.answers[0].replace(a,b))
  ]
  for(const [i,change] of cases.entries()){
    const s=scenario()
    change(s)
    const result=await workshop(s.ctx,{write:()=>s.first,critique:()=>'Review',revise:()=>s.revision,
      audit:()=>assert.fail('Unexpected audit '+i)})
    assert.equal(result.draft,null,String(i))
    assert.ok(result.flags.length,String(i))
  }
})
test('the audit can still veto the repaired answer',async()=>{
  const {run}=scenario()
  const result=await run(packet=>pass(packet).map(row=>({...row,supported:row.part!=='answer 1'})))
  assert.equal(result.draft,null)
  assert.ok(result.flags.length)
})

test('a second job at the same legal employer does not change the selected discovery source',async()=>{
  const {ctx,run,discovery}=scenario()
  ctx.profile.jobs.push({...ctx.profile.jobs[0],title:'Service Director',id:'older'})
  const result=await run(packet=>{
    const answer=packet.passages.find(p=>p.part==='answer 1')
    assert.deepEqual(answer.sources.map(x=>x.id),[discovery.id])
    assert.ok(!answer.text.includes('Director'))
    return pass(packet)
  })
  assert.deepEqual(result.flags,[])
  assert.deepEqual(result.notes.answerIds,[[discovery.id]])
  assert.deepEqual(result.restored,['answer 1','résumé'])
})
