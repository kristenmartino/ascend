import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile as p, sampleJobs} from './sample-data.mjs'
import {compose,checkProfile,planDraft,writingInput,validateProse,browserWrite,subset} from './tailor.mjs'
import {workspace,saveJob,blankJob,isSubmitted,weekCount} from './workflow.mjs'
const [job,second]=sampleJobs
const plan=planDraft(p,job)
const input=writingInput(job,plan)
const result={summary:{text:'Reporting analyst who builds Power BI reports and helps managers investigate sales.',refs:['report']},
 paragraphs:[{text:'I built Power BI reports that helped store managers investigate returns.',refs:['report']},
 {text:'I used SQL to trace discrepancies in sales reports back to warehouse records.',refs:['accuracy']}],review:['Which team reviews the reports?']}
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
test('rejects unknown citations, invented numbers, unsupported tools and ungrounded AI text',()=>{
 assert.deepEqual(validateProse(result,input),result)
 for(const patch of [{refs:['unknown']},{refs:[]},{text:'Grew sales by 75 percent across all store locations.'},{text:'Developed sales reports with Tableau for retail teams.'},{text:'Developed modern optimized solutions for successful outcomes.'}]){
  assert.throws(()=>validateProse({...result,summary:{...result.summary,...patch}},input))
 }
 assert.throws(()=>validateProse({...result,paragraphs:[]},input))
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
 assert.deepEqual(j.versions[1].tailoring.summary,['report'])
 assert(!isSubmitted(j));assert.equal(weekCount(next.jobs),0)
 assert.throws(()=>saveJob(next,j,'b','submit'))
})
