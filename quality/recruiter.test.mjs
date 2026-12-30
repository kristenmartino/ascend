import test from 'node:test'
import assert from 'node:assert/strict'
import {lens,proposedTitle,recruiterRead,workPriority} from './recruiter.mjs'
import {editionStamp} from './independent-preview.mjs'
import {instructions} from './desktop.mjs'
import {strategyTask,planAuditTask} from './application-plan.mjs'
const role={title:'Cloud Financial Analyst',description:'Analyze cloud spend and cost drivers.'}
const j={id:'EMP-INDEPENDENT',name:'Independent studio',title:'Founder & Product Lead',end:null}
const sample={jobs:[j],items:[{job:j.id,text:'Reduced model costs and built a forecasting tool.'}]}
const draft='Private name\nprivate address\n\nANALYST\n\nBuilds reports.\n\nIndependent studio\nFounder & Product Lead  |  2025 – Present\n• Cut model costs 80% per lookup.\n• Improved precision from 71.2% to 72.5%.'
test('review asks about scale, business decision, buried fit and material gaps without copying applicant text',()=>{
 const notes=recruiterRead(draft,role,sample).join(' ')
 for(const phrase of ['opening','product function','savings','precision','infrastructure'])assert.ok(notes.includes(phrase))
 assert.doesNotMatch(notes,/private|address|71.2/i)
 assert.deepEqual(recruiterRead('',role),[])
})
test('a posting cannot award a title, promote a prior role or change the profile',()=>{
 const copy=structuredClone(sample)
 assert.equal(proposedTitle(j,role,sample.items),'Product Lead — Cost Analysis & Forecasting')
 for(const edit of [{id:'elsewhere'},{end:'2023-05'},{title:'Intern'}])assert.equal(proposedTitle({...j,...edit},role,sample.items),null)
 for(const text of ['Forecast sales','Planned to reduce costs and build a forecast','Costs only'])assert.equal(proposedTitle(j,role,[{job:j.id,text}]),null)
 assert.equal(lens({...role,description:'Great benefits'}),null)
 assert.equal(lens({...role,title:'Systems analyst and FinOps',description:'requirements and cloud spend'}),null)
 assert.deepEqual(sample,copy)
})
test('related commercial evidence outranks incidental projects without asserting partner ownership',()=>{
 const job={title:'Sales Operations',description:'Analyze partner pipeline'}
 const t=lens(job)
 const work={text:'Managed bookings and revenue reporting for Sales.'}
 assert.ok(workPriority(t,work)>0)
 assert.equal(workPriority(t,{...work,job:j.id}),0)
 assert.equal(workPriority(t,{text:'Planned sales bookings report'}),0)
 assert.match(recruiterRead(draft,job,sample).join(' '),/partner reporting/)
})
test('source, title, selection and wording drift invalidate a local edition',()=>{
 const kit={require:[/cost/],summary:'Reviewed wording',employment:['one']}
 const hash=editionStamp(sample,kit)
 for(const edit of [{summary:'New'},{employment:[]},{require:[/anything/]}])assert.notEqual(editionStamp(sample,{...kit,...edit}),hash)
 assert.notEqual(editionStamp({...sample,items:[]},kit),hash)
 assert.notEqual(editionStamp({...sample,jobs:[]},kit),hash)
})
test('review and revision address the recruiter independently of the factual audit',()=>{
 assert.match(instructions.reviewer,/as a recruiter/)
 for(const text of [strategyTask,instructions.writer,instructions.revise])assert.match(text,/per-unit costs/)
 assert.doesNotMatch(planAuditTask,/as a recruiter|per-unit costs/)
})

test('only show a functional subtitle for current, visible records of both duties',()=>{
 const items=[{job:j.id,text:'Reduced model costs.'},{job:j.id,text:'Developed a forecasting tool.'}]
 const body=draft+'\n• '+items[0].text
 assert.doesNotMatch(recruiterRead(body,role,{jobs:[j],items}).join(' '),/Cost Analysis & Forecasting/)
 assert.match(recruiterRead(body+'\n• '+items[1].text,role,{jobs:[j],items}).join(' '),/Cost Analysis & Forecasting/)
 assert.ok(workPriority(lens(role),items[0])>0)
})

test('past-tense decisions count only when they precede the first amount',()=>{
 for(const verb of ['Built','Developed','Led','Designed','Directed']){
   const action=draft.replace('Cut model costs 80%',verb+' a revision that cut model costs 80%')
   assert.doesNotMatch(recruiterRead(action,role,sample).join(' '),/before the first savings figure/)
 }
 assert.match(recruiterRead(draft.replace('per lookup.','per lookup. Directed a revision.'),role,sample).join(' '),/before the first savings figure/)
})
