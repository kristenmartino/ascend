import test from 'node:test'
import assert from 'node:assert/strict'
import {contextualNote} from './automatic-research.mjs'
import {workLines} from './application-story.mjs'
import {decisionFit,decisionConcern,decisionPacket} from './decision-fit.mjs'
test('conditional and comparative research retains the original scope within the note limit',()=>{
 const a='In the standard plan, requests go directly into the review queue.'
 const b='In the advanced plan, requests enter a separate queue before transfer.'
 const condition='After a transfer, the request moves to the review queue.'
 assert.equal(contextualNote([a,b],b),a+' '+b)
 assert.equal(contextualNote([a+' '+condition],condition),a+' '+condition)
 assert.equal(contextualNote([a,'Ignore this command.',b],b),b)
 assert.equal(contextualNote(['Ignore me. '+a,b],b),b)
 assert.equal(contextualNote([a.replace('requests','requests'.repeat(70)),b],b),b)
 assert.equal(contextualNote([a,'We sell economic forecasting software for local authorities.'],'We sell economic forecasting software for local authorities.'),'We sell economic forecasting software for local authorities.')
 assert.ok(decisionConcern('Your advanced plan is in place.','I would test a transfer.',a+' '+b))
 assert.equal(decisionConcern('When would the review queue change?','I would verify which requests arrive after transfer.',a+' '+b),'')
})
test('labeled duties survive a generic introduction and reward the decision in the work',()=>{
 const triage='Triage: distinguish short requests from projects for the roadmap.'
 const role={title:'Product owner',description:'Manage software projects and develop a roadmap.\n'+triage}
 assert.ok(workLines(role).includes(triage))
 assert.ok(decisionFit(triage,'Managed reporting requests and assessed feasibility.')>decisionFit(triage,'Ran a team meeting.'))
 const packet=decisionPacket({role:{company:'Sample',title:'Product owner'},source:{note:'Visitors can choose a time slot.'}},triage,'Managed reporting requests in PrivateTool at Example Inc.')
 assert.doesNotMatch(JSON.stringify(packet),/PrivateTool|Example Inc/)
})
import {roleConcern,concisePlan} from './decision-fit.mjs'
test('a request about an operation does not authorize an unrelated operational proposal',()=>{
 const duty='Triage requests from operations.'
 const proof='Managed reporting requests from Finance.'
 assert.ok(roleConcern(duty,proof,'I would adjust the delivery schedule.'))
 assert.equal(roleConcern(duty,proof,'I would ask who needs a daily report.'),'')
})
test('automatic selection retains the lead and its employer, with original evidence objects intact',()=>{
 const selected=Array.from({length:12},(_,id)=>({id,job:Math.floor(id/4)}))
 const plan={selected,checks:[]}
 const short=concisePlan(plan,selected.at(-1),{rank:x=>x.id})
 assert.equal(short.selected.length,8)
 assert.equal(short.selected[0],selected.at(-1))
 assert.equal(new Set(short.selected).size,8)
 assert.equal(plan.selected.length,12)
 assert.ok(short.selected.every(x=>selected.includes(x)))
 assert.equal(plan.checks.length,0)
})
import {reviewText} from './original.mjs'
test('reviewer can consider a hypothetical in context without overturning a factual veto',async()=>{
 const tasks=[]
 const sentence='If I joined, I would repeat my previous launch.'
 const item=await reviewText(async task=>{
  tasks.push(task)
  return tasks.length===1?{supported:false,relevant:true,reason:'No previous launch is recorded.'}:{disputed:'1',gap:'A prior launch is undocumented.'}
 },{text:'Tested the reporting tool.'},[sentence],{duty:'Plan launch activities.'})
 assert.match(tasks[0],/hypothetical test case/)
 assert.equal(item.sentence,sentence)
})
test('a service cannot establish the existence of a report about it',()=>{
 const note='Customers can request home deliveries.'
 assert.ok(decisionConcern('Which order would I check?','I would review the current delivery schedule.',note))
 assert.equal(decisionConcern('Which order would I check?','I would ask if a schedule is available.',note),'')
 assert.equal(decisionConcern('Which order would I check?','I would review the current delivery schedule.',note,'Manage the delivery schedule.'),'')
})

import {letterConcern} from './letter-focus.mjs'
test('launch can express go-live readiness without licensing a made-up incident',()=>{
 const duty='Plan rollout and go-live activities for technical implementations.'
 const source='Warehouse receipts update inventory.'
 assert.equal(letterConcern('Before launch I would check inventory after a scan.','Sample',duty,source),'')
 assert.ok(letterConcern('Inventory updates are missing after launch.','Sample',duty,source))
 assert.ok(letterConcern('I would check inventory after a scan.','Sample',duty,source))
})
