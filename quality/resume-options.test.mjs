import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'
import {checkOptions,optionStamp,hasOptions} from './resume-options.mjs'
import {checkProfile,chooseLearning,subset} from '../tailor.mjs'
import {previewPlan,diversifyWork} from './selection.mjs'
import {originalDraft} from './original.mjs'
import {pickWork} from './independent-work.mjs'
import {strategyRequest} from './application-plan.mjs'
const job={...sampleJobs[0],descriptionKind:'full',title:'Systems Analyst',description:'Translate business requirements into workflow diagrams. Define acceptance criteria. Lead testing and SQL reconciliation for reporting.'}
const p=structuredClone(sampleProfile)
const work='EMP-INDEPENDENT'
p.jobs[0].end='2024-02'
p.jobs.unshift({id:work,name:'Independent',title:'Founder & Product Lead',start:'2024-03',end:null})
p.items.push({id:'tool',variant:'tool-v1',job:work,text:'Defined requirements and designed tests for sales reports with synthetic data.',topics:[],limits:['Synthetic data only'],contribution:'AI-assisted'})
p.library={owner:p.name,stars:[],styles:[],projects:[]}
const row=(type,slot,id,when,text)=>({type,slot,scope:'workflow',ids:[id],when:when.split('/'),text})
const rows=[
 {...row('lead','intro','report','requirements/workflow','Analyst with experience in store reporting.'),heading:'Business systems'},
 row('support','check','accuracy','reporting','Investigated discrepancies in retail data.'),
 {...row('scope','workflow','tool','requirements/workflow','Direct AI-assisted development of reporting tools.'),designOnly:true},
 row('detail','verify','tool','testing','Tested duplicate detection on synthetic data.'),
 row('detail','compare','tool','reconciliation','Compared totals against synthetic control records.'),
 row('detail','backlog','tool','prioritization','Prioritized synthetic test cases for a backlog.'),
 {type:'experience',slot:'rollout',ids:['launch'],when:['workflow']}]
p.library.draftLanguage={schema:1,owner:p.name,rows,stamp:await optionStamp(p,rows)}
const plan=(profile=p,role=job)=>previewPlan(profile,role,'','',{resumeOnly:true})
const run=(profile,role,m)=>originalDraft(profile,role,{...m,learning:chooseLearning(m)},null,
 {independentOnly:true,generate:()=>assert.fail('no model needed')})
test('automatic wording follows duties on an unseen employer, carries citations and leaves source titles alone',async()=>{
 const prior=structuredClone(p)
 checkProfile(p)
 for(const role of [job,{...job,company:'Another name',description:job.description+' Prioritize the backlog.'}]){
  const m=plan(p,role)
  assert(hasOptions(m))
  const result=await run(p,role,m)
  assert(result.resume.includes('Systems Analysis & Testing'))
  assert(result.resume.includes(rows[3].text))
  assert.equal(result.resume.includes(rows[5].text),role!==job)
  assert.deepEqual(result.trace.summary,['report','accuracy'])
  assert(result.trace.independentWork.rows.every(x=>x.mode==='proposed'&&x.ids.includes('tool')))
  assert(!JSON.stringify(result.trace).includes(rows[3].text))
  assert.equal(result.coverLetter,'')
 }
 assert.deepEqual(p,prior)
})
test('local wording does not enter the normal coordinated brief or a manual subset',async()=>{
 const normal=previewPlan(p,job)
 assert(!hasOptions(normal))
 assert(!JSON.stringify(strategyRequest(p,job,normal,null,[])).includes(rows[3].text))
 const m=plan(),part=subset(m,m.selected.filter(i=>i.id!=='tool').map(i=>i.id))
 assert(!hasOptions(part))
 assert(!hasOptions(previewPlan(p,job,'','SQL',{resumeOnly:true})))
 assert(!hasOptions(plan(p,{...job,descriptionKind:'summary'})))
 assert(!hasOptions(plan(p,{...job,description:'Handle billing and phones and greet visitors at the door.'})))
})
test('changed evidence, owner, wording, or posting cannot reuse a prior selection',async()=>{
 const m=plan()
 for(const edit of [q=>q.items[0].text+=' change',q=>q.library.draftLanguage.rows[3].text+=' change',q=>q.library.draftLanguage.owner='Other']){
   const q=structuredClone(p); edit(q)
   await assert.rejects(run(q,job,m),/Recheck/)
 }
 await assert.rejects(run(p,{...job,title:'Systems Analyst II'},m),/Recheck/)
 const q=structuredClone(p)
 q.library.draftLanguage.rows[0].text='A summary.\nAnother section'
 assert.throws(()=>checkOptions(q),/Recheck/)
})
test('unqualified simulation claims and an ambiguous opening fall back',()=>{
 const q=structuredClone(p)
 q.library.draftLanguage.rows[3].text='Tested with actual customers.'
 assert(!hasOptions(plan(q)))
 const r=structuredClone(p)
 r.library.draftLanguage.rows.push({...rows[0],slot:'second'})
 assert(!hasOptions(plan(r)))
})
test('without private phrasing a distinct same-employer test can replace duplicate setup but cannot strand a skill',()=>{
 const entry=(id,text)=>({id,text,limits:[],job:'one',fit:4})
 const a=entry('a','Defined new customer accounts.'),b=entry('b','Reviewed customer account setup.'),c=entry('c','Tested portal access.')
 const m={fullTimeline:true,selected:[a,b],other:[c],skills:[]}
 assert.deepEqual(diversifyWork(m,job).selected,[a,c])
 m.skills=[{links:['b']}]
 assert.equal(diversifyWork(m,job),m)
})
test('release and workflow keywords alone cannot justify cost or electricity projects',()=>{
 for(const text of ['Approved the release after comparing model costs.','Tested release checks on an electricity platform.']){
  assert.deepEqual(pickWork([{item:{id:'w',text,limits:[]},approved:[{text}],personal:text,facts:[]}],
   {...job,description:'Manage workflows, requirements and release checks.'},id=>id),[])
 }
})
function projectProfile(){
 const q=structuredClone(p)
 const pack=q.library.draftLanguage.rows
 for(const r of rows.slice(0,2))pack.push({...r,scope:'rollout',when:['implementation','requirements']})
 for(const r of rows.slice(2,5))pack.push({...r,scope:'rollout',slot:r.type==='scope'?'rollout':r.slot,when:['implementation',...r.when]})
 return q
}
const rollout={...job,title:'Implementation Manager',description:job.description+' Coordinate onboarding and track project scope.'}
test('an explicit rollout opening wins over incidental systems duties when the evidence supports both',async()=>{
 const q=projectProfile(),r=q.library.draftLanguage
 r.stamp=await optionStamp(q,r.rows)
 const m=plan(q,rollout)
 assert(hasOptions(m))
 const out=await run(q,rollout,m)
 assert.equal(out.trace.proposedTitle,'Product Lead — Workflow Design & Testing')
 assert(!out.resume.includes('Implementation Manager'))
 assert(!hasOptions(plan(q,{...rollout,description:job.description})))
 assert(!hasOptions(plan(q,{...rollout,title:'Portfolio Manager'})))
 assert(!hasOptions(plan(q,{...rollout,description:'Coordinate onboarding dates and call office visitors.'})))
})
test('additional work areas cannot authorize an unsupported title, competing scope or a source change',async()=>{
 const q=projectProfile()
 const m=plan(q,rollout)
 assert(hasOptions(m))
 q.items.at(-1).text='Never defined requirements or tests.'
 assert(!hasOptions(plan(q,rollout)))
 await assert.rejects(run(q,rollout,m),/Recheck/)
 const r=projectProfile()
 r.library.draftLanguage.rows.push({...rows[0],when:['onboarding']})
 assert(!hasOptions(plan(r,{...rollout,title:'Implementation Manager, Onboarding'})))
 const changed=projectProfile()
 changed.jobs[0].title='Consultant'
 assert(!hasOptions(plan(changed,rollout)))
})
test('benefits and salary language cannot supply optional payment or clinical activity',async()=>{
 const q=projectProfile()
 q.library.draftLanguage.rows.push({...rows[5],scope:'rollout',when:['payment analysis']})
 const health=' Home office reimbursement and health insurance available.'
 const text=j=>plan(q,j)
 const r=q.library.draftLanguage
 r.stamp=await optionStamp(q,r.rows)
 for(const d of [health,' Analyze claims payments.']){
   const j={...rollout,description:rollout.description+d}
   const out=await run(q,j,text(j))
   assert.equal(out.resume.includes(rows[5].text),d!==health)
 }
})
