import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleJobs,sampleProfile} from '../sample-data.mjs'
import {prepare} from './package.mjs'
import {verifiedResume} from './resume.mjs'

const job=sampleJobs[0]
const source=id=>sampleProfile.items.find(i=>i.id===id).text
const bullets=text=>text.split('\n').filter(line=>line.startsWith('• ')).map(line=>line.slice(2))

test('the preferred reviewed example leads once, with relevant skills and no borrowed summary',()=>{
  const profile={...structuredClone(sampleProfile),contact:'A. Taylor\nalex@example.invalid'}
  const ctx=prepare({profile,job,preferredId:'accuracy'})
  ctx.plan.family.opening='Unverified claim'
  const before=JSON.stringify(ctx)
  const ids=Object.freeze(['report','accuracy','launch'])
  const text=verifiedResume(ctx,ids)
  assert.ok(text.startsWith(profile.contact+'\n\nBI DEVELOPER\n\nSKILLS\nSQL  •  Power BI\n'))
  assert.deepEqual(bullets(text),['accuracy','report','launch'].map(source))
  for(const id of ids)assert.equal(text.split(source(id)).length,2)
  assert.doesNotMatch(text,/Unverified claim|Customer onboarding/)
  assert.ok(!text.includes(ctx.plan.family.theme))
  assert.equal(JSON.stringify(ctx),before)
})

test('an older lead keeps its entire dated role together without repeating the employer',()=>{
  const ctx=prepare({profile:sampleProfile,job})
  const text=verifiedResume(ctx,['launch','report','mapping'])
  const [top,timeline]=text.split('\n\nADDITIONAL EXPERIENCE\n\n')
  assert.ok(top.includes('Example Logistics\nImplementation Analyst  |  09/2020 – 04/2023\n• '+source('launch')+'\n• '+source('mapping')))
  assert.equal(text.split('Example Logistics').length,2)
  assert.deepEqual(bullets(text),['launch','mapping','report'].map(source))
  assert.equal(timeline.split('\n\n')[0],'Example Retail\nReporting Analyst  |  05/2023 – Present\n• '+source('report'))
})

test('an omitted preference never expands evidence, skills, or employment history',()=>{
  const profile={...sampleProfile,contact:'alex@example.invalid'}
  const ctx=prepare({profile,job,preferredId:'accuracy'})
  const text=verifiedResume(ctx,['report'])
  assert.ok(text.startsWith('Alex Taylor\nalex@example.invalid\n'))
  assert.deepEqual(bullets(text),[source('report')])
  assert.doesNotMatch(text,/SQL|warehouse records|Logistics/)
})

test('an independent lead appears once with complete scope and portfolio-only skill attribution',()=>{
  const profile=structuredClone(sampleProfile)
  profile.jobs.push({id:'EMP-INDEPENDENT',name:'Independent projects',title:'Research portfolio',start:'2025-05',end:null})
  const example=profile.items.find(i=>i.id==='accuracy')
  example.job='EMP-INDEPENDENT'
  example.text='Simulation: '+example.text+' Tested only on fictional records.'
  const ctx=prepare({profile,job,preferredId:'accuracy'})
  const text=verifiedResume(ctx,['report','accuracy'])
  const [top,timeline]=text.split('\n\nEXPERIENCE\n\n')
  assert.ok(top.includes('Independent project — '+example.text))
  assert.equal(text.split(example.text).length,2)
  assert.match(top,/SKILLS\nPower BI\nPortfolio projects — SQL$/)
  assert.ok(top.includes('Independent projects\nResearch portfolio  |  05/2025 – Present'))
  assert.doesNotMatch(timeline,/Independent projects/)
  assert.deepEqual(bullets(timeline),[source('report')])
})

test('retain selected credentials, topics and course projects separate from work',()=>{
  const ctx=prepare({profile:structuredClone(sampleProfile),job})
  ctx.profile.education.push('Selected program','Omitted program')
  ctx.plan.learning={
    credentials:[{label:'Selected program',selected:true},{label:'Omitted program',selected:false}],
    subjects:[{label:'Queue theory',selected:true},{label:'Omitted topic',selected:false}],
    projects:[{name:'Simulation',text:'Compared fictional queues.',selected:true},{name:'Omitted project',selected:false}]
  }
  const text=verifiedResume(ctx,['report'])
  assert.ok(text.endsWith('SELECTED COURSE PROJECTS\n• Simulation — Compared fictional queues.\n\n'+
    'EDUCATION & CREDENTIALS\nB.S., Information Systems\nSelected program\nSelected coursework — Queue theory'))
  assert.doesNotMatch(text,/Omitted/)
})

test('BI analyst heading avoids a different title and requires selected revenue evidence',()=>{
  const profile=structuredClone(sampleProfile)
  const ctx=prepare({profile,job})
  ctx.role.title='Business Intelligence Analyst'
  ctx.role.description='Help Finance check revenue reporting.'
  const report=ctx.profile.items.find(i=>i.id==='report')
  report.text='Built revenue reporting for Finance.'
  const heading=ids=>verifiedResume(ctx,ids).split('\n\n')[1]
  assert.equal(heading(['accuracy']),'BUSINESS INTELLIGENCE')
  assert.equal(heading(['report','accuracy']),'BUSINESS INTELLIGENCE AND REVENUE REPORTING')
  report.text='Built revenue reporting with synthetic data.'
  assert.equal(heading(['report']),'BUSINESS INTELLIGENCE')
  ctx.role.title='BI Developer'
  assert.equal(heading(['report']),'BI DEVELOPER')
})

test('a checked job priority leads a simulation without adding sources or overriding a choice',()=>{
  const profile=structuredClone(sampleProfile)
  profile.jobs.unshift({id:'EMP-INDEPENDENT',name:'Independent projects',title:'Portfolio',start:'2025-05'})
  const demo=profile.items.find(i=>i.id==='accuracy')
  demo.job='EMP-INDEPENDENT'
  demo.text='Simulation with synthetic data: '+demo.text
  const ctx=prepare({profile,job})
  ctx.strategy.priorities=[{ids:['launch']},{ids:['report']}]
  const ids=Object.freeze(['accuracy','report','launch','mapping'])
  const text=verifiedResume(ctx,ids)
  assert.deepEqual(bullets(text),[source('launch'),source('mapping'),demo.text,source('report')])
  assert.equal(text.split(demo.text).length,2)
  assert.match(text,/Example Logistics[\s\S]+ADDITIONAL EXPERIENCE[\s\S]+Independent projects/)
  assert.ok(verifiedResume(ctx,['accuracy','mapping']).includes('Independent project — '+demo.text))
  ctx.strategy.preferredId='accuracy'
  assert.ok(verifiedResume(ctx,ids).includes('Independent project — '+demo.text))
  ctx.strategy.preferredId='report'
  assert.equal(bullets(verifiedResume(ctx,ids))[0],source('report'))
})
