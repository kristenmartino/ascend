import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'
import {previewPlan} from './selection.mjs'
import {coordinatedDraft,strategyRequest,reviewPlan} from './application-plan.mjs'
const extra=(id,text)=>({...sampleProfile.items[0],id,variant:id+'-v1',text})
const profile={...sampleProfile,items:[...sampleProfile.items,extra('planning','Planned the store calendar.'),extra('returns','Reviewed weekly returns.')]}
const job={...sampleJobs[0],descriptionKind:'full'}
const plan=previewPlan(profile,job)
const questions=[{label:'Describe a reporting project where you used SQL.',limit:160}]
const request=strategyRequest(profile,job,plan,null,questions)
const row=(text,...ids)=>({text,ids})
const result={strategy:{need:'Weekly reporting.',caseForInterview:'Reconcile returns and sales.',gap:'No external rollout evidence.',researchEffect:'Posting only.'},
 ids:['accuracy','report','launch','mapping','returns','planning'],skills:['sql','bi','delivery'],
 summary:[row('Investigated sales reporting discrepancies using SQL.','accuracy'),row('Built Power BI reports for managers.','report')],
 letter:[row('I would start with a returned order at Sample Markets.'),row('At Example Retail I checked for duplicate returns.','accuracy'),row('I would ask a store manager which week should reflect that change.')],
 answers:[row('I used SQL to compare warehouse records and sales reports.','accuracy')]}
const approve=({part,records})=>({part,quotes:Object.fromEntries(records.map(r=>[r.id,r.text])),supported:true,relevant:true,reason:'Supported by the record.'})
const run=async opts=>coordinatedDraft(profile,job,plan,null,{questions,write:()=>result,audit:approve,...opts})
test('the same evidence supports a distinct summary, letter and professional answer',async()=>{
 const seen=[]
 const draft=await run({audit:u=>{seen.push(u);return approve(u)}})
 assert.deepEqual(seen.map(u=>u.part),['summary','letter','answers0'])
 assert.ok(seen.every(u=>!u.strategy&&!u.contact&&!u.need))
 assert.equal(seen[0].source,undefined)
 assert.equal(draft.answers[0],result.answers[0].text)
 assert.deepEqual(draft.trace.answerSources,[['accuracy']])
 assert.deepEqual(draft.trace.summary,['accuracy','report'])
 assert.deepEqual(draft.trace.letter,[[],['accuracy'],[]])
 assert.ok(draft.resume.indexOf('• Used SQL')<draft.resume.indexOf('• Built Power BI'))
 assert.ok(!draft.resume.includes(result.strategy.gap))
 assert.ok(!JSON.stringify(request).includes(profile.name))
})
test('refuse unconnected, overlong or ungrounded drafts and keep sensitive questions out',async()=>{
 for(const bad of [r=>r.ids[0]='other',r=>r.skills[0]='unsupported',r=>r.summary[0].ids=[],r=>r.letter[1].ids=['mapping'],
  r=>r.answers[0].text='a'.repeat(161),r=>r.answers[0].ids=['other'],r=>r.letter[0].text+=' email@example.org',r=>r.ids[2]='accuracy']){
  const r=structuredClone(result);bad(r)
  assert.throws(()=>reviewPlan(request,r))
 }
 assert.throws(()=>strategyRequest(profile,job,plan,null,[{label:'What salary do you require?',limit:160}]))
 await assert.rejects(run({audit:u=>({...approve(u),supported:u.part!=='letter'})}),/Withheld/)
 await assert.rejects(run({audit:u=>({...approve(u),part:'summary'})}),/Withheld/)
 await assert.rejects(run({audit:u=>({...approve(u),quotes:{}})}),/Withheld/)
 await assert.rejects(run({audit:u=>({...approve(u),reason:'Worked at Sample Markets.'})}),/Withheld/)
 await assert.rejects(run({audit:null}),/separate reviewer/)
})
test('auditor must match each quotation to the correct career record',async()=>{
 const unrelated=u=>({...approve(u),quotes:Object.fromEntries(u.records.map(r=>[r.id,'A fabricated citation.']))})
 await assert.rejects(run({audit:unrelated}),/Withheld/)
 await assert.rejects(run({write:()=>({...result,heading:'Chief Executive Officer'})}),/subject heading/)
 const changed=structuredClone(profile)
 await assert.rejects(coordinatedDraft(changed,job,plan,null,{questions,write:()=>result,audit:u=>{
   changed.name='Different applicant'
   return approve(u)
 }}),/Inputs changed/)
})

import {planReviewMessage} from './application-plan.mjs'
test('withholding reasons distinguish decisions from invalid reviews without disclosing model content',async()=>{
 const privateText='Sensitive reviewer detail'
 for(const [invalid,reason] of [
  [{part:'letter'},/complete decision/],
  [{supported:false},/did not support/],
  [{relevant:false},/mismatch/],
  [{reason:'Unverified '+privateText},/explanation/],
  [{quotes:[]},/required set/],
  [{quotes:{accuracy:privateText,report:privateText}},/could not be verified/]
 ]){
  await assert.rejects(run({audit:u=>({...approve(u),reason:privateText,...invalid})}),e=>{
    const message=planReviewMessage(e)
    assert.match(message,/Withheld after summary review/)
    assert.match(message,reason)
    assert.ok(!message.includes(privateText))
    return true
  })
 }
 const outside=Error('Application plan needs review. '+privateText)
 assert.equal(planReviewMessage(outside),'')
 await assert.rejects(run({audit:()=>{throw outside}}),e=>e===outside)
})

import {salutationName} from './application-plan.mjs'
test('the greeting adopts consistent employer case without changing the company or borrowing another name',()=>{
 const name=description=>salutationName({company:'Exampleworks',description})
 assert.equal(name('ExampleWorks serves retailers. At ExampleWorks we check reports.'),'ExampleWorks')
 assert.equal(name('ExampleWorks partners with AnotherCompany.'),'Exampleworks')
 assert.equal(name('ExampleWorks Labs. ExampleWORKS Labs.'),'Exampleworks')
 assert.equal(name('OtherExampleWorks, OtherExampleWorks.'),'Exampleworks')
})
test('target headlines stay out of the résumé even when the audit accepts them',async()=>{
 const heading='Who gets the next call'
 const draft=await run({write:()=>({...result,heading})})
 assert.ok(draft.resume.includes('PROFESSIONAL SUMMARY'))
 assert.ok(!draft.resume.includes(heading.toUpperCase()))
})

test('local timeline supplements follow the chosen bullet for the same role',async()=>{
 const supplement={...extra('support','Checked records for missing dates.'),job:'logistics',direct:1}
 const items=profile.items.map(i=>i.id==='mapping'?{...i,job:'retail'}:i).concat(supplement)
 const p={...profile,items}
 const full={...plan,selected:items,other:[]}
 const draft=await coordinatedDraft(p,job,full,null,{questions,write:()=>result,audit:approve})
 const lead=items.find(i=>i.id==='launch').text
 assert.ok(draft.resume.includes(lead)&&draft.resume.includes(supplement.text))
 assert.ok(draft.resume.indexOf(lead)<draft.resume.indexOf(supplement.text))
 assert.deepEqual(draft.trace.sources.map(x=>x.id),[...result.ids,'support'])
 assert.ok(!draft.trace.summary.includes('support')&&!draft.trace.letter.flat().includes('support'))
})

test('independent prose requires one selected project per line and its own factual verdict',async()=>{
 const source={id:'demo',independent:true,text:'Built a dashboard using synthetic records.',limits:[],employer:'Independent work'}
 const brief={...request,evidence:[...request.evidence,source],bulletIds:['demo']}
 const bullet=row('Designed a dashboard to flag missing values.','demo')
 const complete={...result,ids:[...result.ids,'demo'],bullets:[bullet]}
 const units=reviewPlan(brief,complete)
 assert.deepEqual(units.map(u=>u.part),['summary','letter','answers0','independent'])
 assert.deepEqual(units.at(-1).records,[source])
 assert.deepEqual(units.at(-1).passages,[bullet])
 for(const bullets of [[],[bullet,bullet],[row('Reviewed orders.','accuracy')],[row('Analyzed actual records.','demo')],[row('Mixed projects.','demo','accuracy')]])
   assert.throws(()=>reviewPlan(brief,{...complete,bullets}))
 assert.throws(()=>reviewPlan(request,complete))
 await assert.rejects(run({prepareRequest:()=>brief,write:()=>complete,
  audit:unit=>({...approve(unit),supported:unit.part!=='independent'})}),/Withheld after independent/)
})

test('employment edits cannot mix sources, inflate credit, change the audience or invent metrics',()=>{
 const employment=[['accuracy','report','returns','planning'],['launch','mapping']]
 const brief={...request,employment}
 const check=(experience,b=brief)=>reviewPlan(b,{...result,experience})
 const edit=row('Checked for duplicate returns using SQL.','accuracy')
 assert.equal(check([edit]).at(-1).part,'experience')
 for(const edits of [[edit,edit],[row('Combined these actions.','accuracy','launch')],[row('Built a portal.','missing')],
  [row('Owned and led the onboarding program.','launch')],[row('Improved onboarding by 70%.','launch')],
  [row('Added checks.\n• Added a job.','accuracy')],[row('Changed titles.','report','accuracy')]])
   assert.throws(()=>check(edits),/employment/)
 const limited={...brief,evidence:brief.evidence.map(e=>e.id==='report'?{...e,others:'Reports specified by her, built by others.',limits:['Software was internal-customer-facing']}:e)}
 assert.throws(()=>check([row('Built reports for external customers.','report')],limited))
 assert.throws(()=>check([row('Built reports for managers.','report')],limited))
 assert.throws(()=>check([edit],request))
})
test('an omitted position can get one reviewed line without becoming summary or answer evidence',async()=>{
 const extraItem={...extra('older','Reviewed returns for the shipping desk.'),job:'olderJob'}
 const second={...extra('other','Coordinated shipment schedules.'),job:'olderJob'}
 const p={...profile,jobs:[...profile.jobs,{id:'olderJob',name:'Early job',title:'Clerk',start:'2018-01',end:'2019-01'}],
   items:[...profile.items,extraItem,second]}
 const prepareRequest=r=>({...r,employment:[['older','other']]})
 const edit=row('Checked returns at the shipping desk.','older')
 const draft=await coordinatedDraft(p,job,previewPlan(p,job),null,{questions,prepareRequest,
   write:()=>({...result,experience:[edit]}),audit:approve})
 assert(draft.resume.includes(edit.text))
 assert.deepEqual(draft.trace.answerSources,[['accuracy']])
 assert(!draft.trace.summary.includes('older'))
 await assert.rejects(coordinatedDraft(p,job,previewPlan(p,job),null,{questions,prepareRequest,
   write:()=>({...result,experience:[edit,row('Coordinated shipments.','other')]}),audit:approve}),/employment/)
})
