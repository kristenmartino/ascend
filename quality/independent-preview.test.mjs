import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'
import {localResume,sourceStamp} from './independent-preview.mjs'
import {previewPlan} from './selection.mjs'
import {compose,chooseLearning,subset} from '../tailor.mjs'

const item={job:'EMP-INDEPENDENT',id:'demo',variant:'demo-v1',text:'Built a dashboard with synthetic order data.',contribution:'personal, AI-assisted',topics:[],limits:['Synthetic only']}
const p=structuredClone(sampleProfile)
p.jobs[0].end='2024-01'
p.jobs.unshift({id:item.job,name:'Independent',title:'Designer',start:'2024-02',end:null})
p.items.push(item)
const role=sampleJobs[0]
const row=(slot,when,text)=>({slot,ids:['demo'],when:[when],text,references:['Example specification']})
const lib={stamps:{demo:sourceStamp(p,item)},rows:[
 {...row('design',['reporting'],'Designed an order dashboard with AI assistance.'),designOnly:true},
 row('check',['sql','reconcile'],'Added AI-assisted SQL checks for duplicate orders in synthetic data.'),
 row('check',['reconcile'],'Used AI assistance to check synthetic orders.'),
 row('health',['health'],'Built an AI-assisted synthetic claims report.')
]}
const normal=(r,focus='')=>{
 const plan=previewPlan(p,r,'',focus)
 return compose(p,r,{...plan,learning:chooseLearning(plan)})
}
test('distinct capabilities can share a record, without changing source text or duplicating citations',()=>{
 const before=structuredClone(p)
 const out=localResume(p,role,lib)
 assert.deepEqual(out.trace.independentProposals.map(r=>r.text),lib.rows.slice(0,2).map(r=>r.text))
 assert.equal(out.trace.sources.filter(s=>s.id==='demo').length,1)
 assert(out.resume.includes('• '+lib.rows[0].text+'\n• '+lib.rows[1].text))
 assert(!out.resume.includes(item.text))
 assert(normal(role).resume.includes(item.text))
 assert.deepEqual(p,before)
 assert.equal(out.coverLetter,'')
})
test('selection follows duties across employers and ignores employee benefits and account enrollment',()=>{
 const r={...role,company:'Example Health',description:role.description+'\nProgressive Healthcare Options\nManage portal enrollment.\nCore Benefits include healthcare coverage.'}
 assert.deepEqual(localResume(p,r,lib).trace.independentProposals,localResume(p,role,lib).trace.independentProposals)
 assert.equal(localResume(p,{...r,description:r.description+'\nReconcile clinical results.'},lib).trace.independentProposals.length,3)
})
test('explicit focus, missing timeline and unrelated duties retain the ordinary planner',()=>{
 assert.deepEqual(localResume(p,role,lib,{focus:'SQL'}),normal(role,'SQL'))
 assert.deepEqual(localResume(p,sampleJobs[1],lib),normal(sampleJobs[1]))
 const incomplete=structuredClone(p)
 delete incomplete.jobs[0].end
 assert(!localResume(incomplete,role,lib).trace.independentProposals)
})
test('changed wording, source, variant, ownership, scope, dates or missing records fail closed',()=>{
 for(const key of ['text','variant','contribution','others','source','limits','scopes','topics','id','job']){
   const changed=structuredClone(p)
   changed.items.at(-1)[key]=['limits','scopes','topics'].includes(key)?['revised']:key==='job'?'retail':'changed'
   assert.throws(()=>localResume(changed,role,lib))
 }
 const changed=structuredClone(p)
 changed.jobs[0].title='Director'
 assert.throws(()=>localResume(changed,role,lib))
})
test('reject missing assistance, unqualified data, multiline content and unreferenced proposals',()=>{
 for(const edit of [{text:'Checked synthetic data.'},{text:'Used AI assistance to check orders.'},{text:'AI-assisted synthetic data.\n• Another claim.'},{references:[]}]){
   const changed=structuredClone(lib)
   Object.assign(changed.rows[1],edit)
   assert.throws(()=>localResume(p,role,changed))
 }
})
test('local proposals cannot pass through a custom selection or a coordinated writing call',()=>{
 const plan=previewPlan(p,role)
 for(const [q,research,writing] of [[subset(plan,['report','accuracy']),null,null],[plan,{},null],[plan,null,{}]])
   assert.throws(()=>compose(p,role,q,null,'Local editorial preview',research,writing,lib.rows),/only available/)
})

test('preserve section depth when the library has fewer matches than the original selection',()=>{
 const more=structuredClone(p)
 for(const [id,text] of [['returns','Designed reconciliation checks for returns.'],['returns2','Created sales pipeline reports.']])
   more.items.push({...item,id,variant:id+'-v1',text})
 const r={...role,description:role.description+' Review sales pipeline and forecasts. Test releases.'}
 more.items.at(-1).text='Built sales pipeline forecasts and tested releases.'
 more.items.at(-2).text='Designed reconciliation checks for returns.'
 const original=previewPlan(more,r)
 assert.equal(original.selected.filter(i=>i.job===item.job).length,3)
 assert.deepEqual(localResume(more,r,lib),compose(more,r,{...original,learning:chooseLearning(original)}))
})
test('equal duty matches prefer a scoped result over a secondary projection',()=>{
 const verbose=row('cost',['reporting'],'Used AI assistance on synthetic orders to cut cost per order by 18%. Estimated monthly spending fell 3%.')
 const scoped=row('cost',['reporting'],'Used AI assistance on synthetic orders to cut cost per order by 18%.')
 const catalog={...lib,rows:[lib.rows[0],verbose,scoped]}
 const out=localResume(p,role,catalog)
 assert(out.resume.includes(scoped.text))
 assert(!out.resume.includes('Estimated monthly'))
 assert.equal(catalog.rows[1].text,verbose.text)
})
