import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'
import {previewPlan} from './selection.mjs'
import {prepare,renderPackage} from './package.mjs'
import {localWorkshop} from './local-writer.mjs'
const profile=structuredClone(sampleProfile)
const row=(id,text)=>({...profile.items[0],id,variant:id+'-01',text,limits:[],topics:[]})
profile.items[0].text='Built a report with synthetic store data.'
profile.items.push(row('move','Managed migration cutover for 80 clients and coordinated readiness checks.'),
  row('visual','Built reports for staffing decisions.'),row('owner','Owned and prioritized a backlog for support changes.'))
profile.roles.push({...profile.roles[0],id:'RF-TPM',name:'Technical Program Manager'})
const job=(title,desc)=>({...sampleJobs[0],title,description:desc+'\n'+sampleJobs[0].description})
function plan(title,desc,label){
 const role=job(title,desc)
 const choices=previewPlan(profile,role)
 return prepare({profile,job:role,allowedIds:choices.selected.map(i=>i.id),questions:[{label,limit:600}]})
}
test('customer rollout uses a scaled implementation, preserving manual overrides',()=>{
 const j=job('Implementation Project Manager','Lead customer onboarding and software readiness.')
 assert.equal(previewPlan(profile,j).family.id,'RF-TPM')
 assert.equal(previewPlan(profile,j,profile.roles[0].id).family.id,profile.roles[0].id)
 const r=renderPackage(plan(j.title,j.description,'Describe a software implementation project and what was the outcome?'))
 assert.deepEqual(r.answers[0].ids,['move'])
 assert.match(r.coverLetter,/go-live/)
})
test('dashboard authorship comes before portfolio similarity, without claiming unverified tools',()=>{
 const ctx=plan('Reporting Analyst','Develop reports for staffing decisions.','Describe a dashboard or report you built.')
 assert.equal(ctx.strategy.questions[0].ids[0],'visual')
 const q=plan('Reporting Analyst','Develop reports for staffing decisions.','Describe a Tableau dashboard you built.')
 assert.deepEqual(q.strategy.questions[0].ids,[])
})
test('backlog takes precedence over incidental reporting',()=>{
 const r=renderPackage(plan('Product Owner','Prioritize a product backlog. Review reporting.','Describe a backlog.'))
 assert.match(r.coverLetter,/reproduce/)
 assert.equal(r.letterIds[0],'owner')
})
test('offline writing never bypasses an independent audit, nor sends contacts',async()=>{
 const ctx=plan('Implementation Manager','Plan onboarding and help customers.','Describe a migration project.')
 const generator=async({data,format})=>{
   assert(!data.includes(profile.name))
   assert(!data.includes('@'))
   if(format.properties.answer)return {answer:'I managed migration cutover for 80 clients and coordinated readiness checks.'}
   if(format.properties.feedback)return {feedback:'Check coverage.'}
   if(format.properties.reason)return {factual:'grounded',coverage:'incomplete',reason:'Missing detail',id:'move',quote:'Managed migration cutover'}
   return {opening:'I would ask a new user to review a record.',closing:'I would test one exception before launch.'}
 }
 const result=await localWorkshop(ctx,generator)
 assert.equal(result.draft,null)
 assert.ok(result.flags.some(t=>t.includes('Missing detail')))
})

test('local adapter checks quotations and keeps unsupported results private',async()=>{
 const ctx=plan('Implementation Manager','Plan onboarding and help customers.','Describe a migration project.')
 const source=ctx.evidence.find(x=>x.id==='move')
 const run=quote=>localWorkshop(ctx,async({format})=>{
   if(format.properties.answer)return {answer:'I managed migration cutover for 80 clients and coordinated readiness checks.'}
   if(format.properties.feedback)return {feedback:'Check readiness.'}
   if(format.properties.reason)return {factual:'grounded',coverage:'complete',reason:'Same scope.',id:source.id,quote}
   return {opening:'I would ask a new user to review a record.',closing:'I would test one exception before launch.'}
 })
 const bad=await run('Cutover for 900 clients')
 assert.equal(bad.draft,null)
 assert.match(bad.flags.join(' '),/final evidence/)
 const good=await run(source.text)
 assert.deepEqual(good.flags,[])
 assert.match(good.draft.resume,/80 clients/)
 assert.equal(good.auditRows.length,2)
})

test('unresolved reviewer verdicts cannot surface a package, even with exact source citations',async()=>{
 const ctx=plan('Implementation Manager','Plan onboarding and help customers.','Describe a migration project and its outcome.')
 for(const [factual,coverage] of [['uncertain','complete'],['grounded','uncertain'],['unsupported','complete'],['grounded','incomplete']]){
   const result=await localWorkshop(ctx,async({format})=>{
     if(format.properties.answer)return {answer:'I managed migration cutover for 80 clients and coordinated readiness checks.'}
     if(format.properties.feedback)return {feedback:'Check the project scope.'}
     if(format.properties.reason)return {factual,coverage,reason:'Insufficient evidence.',id:'move',quote:'Managed migration cutover'}
     return {opening:'I would ask the customer to check a record.',closing:'I would test an exception before launch.'}
   })
   assert.equal(result.draft,null)
   assert.match(result.flags.join(' '),/Insufficient evidence/)
 }
})

test('rollout writing uses the work setting, never converting scale to a completed outcome',()=>{
 const ctx=plan('Implementation Manager','Help clinics configure appointment reminders.','Describe a migration project and its outcome.')
 const r=renderPackage(ctx)
 assert.match(r.coverLetter,/missed appointment reminder/)
 assert.match(r.coverLetter,/status easier to find/)
 assert.match(r.answers[0].review,/outcome separately/)
 assert.doesNotMatch(r.answers[0].text,/completed|went live/)
 assert.equal(r.resume.split('80 clients').length-1,1)
 assert.deepEqual(r.summaryIds,[])
 assert.equal(r.resumeSources.every(x=>r.resume.includes('• '+ctx.profile.items.find(i=>i.id===x.id).text)),true)
 const other=renderPackage(plan('Implementation Manager','Support merchants with store configuration.','Describe a migration project.'))
 assert.doesNotMatch(other.coverLetter,/appointment reminder/)
})
test('role scenarios need matching context and stay out of approved experience',()=>{
 const owner=renderPackage(plan('Product Owner','Own the safety backlog for configurable workflows.','Describe backlog work.'))
 assert.match(owner.coverLetter,/safety report/)
 assert.doesNotMatch(owner.resume,/safety report/)
 const reporting=renderPackage(plan('Reporting Analyst','Develop audience reports. Resolve CRM campaign discrepancies.','Describe a report you built and the business problem.'))
 assert.match(reporting.answers[0].review,/decision/)
 assert.match(reporting.coverLetter,/intentional exclusions/)
 assert.doesNotMatch(reporting.resume,/CRM export/)
})

test('reporting letters connect an available validation example, respecting the selection',()=>{
 const role=job('Data Analyst','Compare campaign audiences with CRM reports. Use SQL to reconcile files.')
 const p=structuredClone(profile)
 p.items.push(row('sqlcheck','Used SQL to validate account records.'))
 const args={profile:p,job:role}
 const r=renderPackage(prepare({...args,allowedIds:['visual','sqlcheck']}))
 assert.deepEqual(r.letterIds,['visual','sqlcheck'])
 assert.match(r.coverLetter,/I used SQL to validate/)
 const without=renderPackage(prepare({...args,allowedIds:['visual','move']}))
 assert.doesNotMatch(without.coverLetter,/SQL to validate/)
})

test('local proposals cannot directly address a fabricated contact',async()=>{
 const ctx=plan('Implementation Manager','Help clinics configure reminders.','Describe a migration project.')
 await assert.rejects(localWorkshop(ctx,async({format})=>format.properties.answer?
   {answer:'I managed migration cutover for 80 clients and coordinated readiness checks.'}:
   {opening:'I would ask Rowan to show me a reminder.',closing:'I would test one exception.'}),/personal name/)
})

test('reporting guidance never supplies a past campaign loss as the premise',async()=>{
 const ctx=plan('Reporting Analyst','Compare campaign audiences with CRM reports.','Describe a report you built.')
 const seen=[]
 await localWorkshop(ctx,async({data,format})=>{
   if(format.properties.answer)return {answer:'I built reports for staffing decisions.'}
   if(format.properties.feedback)return {feedback:'Check the example.'}
   if(format.properties.reason)return {factual:'uncertain',coverage:'incomplete',reason:'Hold.',id:'visual',quote:'Built reports'}
   seen.push(JSON.parse(data).role)
   return {opening:'I would compare the audience totals.',closing:'I would review any differences.'}
 })
 assert.ok(seen.length>=2)
 for(const role of seen){
   assert.match(role.topic,/Investigate why a campaign audience count differs/)
   assert.equal(role.exercise,undefined)
 }
})

for(const group of ['TW-REPORT','IND-SIFT']){
 test(group+' reranking keeps one report and the distinct SQL example within the job cap',async()=>{
   const p=structuredClone(sampleProfile)
   const role=job('Reporting Analyst','Develop dashboards and reports, validate and reconcile SQL extracts with weekly sales totals.')
   const a=row(group+'-A','Built weekly sales reports.')
   const b=row(group+'-B','Created weekly sales reports.')
   const sql=row('distinct','Validated SQL extracts and reconciled weekly sales totals.')
   p.items=p.items.filter(x=>x.job!==a.job)
   p.items.push(a,b,sql)
   const plan=previewPlan(p,role)
   const inJob=plan.selected.filter(x=>x.job===a.job)
   assert.equal(inJob.length,2)
   assert.ok(inJob[0].id.startsWith(group))
   assert.equal(inJob[1].id,sql.id)
   const other=plan.other.find(i=>i.id.startsWith(group))
   assert.ok(other)
   const prepared=prepare({profile:p,job:role,allowedIds:[a.id,b.id,sql.id],preferredId:other.id})
   const draft=renderPackage(prepared)
   assert.deepEqual(draft.letterIds,[other.id,sql.id])
   assert.deepEqual(draft.resumeSources.map(x=>x.id),[other.id,sql.id])
   assert.throws(()=>renderPackage(prepared,{lead:other.id,support:inJob[0].id}),/different supported/)
   const result=await localWorkshop(prepared,async({format})=>{
     if(format.properties.feedback)return {feedback:'Check the example.'}
     if(format.properties.reason)return {factual:'grounded',coverage:'complete',reason:'Exact source.',id:other.id,quote:other.text}
     return {opening:'I would compare the weekly totals.',closing:'I would review the difference with the team.'}
   })
   assert.deepEqual(result.flags,[])
   assert.ok(result.draft.resume.includes(sql.text))
   assert.ok(result.draft.resume.includes(other.text))
   assert.ok(!result.draft.resume.includes(inJob[0].text))
   assert.throws(()=>prepare({profile:p,job:role,allowedIds:[a.id,b.id]}),/distinct/)
 })
}
