import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleJobs,sampleProfile} from '../sample-data.mjs'
import {prepare,renderPackage} from './package.mjs'
import {writerPacket} from './desktop.mjs'
import {previewPlan} from './selection.mjs'
import {businessFit,businessFocus,decisionBonus} from './decisions.mjs'
import {checkPassage} from './factual.mjs'
import {localWorkshop} from './local-writer.mjs'

const row=(id,text,limits=[])=>({...sampleProfile.items[0],id,variant:id+'-01',text,limits,topics:[]})
const profile=structuredClone(sampleProfile)
const trade=row('choice','Aligned Finance and Operations on billing rules for prices instead of custom code, weighing timing and risk.',['No individual approval authority.'])
const result=row('repair','Coordinated billing fixes across teams. The program reduced invoice errors by at least 12%.',['Do not claim personal savings.'])
const view=row('reports','Managed a project that gave Sales a consistent view of revenue. Wrote SQL and specified reporting.',['No dashboard authorship.'])
profile.items.push(trade,result,view,row('scale','Reviewed billing records for 400 stores.'),row('noise','Tested payment flows.'))
const job=(title,text)=>({...sampleJobs[0],title,description:text+'\n'+sampleJobs[0].description})
const price=job('Product Manager, Billing','Prioritize pricing changes and explain trade-offs to customers.')
const pay=job('Billing Product Owner','Support payments and billing. Own the backlog.')
const report=job('BI Analyst','Use SQL for revenue reporting and dashboards.')
const select=(role,label,allowedIds)=>prepare({profile,job:role,questions:[{label,limit:700}],allowedIds})

test('choose one supported trade-off without claiming sole authority or savings',()=>{
 const label='Describe a trade-off on billing prices. Which options did you weigh?'
 const ctx=select(price,label)
 assert.equal(ctx.strategy.questions[0].ids[0],trade.id)
 assert.deepEqual(renderPackage(ctx).answers[0].ids,[trade.id])
 const source=writerPacket(ctx).evidence.find(i=>i.id===trade.id)
 assert.match(source.firstPerson,/^I aligned Finance and Operations/)
 for(const bad of ['I approved the change alone.','I saved $50,000.','Finance approved the change.'])
   assert.ok(checkPassage(ctx,bad,[trade.id]).issues.length,bad)
 const narrow=select(price,label,['scale','noise'])
 assert.ok(!narrow.evidence.some(e=>e.id===trade.id))
})

test('prioritize measured impact without converting scope or forecasts into outcomes',()=>{
 const ctx=select(pay,'Describe a billing problem you coordinated across teams. What was the measurable outcome?')
 assert.equal(previewPlan(profile,pay).selected[0].id,result.id)
 assert.equal(ctx.strategy.questions[0].ids[0],result.id)
 assert.equal(decisionBonus('What was the result?','Planned to reduce errors by 50%.'),0)
 for(const t of ['I reduced invoice errors by 12%.','The program reduced invoice errors by at least 20%.','The program saved $200.'])
   assert.ok(checkPassage(ctx,t,[result.id]).issues.length,t)
})

test('SQL reporting does not confer dashboard authorship or unrelated skills',()=>{
 const ctx=select(report,'Describe a reporting project using SQL and what changed for Sales.')
 assert.equal(ctx.strategy.priorities[0].ids[0],view.id)
 assert.deepEqual(select(report,'Describe a reporting project using Snowflake and what changed for Sales.').strategy.questions[0].ids,[])
 assert.equal(businessFit('metrics',{...view,limits:['No SQL implementation.']}),0)
 assert.equal(businessFit('metrics',{...view,text:view.text+' Used synthetic data.'}),0)
 assert.equal(businessFocus(job('HR Specialist','Review the billing and payment records.')),undefined)
 assert.ok(checkPassage(ctx,'I built a dashboard and increased revenue by 25%.',[view.id]).issues.length)
})

test('local decisions stay hypothetical and the independent coverage veto still wins',async()=>{
 const ctx=select(pay,'Describe a billing problem you coordinated across teams. What was the measurable outcome?')
 const briefs=[]
 const r=await localWorkshop(ctx,async({format,data})=>{
   if(format.properties.answer)return {answer:JSON.parse(data).source.firstPerson}
   if(format.properties.feedback)return {feedback:'Explain the action.'}
   if(format.properties.reason)return {factual:'grounded',coverage:'uncertain',reason:'Double-check the business impact.',id:result.id,quote:'Coordinated billing fixes'}
   briefs.push(JSON.parse(data).role.topic)
   return {opening:'I would check a payment against the invoice.',closing:format.properties.closing.enum[0]}
 })
 assert.equal(r.draft,null)
 assert.ok(r.flags.some(x=>x.includes('Double-check')))
 assert.ok(briefs.length>=2&&briefs.every(t=>t.includes('pause a retry')))
})

test('a shared view cannot prove that another team changed its decisions',()=>{
 const ctx=select(report,'Describe a reporting project using SQL and what changed for Sales.')
 const original=writerPacket(ctx).evidence.find(i=>i.id===view.id).firstPerson
 assert.ok(original)
 assert.deepEqual(checkPassage(ctx,original,[view.id]).issues,[])
 for(const end of ['The report changed the way the team made decisions.', 'The analysis transformed how Sales made decisions.']){
   assert.ok(checkPassage(ctx,original+' '+end,[view.id]).issues.length)
 }
})

test('recommendations stay in the letter and outcome answers keep their source qualifications',async()=>{
 const ctx=select(pay,'Describe a billing problem you coordinated across teams. What was the measurable outcome?')
 const generate=async({format})=>{
   assert.ok(!format.properties.answer)
   if(format.properties.feedback)return {feedback:'Keep a specific next step.'}
   if(format.properties.reason)return {factual:'grounded',coverage:'complete',reason:'Exact outcome.',id:result.id,quote:'Coordinated billing fixes'}
   return {opening:'I would check the invoice amount against the payment.',closing:format.properties.closing.enum[0]}
 }
 const r=await localWorkshop(ctx,generate)
 assert.deepEqual(r.flags,[])
 assert.match(r.draft.coverLetter,/pause a retry/)
 assert.deepEqual(r.draft.answers,['I coordinated billing fixes across teams. The program reduced invoice errors by at least 12%.'])
 await assert.rejects(localWorkshop(ctx,async()=>({opening:'I would check the invoice.',closing:'I would tell the team we eliminated errors.'})),/proposed decision/)
})

test('an invented customer identifier cannot survive a proposed check',async()=>{
 const ctx=select(price,'Describe a trade-off on billing prices. Which options did you weigh?')
 for(const label of ['customer XYZ','the Smith account','account 428','customer abc']){
   const generate=async({format})=>({opening:'I would check the quote for '+label+'.',closing:format.properties.closing.enum[0]})
   await assert.rejects(localWorkshop(ctx,generate),/anonymous record/)
 }
})

test('a documented behavior change survives first-person conversion only with the correct source',()=>{
 const action=row('workflow','Coordinated billing fixes that changed how Finance reviewed invoice errors.')
 const p={...profile,items:[...profile.items,action]}
 const ctx=prepare({profile:p,job:pay,allowedIds:[action.id,result.id]})
 const wording='I coordinated billing fixes that changed how Finance reviewed invoice errors.'
 assert.equal(writerPacket(ctx).evidence.find(e=>e.id===action.id).firstPerson,wording)
 assert.deepEqual(checkPassage(ctx,wording,[action.id]).issues,[])
 for(const unsupported of [wording.replace('Finance','Sales'),wording.replace('reviewed','eliminated'),wording.replace('coordinated','approved')])
   assert.ok(checkPassage(ctx,unsupported,[action.id]).issues.length)
 assert.ok(checkPassage(ctx,wording,[result.id]).issues.length)
})

test('a short outcome field preserves the actor, threshold and final audit or withholds the draft',async()=>{
 const label='Describe a billing problem you coordinated across teams. What was the measurable outcome?'
 const compact='I coordinated billing fixes. The program reduced invoice errors by at least 12%.'
 const run=(limit,coverage='complete')=>localWorkshop(prepare({profile,job:pay,questions:[{label,limit}]}),async({format})=>{
   assert.ok(!format.properties.answer)
   if(format.properties.feedback)return {feedback:'Keep the threshold.'}
   if(format.properties.reason)return {factual:'grounded',coverage,reason:'Review scope.',id:result.id,quote:'Coordinated billing fixes'}
   return {opening:'I would check the invoice against the payment.',closing:format.properties.closing.enum[0]}
 })
 for(const limit of [90,compact.length]){
   const r=await run(limit)
   assert.deepEqual(r.draft?.answers,[compact])
   assert.equal(r.auditRows.length,2)
 }
 assert.equal((await run(compact.length-1)).draft,null)
 assert.equal((await run(90,'incomplete')).draft,null)
})

test('the scope of a restriction is never removed to fit an outcome field',async()=>{
 const scoped=row('sharing','Coordinated billing fixes that prevented invoice sharing across teams. The program reduced invoice errors by at least 12%.')
 const ctx=prepare({profile:{...profile,items:[...profile.items,scoped]},job:pay,allowedIds:[scoped.id,'noise'],
   questions:[{label:'Describe a billing problem you coordinated across teams. What was the measurable outcome?',limit:scoped.text.length}]})
 assert.equal(ctx.strategy.questions[0].ids[0],scoped.id)
 const r=await localWorkshop(ctx,async({format})=>{
   if(format.properties.feedback)return {feedback:'Keep the scope.'}
   if(format.properties.reason)return {factual:'grounded',coverage:'complete',reason:'Review scope.',id:scoped.id,quote:'Coordinated billing fixes'}
   return {opening:'I would check the invoice against the payment.',closing:format.properties.closing.enum[0]}
 })
 assert.equal(r.draft,null)
})
