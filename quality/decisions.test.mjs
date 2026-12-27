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
   assert.equal(format.properties.body.enum,undefined)
   briefs.push(JSON.parse(data).role.description)
   return {body:'I would check a payment against the invoice.'+' '+'I would ask the billing team to pause a retry if a payment is pending.'}
 })
 assert.equal(r.draft,null)
 assert.ok(r.flags.some(x=>x.includes('Double-check')))
 assert.ok(briefs.length>=2&&briefs.every(t=>t.includes('Support payments')&&!t.includes('pause a retry')))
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
   return {body:'I would check the invoice amount against the payment.'+' '+'I would ask the billing team to pause a retry if a payment is pending.'}
 }
 const r=await localWorkshop(ctx,generate)
 assert.deepEqual(r.flags,[])
 assert.match(r.draft.coverLetter,/pause a retry/)
 assert.deepEqual(r.draft.answers,['I coordinated billing fixes across teams. The program reduced invoice errors by at least 12%.'])
 await assert.rejects(localWorkshop(ctx,async()=>({body:'I would check the invoice.'+' '+'I would tell the team we eliminated errors.'})),/proposed decision/)
})

test('an invented customer identifier cannot survive a proposed check',async()=>{
 const ctx=select(price,'Describe a trade-off on billing prices. Which options did you weigh?')
 for(const label of ['customer XYZ','the Smith account','account 428','customer abc']){
   const generate=async({format})=>({body:'I would check the quote for '+label+'.'+' '+'I would ask the billing team to pause a retry if a payment is pending.'})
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
   return {body:'I would check the invoice against the payment.'+' '+'I would ask the billing team to pause a retry if a payment is pending.'}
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
   return {body:'I would check the invoice against the payment.'+' '+'I would ask the billing team to pause a retry if a payment is pending.'}
 })
 assert.equal(r.draft,null)
})

test('service continuity can outrank pricing while ownership and outcomes stay bounded',()=>{
 const role=job('Billing Product Manager','Prioritize pricing trade-offs. Improve payments and collections so service continues during a transition.')
 const exception={...row('transition','Led a payment transition with the account team. Managed exceptions that allowed service to continue for large accounts.',['No final rollout or savings figures.']),contribution:'personal'}
 const source={...profile,items:[...profile.items,exception]}
 const options=previewPlan(source,role)
 assert.equal(businessFocus(role),'continuity')
 assert.equal(businessFocus(price),'pricing')
 assert.equal(options.selected[0].id,exception.id)
 assert.equal(businessFit('continuity',{...exception,text:'Planned to manage payment exceptions so service could continue.'}),0)
 const questions=[{label:'Describe a payment transition with exceptions. What happened to service?',limit:500}]
 const ctx=prepare({profile:source,job:role,questions,allowedIds:options.selected.map(i=>i.id)})
 const draft=renderPackage(ctx)
 assert.equal(ctx.strategy.questions[0].ids[0],exception.id)
 assert.equal(draft.coverLetter,'')
 assert.doesNotMatch(draft.coverLetter,/about a report/)
 assert.match(writerPacket(ctx).evidence.find(e=>e.id===exception.id).firstPerson,/\. I managed exceptions/)
 assert.ok(!select(role,questions[0].label,['choice','noise']).evidence.some(e=>e.id===exception.id))
 for(const line of ['I completed the transition for 500 accounts.','I saved $3 million.'])
   assert.ok(checkPassage(ctx,line,[exception.id]).issues.length,line)
})

test('personal metric definitions support a checked answer, not implementation or lift',async()=>{
 const role=job('Business Intelligence Analyst','Use SQL for revenue reporting. Analyze conversion to guide marketing spend.')
 const item={...row('definition','Defined retention and churn metrics for sales reporting; performed SQL analysis of account data.',['No measured lift or dashboard implementation.']),contribution:'personal'}
 const make=entry=>prepare({profile:{...profile,items:[...profile.items,entry]},job:role,allowedIds:['reports',entry.id],
   questions:[{label:'How did you define retention metrics and use SQL for the analysis?',limit:500}]})
 const ctx=make(item)
 const answer=writerPacket(ctx).evidence.find(e=>e.id===item.id).firstPerson
 assert.equal(answer,'I defined retention and churn metrics for sales reporting. I performed SQL analysis of account data.')
 assert.equal(writerPacket(make({...item,contribution:undefined})).evidence.find(e=>e.id===item.id).firstPerson,undefined)
 assert.equal(ctx.strategy.questions[0].ids[0],item.id)
 assert.equal(renderPackage(ctx).coverLetter,'')
 for(const line of ['I increased retention by 23%.','I built dashboards for 30 teams.'])
   assert.ok(checkPassage(ctx,line,[item.id]).issues.length,line)
 const result=await localWorkshop(ctx,async({format,data})=>{
   assert.ok(!format.properties.answer)
   if(format.properties.feedback)return {feedback:'Keep the decision conditional.'}
   if(format.properties.reason){
     const p=JSON.parse(data)
     return {id:p.sources[0].id,quote:p.sources[0].text,factual:'grounded',coverage:p.passage===answer?'incomplete':'complete',reason:'Check coverage.'}
   }
   return {body:'I would compare the sales records with the report.'+' '+'I would ask the billing team to pause a retry if a payment is pending.'}
 })
 assert.equal(result.draft,null)
 assert.ok(result.flags.some(x=>x.includes('Check coverage')))
})

test('a shorter letter keeps the complete result and never trims qualifications from an answer',async()=>{
 const {letterProof}=await import('./editorial.mjs')
 const role=job('Business Intelligence Analyst','Use SQL for revenue reporting. Analyze conversion to guide marketing spend.')
 const text='I managed a project that gave Sales a shared view of revenue. I wrote SQL to map accounts.'
 const excerpt=(line,repeat=true)=>{
   const item={...row('project',line.slice(2).replace(/^m/,'M')),contribution:'personal'}
   const ctx=prepare({profile:{...profile,items:[...profile.items,item]},job:role,allowedIds:[item.id,'reports']})
   return letterProof(ctx,item.id,line,repeat?[{id:item.id,text:line}]:[])
 }
 assert.equal(excerpt(text),text.split('. ')[0]+'.')
 assert.equal(excerpt(text,false),text)
 for(const qualifier of ['in one region','as an intern','for a pilot','for one region','with a colleague','only in testing','under supervision','without client data']){
   const scoped=text.slice(0,-1)+' '+qualifier+'.'
   assert.equal(excerpt(scoped),scoped)
 }
})

test('editorial warnings flag repeated answer prose and metric methods without a factual veto',async()=>{
 const {coverageNote}=await import('./editorial.mjs')
 const answer='I defined weekly retention and churn metrics and analyzed customer data using SQL.'
 const label='How did you define retention metrics?'
 const warning=coverageNote(label,answer,'Dear team,\n\n'+answer.toUpperCase().replace('METRICS','METRICS,'))
 assert.match(warning,/repeats a passage/)
 assert.match(warning,/definition method/)
 assert.doesNotMatch(coverageNote(label,answer,'I would check the source records.'),/repeats/)
 assert.equal(coverageNote('Which metrics did you define?',answer),'')
})

test('package letter leaves method in the answer and keeps necessary qualifications',()=>{
 const role=job('Business Intelligence Analyst','Use SQL for revenue reporting. Analyze conversion to guide marketing spend.')
 const make=(detail,limit=650)=>{
   const item={...row('sales','Managed a project that gave Sales a shared view of revenue. I wrote SQL to map accounts'+detail+'.'),contribution:'personal'}
   const ctx=prepare({profile:{...profile,items:[...profile.items,item]},job:role,allowedIds:['sales','reports'],
     questions:[{label:'Describe a project where you used SQL for revenue reporting.',limit}]})
   return renderPackage(ctx,{lead:'sales',support:'reports',answers:['sales'],approach:'I would compare sales records before recommending a change in spending.'})
 }
 const p=make('')
 assert.match(p.answers[0].text,/I wrote SQL to map accounts/)
 assert.match(p.letterEvidence.join(" "),/gave Sales a shared view/)
 assert.doesNotMatch(p.letterEvidence.join(" "),/I wrote SQL to map accounts/)
 assert.match(make(' in a pilot').letterEvidence.join(' '),/map accounts in a pilot/)
 assert.match(make('',12).letterEvidence.join(' '),/map accounts/)
})

test('critique sees role attribution and the division between drafting and local assembly',async()=>{
 const {reviewerPacket,instructions}=await import('./desktop.mjs')
 const ctx=prepare({profile,job:price,allowedIds:['choice','repair']})
 const first={resume:'• '+trade.text,coverLetter:'A sample.',answers:[],notes:{gaps:['Private rationale']}}
 const review=reviewerPacket(ctx,first)
 assert.equal(review.draft.notes,undefined)
 assert.doesNotMatch(JSON.stringify(review),/Private rationale/)
 for(const e of review.evidence){
   assert.ok(review.employment.some(j=>j.id===e.job&&j.name===e.employer))
 }
 assert.match(instructions.reviewer,/titles and dates.*locally/i)
 assert.doesNotMatch(instructions.revise,/use the exact others sentence/i)
})

const projectFixture=(overrides={})=>{
 const role=job('Business Intelligence Analyst','Use SQL for revenue reporting. Analyze conversion to guide marketing spend.')
 const item={...row('monthly','Managed a project that gave Sales and Finance a consistent view of revenue. I wrote SQL and specified reporting.'),
   contribution:'personal',others:'Platform engineers built the pipelines; reports specified by him, built by others.',...overrides}
 const question={label:'Describe a project where you used SQL for revenue reporting.',limit:650}
 const ctx=prepare({profile:{...profile,items:[...profile.items,item]},job:role,allowedIds:['monthly','reports'],questions:[question]})
 const full=writerPacket(ctx).evidence.find(e=>e.id==='monthly').firstPerson
 const extra=' Platform engineers built the pipelines. Others built the reports I specified.'
 const draft={resume:'• '+item.text,coverLetter:'Dear team,\n\n'+full+'\n\nI would check which sales records changed before recommending a change in spending.\n\n[NAME]',
   answers:[full],notes:{letterIds:[item.id],answerIds:[[item.id]],gaps:[]}}
 return {ctx,draft,full,extra}
}

test('the question keeps the method, the letter keeps the outcome and the final audit sees both',async()=>{
 const {reviewDraft,workshop}=await import('./desktop.mjs')
 const {ctx,draft,full,extra}=projectFixture()
 const corrected={...draft,answers:[full+extra]}
 assert.ok(reviewDraft(ctx,corrected).flags.length)
 let seen
 const output=await workshop(ctx,{write:()=>draft,critique:()=> 'Check scope.',revise:({checks})=>{
   assert.match(checks.join(' '),/repeats a passage/)
   return corrected
 },correct:()=>[{part:'answer 1',text:full+'\n\n'+extra.trim()}],audit:({passages})=>{
   seen=passages
   return passages.map(({part,sources})=>({part,supported:true,complete:true,reason:'Checked the sources.',
     citations:sources.map(({id,text})=>({id,quote:text}))}))
 }})
 assert.ok(output.draft,JSON.stringify(output.flags))
 assert.match(output.draft.coverLetter,/gave Sales and Finance a consistent view/)
 assert.doesNotMatch(output.draft.coverLetter,/wrote SQL/)
 assert.match(output.draft.answers[0],/wrote SQL and specified reporting/)
 assert.match(output.draft.answers[0],/consistent view of revenue for Sales and Finance/)
 assert.equal(seen[1].text,output.draft.answers[0])
 assert.equal(seen[1].sources[0].others,ctx.evidence.find(e=>e.id==='monthly').others)
 assert.deepEqual(output.editorialChange,{part:'answer 1',omittedAttribution:true})
 assert.equal(output.status,'human review required')
})

test('editing leaves wrong actors, unsupported work and changes to the notes withheld',async()=>{
 const {workshop}=await import('./desktop.mjs')
 const {ctx,draft,full,extra}=projectFixture()
 for(const tail of [
   extra.replace('Platform engineers','I'),extra.replace('Others built','We built'),
   extra.replace('pipelines','dashboards'),extra.replace('reports','models'),
   extra.replace('Platform engineers','Engineers'),extra.replace('specified','built'),
   extra+' I increased revenue by 12%.',extra+' Sales grew.',extra.replace('Others','My team'),
   ' I implemented ETL.', ' We built the pipelines and dashboards.'
 ]){
   const revision={...draft,answers:[full+extra]}
   const output=await workshop(ctx,{write:()=>draft,critique:()=> 'Check who implemented it.',
     revise:()=>revision,correct:()=>[{part:'answer 1',text:full+tail}],
     audit:()=>assert.fail('unexpected audit for '+tail)})
   assert.equal(output.draft,null,tail)
 }
})

test('an essential attribution, mixed paragraph, scoped method, or question asking for credit is kept',async()=>{
 const {reviewDraft}=await import('./desktop.mjs')
 const {coordinateProof}=await import('./editorial.mjs')
 function unchanged({source={},update=()=>{}}={}){
  const {ctx,draft,full,extra}=projectFixture(source)
  draft.answers[0]=full+extra
  update(ctx,draft)
  const before=structuredClone(draft)
  assert.equal(coordinateProof(ctx,draft,writerPacket(ctx),reviewDraft(ctx,draft)),undefined)
  assert.deepEqual(draft,before)
 }
 unchanged({source:{limits:['Always mention the implementation team.']}})
 unchanged({source:{others:undefined}})
 unchanged({source:{text:'Managed a project that gave Sales and Finance a consistent view of revenue. I wrote SQL and specified reporting for a pilot.'}})
 unchanged({update:(ctx,d)=>{d.notes.answerIds[0].push('reports')}})
 unchanged({update:(ctx,d)=>{d.notes.letterIds=['reports']}})
 unchanged({update:(ctx,d)=>{d.coverLetter=d.coverLetter.replace('I managed','At work, I managed')}})
 unchanged({update:ctx=>{ctx.strategy.questions[0].limit=30}})
 for(const label of ['Who built the reports?','Describe a project where you used SQL for reporting and explain team roles.',
   'Describe a project where you used SQL to build reports.','Describe a project where you used SQL for reporting and who built the pipelines.']){
  unchanged({update:ctx=>{ctx.strategy.questions[0].label=label}})
 }
})

test('a local audit veto still withholds the edited package',async()=>{
 const {workshop}=await import('./desktop.mjs')
 const {ctx,draft}=projectFixture()
 let audited=false
 const output=await workshop(ctx,{write:()=>draft,critique:()=> 'Check scope.',revise:()=>draft,audit:({passages})=>{
   audited=true
   assert.match(passages[1].text,/The result was/)
   return passages.map(({part,sources})=>({part,supported:false,complete:true,reason:'Missing a qualification.',
     citations:sources.map(({id,text})=>({id,quote:text}))}))
 }})
 assert.equal(audited,true)
 assert.equal(output.draft,null)
 assert.ok(output.flags.some(f=>/Missing a qualification/.test(f)))
})

test('indirect implementation claims stay held even when a permissive reviewer agrees',async()=>{
 const {workshop}=await import('./desktop.mjs')
 const {ctx,draft}=projectFixture()
 for(const [text,allowed] of [
   ['The reports were built by me.',false],
   ['I specified the reports. I built them.',false],
   ['I specified the reports; we implemented them.',false],
   ['I documented the pipeline. It was developed by us.',false],
   ['We created those reports.',false],
   ['I specified the reports. I wrote SQL. I built them.',false],
   ['I specified the reports. I also developed them.',false],
   ['I wrote SQL and specified reporting.',true],
   ['I specified the reports. Others built them.',true],
   ['I specified the reports. I built a separate scheduling tool.',true]
 ]){
   const other={...ctx.evidence[0],id:'scheduler',text:'I built a separate scheduling tool.',others:'',limits:[]}
   const example={...draft,answers:[text],notes:{...draft.notes,answerIds:[['monthly',other.id]]}}
   const result=await workshop({...ctx,evidence:[...ctx.evidence,other]},{
     write:()=>example,critique:()=> 'Check the implementation.',revise:()=>example,
     audit:({passages})=>passages.map(({part,sources})=>({part,supported:true,complete:true,
       reason:'Synthetic control.',citations:sources.map(({id,text})=>({id,quote:text}))}))
   })
   assert.equal(!!result.draft,allowed,text+' '+JSON.stringify(result.flags))
 }
})

test('a team question can credit the exact deliverable to others without quoting internal notes',async()=>{
 const {workshop}=await import('./desktop.mjs')
 const {ctx,draft}=projectFixture()
 ctx.strategy.questions[0]={label:'Who built the reports?',limit:650}
 for(const [text,allowed] of [
   ['The reports were built by others.',true],
   ['I specified the reports. The reports were built by others.',true],
   ['The reports were built by me.',false],
   ['The reports were built by us.',false],
   ['The reports were built by others and me.',false],
   ['The reports were built by others. I built them.',false],
   ['The dashboards were built by others.',false],
   ['The reports were built by platform engineers.',false]
 ]){
   const sample={...draft,answers:[text]}
   const out=await workshop(ctx,{write:()=>sample,critique:()=> 'Check the builder.',revise:()=>sample,
     audit:({passages})=>passages.map(({part,sources})=>({part,supported:true,complete:true,
       reason:'Synthetic control.',citations:sources.map(({id,text})=>({id,quote:text}))}))})
   assert.equal(!!out.draft,allowed,text+' '+JSON.stringify(out.flags))
   if(allowed)assert.equal(out.draft.answers[0],text)
 }
})

test('separate duplicate SQL proof while preserving an independent cited sentence and auditing the result',async()=>{
 const {workshop,reviewDraft}=await import('./desktop.mjs')
 const {coordinateProof}=await import('./editorial.mjs')
 const {ctx,draft,full}=projectFixture()
 const other={...ctx.evidence.find(e=>e.id==='monthly'),id:'metrics',text:'Defined renewal metrics and used SQL to analyze account data.',others:''}
 ctx.evidence.push(other)
 const extra=' I also defined renewal metrics and used SQL to analyze account data.'
 draft.notes.letterIds.push(other.id)
 draft.coverLetter=draft.coverLetter.replace(full,full+extra)
 let checked
 const result=await workshop(ctx,{write:()=>draft,critique:()=> 'Separate method from decision.',revise:()=>draft,
   audit:({passages})=>{
     checked=passages
     return passages.map(({part,sources})=>({part,supported:true,complete:true,reason:'Checked.',
       citations:sources.map(({id,text})=>({id,quote:text}))}))
   }})
 assert.ok(result.draft,JSON.stringify(result.flags))
 assert.ok(result.draft.coverLetter.includes('consistent view of revenue.'+extra))
 assert.ok(!result.draft.coverLetter.includes('wrote SQL'))
 assert.ok(result.draft.answers[0].includes('wrote SQL'))
 assert.equal(checked[0].text.replace('[NAME]',ctx.profile.name),result.draft.coverLetter)
 assert.equal(checked[1].text,result.draft.answers[0])
 assert.deepEqual(checked[0].sources.map(s=>s.id).sort(),['metrics','monthly'])
 for(const suffix of [' I also defined metrics for this project.', ' I also defined metrics for a pilot.', ' Only during testing.',extra+' We later changed scope.', ' I also defined metrics that increased renewals by 40%.']){
   const mixed=structuredClone(draft)
   mixed.coverLetter=mixed.coverLetter.replace(extra,suffix)
   const before=structuredClone(mixed)
   assert.equal(coordinateProof(ctx,mixed,writerPacket(ctx),reviewDraft(ctx,mixed)),undefined)
   assert.deepEqual(mixed,before)
 }
})
