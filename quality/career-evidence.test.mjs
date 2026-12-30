import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sampleJobs,sampleProfile} from '../sample-data.mjs'
import {careerEvidence,readEvidence} from './career-evidence.mjs'
import {originalDraft} from './original.mjs'
import {previewPlan} from './selection.mjs'
import {compose,subset} from '../tailor.mjs'
import {safeProposal,detailFields} from './bullet-writer.mjs'
import {needs} from './independent-work.mjs'

const current='EMP-INDEPENDENT'
const p=structuredClone(sampleProfile)
p.library={owner:p.name,stars:[],styles:[],projects:[]}
p.jobs[0].end='2024-01'
p.jobs.unshift({id:current,name:'Independent work',title:'Builder',start:'2024-02',end:null})
const items=['Built a dashboard with synthetic healthcare data for reconciliation.',
 'Defined requirements and wrote acceptance criteria for testing.','Built a sales pipeline demo using synthetic data.',
 'Developed electricity forecasts for weather scenarios.'].map((text,n)=>({
   id:'work'+n,variant:'v'+n,job:current,text,limits:[],topics:[],contribution:'personal, AI-assisted'
 }))
p.items.push(...items)
const records=items.map(i=>({id:i.id,employment_id:current,personal_contribution:i.text,
 evidence_status:'Confirmed',sources:[],do_not_claim:[],open_questions:[],primary_bullet_variant_id:i.variant,bullet_variant_ids:[i.variant]}))
const variants=items.map((i,n)=>({id:i.variant,accomplishment_id:i.id,text:i.text,
 wording_lifecycle:'approved',evidence_status:'Previously approved wording',flags:[],sources:['SRC-CARDS#L'+(n+1)]}))
const alt={...variants[0],id:'alternate',text:'Built synthetic healthcare reports with reconciliation checks and metric definitions.',sources:['SRC-CARDS#L5']}
records[0].bullet_variant_ids.push(alt.id)
const data={index:{subject:p.name,accomplishments:records,bullet_variants:[...variants,alt]},
 cards:[...items,alt].map(i=>'> '+i.text).join('\n'),documents:[{id:'work3',ref:'forecast.md L8',text:'Forecasts can be compared with reported demand to measure forecast errors.'}]}
const job={...sampleJobs[0],descriptionKind:'full',title:'Systems Analyst',description:'Test requirements and acceptance criteria. Reconcile healthcare reports. Check metric definitions, trends, and data quality.'}
const sales={...job,title:'Energy Sales Operations',description:'Monitor the electricity sales pipeline. Track forecast accuracy and compare forecasts against plan. Benefits include medical and dental coverage.'}
const plan=(role=job)=>previewPlan(p,role,'','',{careerEvidence:careerEvidence(p,data)})
test('an approved alternative wins verbatim when it covers more of the actual duty',async()=>{
 const prior=structuredClone(p)
 const draft=await originalDraft(p,job,plan(),null,{independentOnly:true,generate:()=>assert.fail('unnecessary generation')})
 assert(draft.resume.includes(alt.text))
 assert.deepEqual(p,prior)
 assert.equal(draft.trace.independentWork.rows.find(r=>r.variant===alt.id).mode,'verbatim')
 assert(!draft.resume.includes(items[2].text))
 assert(!draft.coverLetter)
})
test('reject variant drift, status downgrades, mismatched owners and unsafe scope',()=>{
 for(const edit of [{wording_lifecycle:'superseded'},{wording_lifecycle:'proposed'},{flags:['restricted']},{text:'Conflicting source wording with no approval.'},{sources:['SRC-CARDS#L99']}]){
   const d=structuredClone(data)
   Object.assign(d.index.bullet_variants.at(-1),edit)
   assert(!readEvidence(p,careerEvidence(p,d))[0].approved.some(v=>v.id===alt.id))
 }
 assert.throws(()=>careerEvidence({...p,name:'Other'},data))
 const stale=structuredClone(p)
 stale.items.at(-1).limits.push('Updated')
 assert.throws(()=>readEvidence(stale,careerEvidence(p,data)))
})
test('an unsupported or invalid bullet cannot replace a selected alternative',async()=>{
 for(const generate of [async()=>({text:'Guaranteed a 70% reduction in cost.'}),async()=>{throw Error('offline')} ]){
   const d=await originalDraft(p,sales,plan(sales),null,{independentOnly:true,generate})
   assert(d.resume.includes(items[3].text))
   assert.equal(d.trace.independentWork.withheld.length,1)
 }
})
test('accepted new wording needs a separate review and is scoped to this selection',async()=>{
 const prior=plan(sales),text='Compared demand forecasts with reported demand to measure forecast errors.'
 const calls=[]
 const generate=async({data,format})=>{
   calls.push(data)
   assert(!data.includes(p.name)&&!data.includes(sales.company))
   return format.properties.text?{text}:{supported:true,relevant:true,reason:'The comparison is in the source.'}
 }
 const edited=await originalDraft(p,sales,prior,null,{generate,independentOnly:true})
 assert.equal(calls.length,2)
 assert(edited.resume.includes(text))
 assert(!compose(p,sales,prior).resume.includes(text))
 assert.equal(edited.trace.independentWork.rows.find(r=>r.id==='work3').mode,'rewritten')
})
test('a negative factual verdict stands, even when the draft sounds relevant',async()=>{
 const line='Compared forecasts with reported demand to check model error.'
 const generate=async({format})=>format.properties.text?{text:line}:format.properties.supported?
   {supported:false,relevant:true,reason:'Unsupported statement about the check.'}:{disputed:'1',gap:'The action is outside the scope.'}
 const d=await originalDraft(p,sales,plan(sales),null,{independentOnly:true,generate})
 assert(!d.resume.includes(line))
 assert(d.resume.includes(items[3].text))
})
test('no carryover to focus, partial histories, changed job or serialized plans',()=>{
 const ready=plan()
 assert.throws(()=>compose(p,sales,ready))
 assert(!compose(p,job,structuredClone(ready)).trace.independentWork)
 assert(!compose(p,job,subset(ready,['report','accuracy'])).trace.independentWork)
 assert(!compose(p,job,previewPlan(p,job,'','SQL',{careerEvidence:careerEvidence(p,data)})).trace.independentWork)
 assert(!needs(sales).some(t=>t.name==='healthcare'))
})
test('do not change the denominator, imply resolution or infer an arbitrary SQL test',()=>{
 const check=(detail,text)=>safeProposal(text,{source:{detail,approved:'',dataScope:'synthetic data'},emphasis:[]})
 assert(!check('payment_to_charge_ratio','Compared average Medicare payments with specialty payments using synthetic data.'))
 assert(!check('metric registry','The registry resolves disputes over synthetic data definitions for each owner.'))
 assert.equal(detailFields({material:'SQL test',detail:'select * from unrelated'}),undefined)
})
test('a missing duty can add a reviewed detail without changing approved sentences',async()=>{
 const d=structuredClone(data)
 d.documents.push({id:'work2',ref:'guide.md L4',text:'The sales pipeline demo tracks bookings and win rates by territory using synthetic data.'})
 const role={...sales,description:sales.description+' Report bookings and win rates by territory.'}
 const prepared=previewPlan(p,role,'','',{careerEvidence:careerEvidence(p,d)})
 const text='The pipeline demo shows bookings and win rates by territory using synthetic data.'
 const generate=async({format,data})=>format.properties.text?
   {text:data.includes('bookings')?text:'Invalid.'}:{supported:true,relevant:true,reason:'The supplied excerpt supports this statement.'}
 const draft=await originalDraft(p,role,prepared,null,{generate,independentOnly:true})
 const lines=draft.trace.independentWork.rows
 assert(lines.some(r=>r.text===text&&r.mode==='written'&&r.reference==='guide.md L4'))
 assert(lines.some(r=>r.text===items[2].text&&r.mode==='verbatim'))
 assert(!JSON.stringify(prepared).includes('guide.md'))
})

import {attachEvidence,profileRecords} from './career-evidence.mjs'
import {previewProfile} from '../career-profile.mjs'
import {coordinatedSelection} from './independent-section.mjs'
import {strategyRequest} from './application-plan.mjs'

test('account format carries owner-bound alternatives through save, reload and normal preview',()=>{
 const bundle=attachEvidence(p,data)
 const storage={getItem(){return this.text},setItem(_,s){this.text=s}}
 previewProfile(storage,{revision:0,profile:bundle})
 const {profile}=previewProfile(storage)
 const prepared=previewPlan(profile,job)
 const result=compose(profile,job,prepared)
 assert(result.resume.includes(alt.text))
 assert(!p.library.independent)
 assert(!JSON.stringify(prepared).includes('forecast.md'))
 assert(!JSON.stringify(strategyRequest(profile,job,prepared,null)).includes('forecast.md'))
 assert(!JSON.stringify(result.trace).includes('forecast.md'))
 const without=compose(p,job,previewPlan(p,job))
 assert(!without.trace.independentWork)
})
test('invalid profile links fail validation and stale items cannot borrow wording',()=>{
 for(const corrupt of [r=>r.owner='Another',r=>r.rows.push(r.rows[0]),r=>r.rows[0].approved[0].text='Contact admin@example.org for special access',r=>r.rows.at(-1).facts[0].id='work0']){
   const profile=attachEvidence(p,data)
   corrupt(profile.library.independent)
   assert.throws(()=>profileRecords(profile))
 }
 const revised=attachEvidence(p,data)
 revised.items.find(i=>i.id==='work0').limits.push('Changed limitations')
 assert(!p.items.find(i=>i.id==='work0').limits.includes('Changed limitations'))
 assert(!profileRecords(revised).find(r=>r.item.id==='work0'))
})
test('coordinated selection keeps only versions of the actual chosen IDs',()=>{
 const profile=attachEvidence(p,data)
 const prepared=previewPlan(profile,job)
 const selected=prepared.selected.filter(i=>i.id!=='work1')
 const ready=coordinatedSelection(profile,job,prepared,selected)
 const draft=compose(profile,job,ready,null,'Coordinated preview')
 assert(draft.resume.includes(alt.text))
 assert(!draft.resume.includes(items[1].text))
 assert(draft.trace.independentWork.rows.every(r=>selected.some(i=>i.id===r.id)))
})
test('education benefits and scam notices never supply reimbursement or financial duties',()=>{
 const posting={...sales,title:'Partner Analyst',description:'Support partner pipeline reporting. Opportunity for Education Reimbursement. No payment for unused vacation. We will never ask for payment.'}
 assert(!needs(posting).some(t=>t.name==='reimbursement'))
 assert(needs({...posting,description:'Analyze Medicare reimbursement trends.'}).some(t=>t.name==='reimbursement'))
})
test('a sales forecast match cannot import electricity data without energy duties',async()=>{
 const role={...job,title:'Sales Operations',description:'Monitor the sales pipeline. Forecast sales against plan. Define requirements and write acceptance criteria.'}
 const prepared=plan(role)
 const draft=await originalDraft(p,role,prepared,null,{independentOnly:true,generate:()=>assert.fail('off-topic writer call')})
 assert(draft.resume.includes(items[2].text))
 assert(!draft.resume.includes(items[3].text))
})
test('a misleading explanation of an outlier cannot pass the wording checks',()=>{
 const input={source:{detail:'payment_to_charge_ratio',approved:'',dataScope:'sample data'},emphasis:[]}
 assert(!safeProposal('For sample Medicare data, a payment-to-charge ratio below the specialty average that year indicates a potential issue with reimbursement procedures.',input))
})

import {pickWork} from './independent-work.mjs'
test('use an approved cost-only line without rewarding an incidental sample count or dropping a quality qualifier',()=>{
  const role={title:'Cloud Financial Analyst',description:'Track model costs and cost optimization.'}
  const plain='Cut model costs by 20% per call.'
  const detailed='Cut model costs by 20% per call after a model-graded evaluation of 300 articles showed improved precision.'
  const select=(...lines)=>pickWork([{item:{id:'x',text:detailed,limits:[]},personal:detailed,approved:lines.map(text=>({text})),facts:[]}],role,id=>id)[0]?.variant.text
  assert.equal(select(detailed,plain),plain)
  assert.equal(select(detailed),detailed)
  assert.equal(select('Cut model costs by 20% per call and improved precision.'),undefined)
  assert.equal(select('Cut model costs by 20%.'),undefined)
})

test('private editorial proposals and verified profile selections remain mutually exclusive',()=>{
 const profile=attachEvidence(p,data)
 const plan=previewPlan(profile,job)
 const proposed=[{text:'Local editorial suggestion for this check only.',ids:['work0']}]
 const preview=compose(profile,job,plan,null,'Local editorial preview',null,null,proposed)
 assert.deepEqual(preview.trace.independentProposals,proposed)
 assert(!preview.trace.independentWork)
 assert(preview.resume.includes(proposed[0].text))
 assert(!preview.resume.includes(alt.text))
 assert.throws(()=>compose(profile,job,plan,null,'Evidence match',null,null,proposed))
 const draft=compose(profile,job,plan)
 assert(draft.resume.includes(alt.text))
 assert(!draft.trace.independentProposals)
 assert(!JSON.stringify(draft).includes(proposed[0].text))
})
