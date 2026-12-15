import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile as p, sampleJobs} from './sample-data.mjs'
import {compose,checkProfile,planDraft,writingInput,validateProse,browserWrite,subset,chooseLearning} from './tailor.mjs'
import {workspace,saveJob,blankJob,isSubmitted,weekCount} from './workflow.mjs'
const [job,second]=sampleJobs
const plan=planDraft(p,job)
const input=writingInput(job,plan)
const result={lead:'report',support:'accuracy',approach:'I would compare weekly returns with warehouse records and review discrepancies with store managers before publishing the dashboard.'}
test('uses only valid profile objects with linked, unique evidence',()=>{
 assert.equal(checkProfile(p),p)
 for(const x of [null,[],{}, {...p,items:[...p.items,p.items[0]]},{...p,jobs:[p.jobs[0]]}])assert.throws(()=>checkProfile(x))
 assert.throws(()=>planDraft(p,{...job,description:'SQL only'}))
})
test('matches different jobs and allows role overrides and evidence exclusions',()=>{
 assert.equal(plan.family.id,'bi')
 assert.equal(planDraft(p,second).family.id,'delivery')
 assert.equal(planDraft(p,job,'delivery').family.id,'delivery')
 assert.throws(()=>subset(plan,['report']))
 const reduced=subset(plan,['report','accuracy'])
 const output=compose(p,job,reduced)
 assert.equal(output.trace.sources.length,2)
 assert(!output.resume.includes('Example Logistics'))
 assert(output.resume.includes(p.items[0].text))
 assert(!output.resume.includes('undefined'))
 assert(output.coverLetter.includes(job.company))
})
test('excludes identity, notes, contacts, application history and prior materials from prompts',()=>{
 const prompt=JSON.stringify(writingInput({...job,notes:'PRIVATE',resume:'PRIVATE',answers:'PRIVATE',versions:['PRIVATE'],description:job.description+' mail a@example.com, phone 555.123.1234 or https://example.org'},plan))
 assert(!/PRIVATE|Taylor|example\.org|@|555|example\.com|Example Retail/.test(prompt))
})
test('rejects unknown or repeated IDs and disallows new historical claims',()=>{
 assert.deepEqual(validateProse(result,input),result)
 for(const patch of [{lead:'unknown'},{support:'report'},{summary:'Experienced VP of sales'},{paragraphs:[]}]){
   assert.throws(()=>validateProse({...result,...patch},input))
 }
 for(const approach of [
   'Store leadership lacks immediate insights into performance deviations.',
   'A recent analysis revealed sales numbers falling short of targets.',
   'I would use Tableau to investigate current returns with the reporting team.',
   'I would address returns with the reporting team by making a 75% improvement.',
   'I would optimize modern business outcomes through creative collaboration across the organization.',
   'I would review weekly returns with store managers before publishing a report [report, accuracy].',
   'I would compare weekly returns with store managers. I previously led this program.',
   'I would share my past sales results with the team before launch.',
   'I would compare the sales reports we had already delivered to stores.'
 ])assert.throws(()=>validateProse({...result,approach},input),approach)
})
test('AI prioritizes existing résumé evidence and only writes a proposed action',()=>{
 const draft=compose(p,job,plan,{...result,lead:'accuracy',support:'report'},'On-device AI')
 assert(draft.resume.indexOf(p.items[1].text)<draft.resume.indexOf(p.items[0].text))
 assert(draft.resume.includes(plan.family.theme))
 assert(!draft.resume.includes('I would'))
 assert(draft.coverLetter.includes('I used SQL'))
 assert(draft.coverLetter.includes('I also built Power BI'))
 assert(draft.coverLetter.includes(result.approach))
 assert(!draft.coverLetter.includes('[accuracy]'))
 assert.throws(()=>compose(p,job,plan,{...result,approach:'I invented a sales result.'},'On-device AI'))
 assert.deepEqual(draft.trace.letter,[['accuracy'],['report'],[]])
})
test('model adapter validates structured writing and releases the session on failure and success',async()=>{
 let released=0
 for(const response of ['invalid',JSON.stringify(result)]){
 const model={create:async()=>({prompt:async(txt,opts)=>{assert(opts.responseConstraint);return response},destroy(){released++}})}
 const run=browserWrite(model,input,new AbortController().signal,()=>{})
 if(response==='invalid')await assert.rejects(run)
 else assert.deepEqual(await run,result)
 }
 assert.equal(released,2)
})
test('draft records evidence on its own version, preserves answers and clears earlier approval',()=>{
 const init=saveJob(workspace(),{...blankJob(),...job,resume:'Original',answers:'Existing answer'},'a','approve')
 const draft=compose(p,job,plan,result,'On-device AI')
 const next=saveJob(init,{...init.jobs[0],resume:draft.resume,coverLetter:draft.coverLetter,tailoring:draft.trace},'b')
 const j=next.jobs[0]
 assert.equal(j.status,'Preparing')
 assert.equal(j.answers,'Existing answer')
 assert.equal(j.versions[0].resume,'Original')
 assert.equal(j.versions[0].approvedBy,'a')
 assert.equal(j.versions[1].approvedBy,undefined)
 assert.deepEqual(j.versions[1].tailoring.letter[0],['report'])
 assert(!isSubmitted(j));assert.equal(weekCount(next.jobs),0)
 assert.throws(()=>saveJob(next,j,'b','submit'))
})

const trained={...p,education:[...p.education,'Example Institute | Reporting'],
 learning:{
  credentials:[{id:'edu',label:'Example Institute | Reporting',match:['power bi'],families:[],status:'Completed'}],
  projects:[{id:'course',credential:'edu',name:'Dashboard lab',text:'Reviewed simulated store returns.',variant:'lab-v1',scope:'Course simulation.',projectStatus:'Passed',match:['returns'],families:['bi'],subjects:['topic'],skillIds:['bi']}],
  subjects:[{id:'topic',credential:'edu',label:'Metrics workshop',match:['sales metrics']}]
 }}
test('suggest credentials for matching roles and require explicit course project and topic selection',()=>{
 const draft=planDraft(trained,job)
 assert.equal(chooseLearning(plan),null)
 assert.equal(draft.learning.projects[0].hits[0],'returns')
 const base=compose(trained,job,draft)
 assert(base.resume.includes('Example Institute'))
 assert(!base.resume.includes('Dashboard lab')&&!base.resume.includes('Metrics workshop'))
 assert(!compose(trained,second,planDraft(trained,second)).resume.includes('Example Institute'))
 const custom=subset({...draft,learning:chooseLearning(draft,{course:true,topic:true,edu:false})},draft.selected.map(x=>x.id))
 const changed=compose(trained,job,custom)
 assert(!changed.resume.includes('Example Institute'))
 assert(changed.resume.includes('SELECTED COURSE PROJECTS\n• Dashboard lab'))
 assert(changed.resume.includes('Selected coursework — Metrics workshop'))
 assert.deepEqual(changed.trace.courseProjects,['lab-v1'])
 assert.deepEqual(changed.trace.subjects,['topic'])
 assert.deepEqual(changed.coverLetter,base.coverLetter)
 assert.deepEqual(writingInput(job,custom),writingInput(job,plan))
 assert.deepEqual(custom.selected,plan.selected)
})
test('reject broken course links and incomplete projects',()=>{
 for(const patch of [{credential:'other'},{skillIds:['missing']},{subjects:['absent']},{projectStatus:'Pending'},{id:'topic'}])
   assert.throws(()=>checkProfile({...trained,learning:{...trained.learning,projects:[{...trained.learning.projects[0],...patch}]}}))
})
