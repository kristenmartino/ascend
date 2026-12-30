import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'
import {careerRules} from '../career-brief.mjs'
import {compose,planDraft,instructions as choose} from '../tailor.mjs'
import {sections} from '../resume-sections.mjs'
import {coverageExamples} from './resume.mjs'
import {strategyTask,planAuditTask} from './application-plan.mjs'
import {boundedBrief} from './hosted-strategy.mjs'
import {correctionTask} from './correction.mjs'
import {instructions} from './desktop.mjs'
import {strengths,scope,critique,projectOrder} from './work-evidence.mjs'

const current='EMP-INDEPENDENT'
const role={...sampleJobs[0],title:'Systems analyst',description:'Define requirements, investigate reconciliation discrepancies, validate records and test changes ahead of release.'}
const project=(id,text)=>({id,job:current,variant:id+'-v1',text,topics:[],limits:['No client implementation'],contribution:'AI-assisted'})
const recon=project('recon','Designed reconciliation checks to flag discrepancies in synthetic data.')
const spec=project('spec','Defined acceptance criteria for refund workflows.')
const plans=project('plans','Planned to build reconciliation checks.')
const profile={...sampleProfile,jobs:[{id:current,name:'Independent projects',title:'Designer',start:'2025-01',end:null},...sampleProfile.jobs],
  items:[...sampleProfile.items,recon,spec,plans]}

test('rank repeatable work by actual actions, disregarding headings, plans, topics and credentials',()=>{
  const alt=project('other','Built a validation check.')
  const title={...project('title','Reconciliation: Built a calendar.'),topics:['requirements','release'],limits:['Testing only']}
  const past={...recon,job:'earlier',id:'earlier'}
  assert.deepEqual(projectOrder([alt,past,title,plans,spec,recon],role),['recon','other','spec'])
  assert.deepEqual(projectOrder([title,plans],role),[])
  assert.deepEqual(projectOrder([recon,spec],{title:'Photographer',description:'Retouch images.'}),[])
})
test('adjacent financial evidence can add distinct capabilities, news coverage is not a reporting deliverable',()=>{
  const examples=[project('news','Built a news app comparing reporting across publications.'),project('cost','Directed changes to reduce model costs.'),project('table','Built financial data extracts.'),project('plan','Developed forecasting scenarios.')]
  const order=projectOrder(examples,{title:'Financial analyst',description:'Review costs, financial data, reporting and forecasts.'})
  assert.deepEqual(order,['cost','table','plan'])
  assert.deepEqual(projectOrder([project('pipeline','Designed checks for sales pipeline risk.'),...examples],{title:'Sales Operations',description:'Lead the team.'}),['pipeline'])
})
test('directing AI work needs a documented action and matching duty',()=>{
  const items=[project('incidental','Built an AI-assisted calendar.'),project('direct','Directed AI-assisted development of an editor.')]
  assert.deepEqual(projectOrder(items,{title:'Development lead',description:'Guide AI-assisted development.'}),['direct'])
})
test('local composition retains source text, explicit assistance, scope and trace without changing the profile',()=>{
  const before=structuredClone(profile)
  const plan=planDraft(profile,role)
  const {resume,trace}=compose(profile,role,plan)
  for(const item of [recon,spec]){
    assert(resume.includes('AI-assisted project — '+item.text))
    assert(trace.sources.some(i=>i.id===item.id&&i.variant===item.variant))
  }
  assert(!resume.includes(plans.text))
  assert(profile.jobs.every(j=>resume.includes(j.name)))
  assert.deepEqual(profile,before)
})
test('single-package coverage uses selected current evidence only with an exact source and spare room',()=>{
  const plan=planDraft(profile,role)
  const evidence=plan.selected.map(i=>({...i,employer:profile.jobs.find(j=>j.id===i.job).name}))
  const ctx={role,profile,plan,evidence}
  const ids=evidence.filter(i=>i.job!==current).map(i=>i.id)
  const extra=coverageExamples(ctx,ids)
  assert.equal(extra.length,1)
  assert.equal(extra[0].job,current)
  for(const key of ['employer','variant','text','job']){
    const other=evidence.map(i=>i.job===current?{...i,[key]:'changed'}:i)
    assert.deepEqual(coverageExamples({...ctx,evidence:other},ids),[])
  }
  assert.deepEqual(coverageExamples(ctx,[...ids,extra[0].id]),[])
  assert.deepEqual(coverageExamples({...ctx,plan:{...plan,fullTimeline:false}},ids),[])
  assert.deepEqual(coverageExamples(ctx,Array(7).fill(ids[0])),[])
})
test('bounded hosted brief retains source limits and employment-only skill checks under the original cap',()=>{
  const selected=[...Array.from({length:14},(_,n)=>({...sampleProfile.items[0],id:'work-'+n,text:'Handled intake and filing.'})),recon]
  const evidence=selected.map(i=>({...i,independent:i.job===current}))
  const request={role,evidence,questions:[],skills:[{id:'tool',label:'tool',links:[recon.id]}]}
  const brief=boundedBrief(request,{selected,other:[],skills:[]})
  assert.equal(brief.evidence.length,12)
  assert.deepEqual(brief.evidence.find(i=>i.id===recon.id),evidence.at(-1))
  assert.deepEqual(brief.skills,[])
})
test('writing and critique share evidence rules while the independent audit receives no writing instructions',()=>{
  for(const guide of [instructions.writer,instructions.revise,strategyTask,careerRules,choose])assert(guide.includes(strengths))
  for(const guide of [instructions.writer,instructions.reviewer,instructions.revise,strategyTask,careerRules,correctionTask])assert(guide.includes(scope))
  assert(instructions.reviewer.includes(critique))
  assert.match(sections.project.guide,/directing AI-assisted/)
  assert.match(sections.experience.guide,/decision/)
  for(const rule of [strengths,critique,scope])assert(!planAuditTask.includes(rule))
})

test('an open-ended role alone does not date an individual project',()=>{
  assert.match(strategyTask,/ongoing if its cited record confirms/)
  assert.doesNotMatch(strategyTask,/current independent work|relevant current work/)
  assert.match(critique,/unsupported claims of ongoing work/)
  assert(!planAuditTask.includes(strengths))
})
