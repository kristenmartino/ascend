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
function scenario({reject=false,stale=false}={}){
 const listing={...job}
 const calls=[]
 const open=route=>({destroy(){},async prompt(input){
   const packet=project(route,input),spec=prepare(packet)
   assert.ok(!spec.wire.includes(profile.name))
   assert.equal(route.effort,spec.route.effort)
   calls.push(route.persona)
   const revision={...result,heading:'Sales reporting',answers:[]}
   let value=JSON.stringify(revision)
   if(route.persona==='writer'){
     assert.equal(spec.coordinated,true)
     assert.throws(()=>prepare({...packet,input:{...packet.input,profile}}))
     assert.throws(()=>prepare({...packet,input:{...packet.input,brief:{...packet.input.brief,questions:[{label:'Are you a citizen?',limit:100}]}}}))
   }
   if(route.persona==='critic')value='Keep the concrete example.'
   if(route.persona==='audit'){
     assert.ok(!spec.wire.includes(result.strategy.gap))
     const rows=packet.input.units.map(approve)
     if(reject)rows[1].supported=false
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
