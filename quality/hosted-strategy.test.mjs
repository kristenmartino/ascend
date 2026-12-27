import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'
const extra=(id,text)=>({...sampleProfile.items[0],id,variant:id+'-v1',text})
const profile={...sampleProfile,items:[...sampleProfile.items,extra('planning','Planned the store calendar.'),extra('returns','Reviewed weekly returns.')]}
const job={...sampleJobs[0],descriptionKind:'full'}
const row=(text,...ids)=>({text,ids})
const result={strategy:{need:'Weekly reporting.',caseForInterview:'Reconcile returns and sales.',gap:'No external rollout evidence.',researchEffect:'Posting only.'},
 ids:['accuracy','report','launch','mapping','returns','planning'],skills:['sql','bi','delivery'],
 summary:[row('Investigated sales reporting discrepancies using SQL.','accuracy'),row('Built Power BI reports for managers.','report')],
 letter:[row('I would start with a returned order at Sample Markets.'),row('At Example Retail I checked for duplicate returns.','accuracy'),row('I would ask a store manager which week should reflect that change.')],
 answers:[row('I used SQL to compare warehouse records and sales reports.','accuracy')]}
const approve=({part,records})=>({part,quotes:Object.fromEntries(records.map(r=>[r.id,r.text])),supported:true,relevant:true,reason:'Supported by the record.'})
import {hostedStrategy} from './hosted-strategy.mjs'
import {createRouter} from '../routing/models.mjs'
import {prepare,project} from '../routing/packet.mjs'
import {readUsage} from '../routing/service.mjs'
function scenario({reject=false,stale=false,first,final,inspect=()=>{}}={}){
 const listing={...job}
 const calls=[]
 const open=route=>({destroy(){},async prompt(input){
   const packet=project(route,input),spec=prepare(packet)
   assert.ok(!spec.wire.includes(profile.name))
   assert.equal(route.effort,spec.route.effort)
   calls.push(route.persona)
   const revision={...result,heading:'Sales reporting',answers:[]}
   inspect(route.persona,packet.input,JSON.parse(spec.wire).input[0].content)
   let value=JSON.stringify({...revision,...(route.persona==='writer'?first:final)})
   if(route.persona==='writer'){
     assert.equal(spec.coordinated,true)
     assert.throws(()=>prepare({...packet,input:{...packet.input,profile}}))
     assert.throws(()=>prepare({...packet,input:{...packet.input,brief:{...packet.input.brief,questions:[{label:'Are you a citizen?',limit:100}]}}}))
   }
   if(route.persona==='critic')value='Keep the concrete example.'
   if(route.persona==='audit'){
     assert.ok(!spec.wire.includes(result.strategy.gap))
     const rows=packet.input.units.map(approve)
     if(reject)rows[reject==='summary'?0:1].supported=false
     if(stale)listing.title+=' revised'
     value=JSON.stringify({rows})
   }
   const raw={status:'completed',model:spec.route.model,usage:{input_tokens:100,output_tokens:45,total_tokens:145},output:[{type:'message',status:'completed',role:'assistant',content:[{type:'output_text',text:value}]}]}
   return readUsage(spec,raw).value
 }})
 const models=createRouter({connectors:['high','medium'].map(effort=>({model:'gpt-6.3-astra',effort,open}))})
 return {calls,run:()=>hostedStrategy({profile,job:listing,models,signal:new AbortController().signal})}
}
test('hosted comparison sends bounded sources and checks metered responses before local assembly',async()=>{
 const {calls,run}=scenario()
 const draft=await run()
 assert.deepEqual(calls,['writer','critic','revision','audit'])
 assert.deepEqual(draft.log.map(s=>s.effort),['high','medium','high','medium'])
 assert.ok(draft.resume.includes(profile.name.toUpperCase())&&draft.coverLetter.includes(result.letter[1].text))
})
test('a negative review or changed inputs withholds the package without retry',async()=>{
 for(const mode of ['reject','stale']){
   const {calls,run}=scenario({[mode]:true})
   await assert.rejects(run,mode==='reject'?/Withheld after letter/:/Inputs changed/)
   assert.equal(calls.length,4)
 }
})

import {boundedBrief} from './hosted-strategy.mjs'
test('a professional question can retrieve overlooked employment without raising the limit or claiming a skill',()=>{
 const selected=Array.from({length:12},(_,i)=>extra('project'+i,'Reviewed store reports.'))
 const other=[extra('resolution','Resolved billing discrepancies between invoices and receipts.')]
 const evidence=[...selected,...other],base={selected,other,skills:[]}
 const request={role:{...job,description:'Review store reports.'},questions:[],evidence,skills:[{id:'unrelated',links:['unselected']}]}
 const original=boundedBrief(request,base)
 assert.deepEqual(original.evidence,selected)
 assert.deepEqual(boundedBrief({...request,questions:[{label:'What was your role?'}]},base).evidence,selected)
 const targeted=boundedBrief({...request,questions:[{label:'Describe a discrepancy you investigated.'}]},base)
 assert.equal(targeted.evidence.length,12)
 assert.deepEqual(targeted.evidence.slice(0,5),selected.slice(0,5))
 assert.ok(targeted.evidence.includes(other[0]))
 assert.deepEqual(targeted.skills,[])
 assert.equal(new Set(targeted.evidence.map(e=>e.id)).size,12)
})

import {previewLearning} from './hosted-strategy.mjs'
test('broad course hits do not displace experience and targeted training keeps its credential',()=>{
 const learning={credentials:[{id:'credential',selected:true}],subjects:[],
  projects:[{id:'general',selected:true,hits:['startup','GTM']},{id:'specific',selected:true,hits:['document retrieval']},{id:'off',selected:false,hits:['web search']}]}
 const view=previewLearning({learning})
 assert.deepEqual(view.projects.map(x=>x.selected),[false,true,false])
 assert.ok(view.credentials[0].selected&&learning.projects[0].selected)
 assert.equal(previewLearning({}),null)
})
test('job duties can surface direct commercial work ahead of incidental terms, preserving source boundaries',()=>{
 const selected=Array.from({length:12},(_,i)=>extra('case'+i,'Prepared weekly sales reports.'))
 for(const [title,text] of [['Sales Commissions Analyst','Reviewed invoices at financial close.'],
   ['Product Manager, Payments','Helped define subscription billing rules.'],
   ['Procurement Analyst','Tested access permissions with a colleague.'],
   ['Revenue Operations Analyst','Measured churn.']]){
   const evidence={...extra('example',text),limits:['No sole ownership.']}
   const base={selected,other:[evidence],skills:[]}
   const request={role:{...job,title},questions:[],evidence:[...selected,evidence],skills:[]}
   const brief=boundedBrief(request,base)
   assert.equal(brief.evidence.length,12)
   assert.deepEqual(brief.evidence.slice(0,5),selected.slice(0,5))
   assert.equal(brief.evidence[5],evidence)
 }
})

test('a relevant independent demonstration retains its restrictions and cannot confer a job skill',()=>{
 const selected=Array.from({length:12},(_,i)=>extra('row'+i,'Reviewed weekly reports.'))
 const demo={...extra('example','Healthcare reporting and reconciliation using fictional records.'),job:'EMP-INDEPENDENT',independent:true,limits:['Synthetic only.']}
 const base={selected,other:[demo],skills:[]}
 const request={role:{...job,description:'Coordinate healthcare implementation and mapping.'},questions:[],evidence:[...selected,demo],skills:[{id:'private',links:[demo.id]}]}
 const brief=boundedBrief(request,base)
 assert.equal(brief.evidence[5],demo)
 assert.deepEqual(brief.skills,[])
})

const copiedSummary=[result.summary[0],row(profile.items[0].text,'report')]
test('revision locates copied summary prose even after an earlier check fails, without quoting the draft',async()=>{
 const first={skills:[],summary:copiedSummary}
 const {calls,run}=scenario({first,inspect(persona,input,instructions){
   if(persona==='audit'){
     assert.doesNotMatch(instructions,/sentence in isolation/)
     assert.equal(input.units[0].text,result.summary.map(p=>p.text).join(' '))
     return
   }
   assert.match(instructions,/summary sentence in isolation using only its cited records/)
   if(persona==='revision'){
     assert.equal(input.checks.length,2)
     assert.match(input.checks[1],/summary sentence\(s\) 2/)
     assert.ok(!input.checks.join(' ').includes(profile.items[0].text))
   }
 }})
 await run()
 assert.deepEqual(calls,['writer','critic','revision','audit'])
})
test('a match spanning summary sentences gets feedback and a copied revision is still withheld',async()=>{
 const words=profile.items[0].text.split(' ')
 const first={summary:[row(words.slice(0,8).join(' ')+'.','report'),row(words.slice(8).join(' '),'accuracy')]}
 const {calls,run}=scenario({first,final:{summary:copiedSummary},inspect(persona,input){
   if(persona==='revision')assert.match(input.checks.join(' '),/across sentence boundaries/)
 }})
 await assert.rejects(run,/Rewrite copied summary wording/)
 assert.deepEqual(calls,['writer','critic','revision'])
})
test('a factual summary veto still withholds both documents without another request',async()=>{
 const {calls,run}=scenario({reject:'summary',inspect(persona,input){
   if(persona==='revision')assert.deepEqual(input.checks,[])
 }})
 await assert.rejects(run,/Withheld after summary review.*did not support/)
 assert.equal(calls.length,4)
})
