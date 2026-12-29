import {test} from 'node:test'
import assert from 'node:assert/strict'
import {hash,material,deliveryCard,destination} from './material.mjs'
import {handler} from './http.mjs'
import {rendererLayout,matchesApplication} from '../greenhouse-packet.mjs'
import {makePdf} from '../application-pdf.mjs'

const contact={first:'Alex',last:'Test',phone:'2025550100',email:'alex@example.invalid'}
const job={id:'fiction',company:'Test',url:'https://job-boards.greenhouse.io/fixture/jobs/54321',title:'QA specialist'}
const questions=[['dial','country',['United States +1']],['city','candidate-location',[]],['textarea','question_333',[]],['combo','question_91',['Yes','No']]]
  .map(([kind,key,choices])=>({kind,key,choices,label:key}))
const form={digest:'b'.repeat(64),questions,letter:false}
const context={contact,form,job}
const answers=['United States +1','Example, FL','A sample response','No']
const file=async text=>Buffer.from(await makePdf({...contact,...job,resume:text})).toString('base64')
test('a reviewed draft preserves exact bytes and is insensitive to object ordering',async()=>{
 const resume=await file('Sample resume')
 const packet=material(context,{answers,resume})
 const card=deliveryCard(packet,17,Date.now())
 assert.equal(card.files.resume.toString('base64'),resume)
 assert.deepEqual(card.target.screen.answers,answers)
 assert.equal(hash(packet),hash({files:packet.files,answers,record:packet.record}))
 assert.notEqual(hash(packet),hash(material(context,{answers,resume:await file('Changed resume')})))
 assert.throws(()=>material(context,{answers,resume,coverLetter:resume}))
 assert.throws(()=>material(context,{answers,resume:'Zm9v'}))
 assert.throws(()=>material(context,{answers:answers.slice(1),resume}))
 assert.throws(()=>material(context,{answers:[...answers.slice(0,-1),'Maybe'],resume}))
})
test('a second Greenhouse shape uses its own ids, and rejects substituted wire ids',()=>{
 const screen={letter:false,at:Date.now(),answers,digest:form.digest}
 const target={provider:'greenhouse',url:job.url,screen}
 const layout=rendererLayout(target,questions)
 assert.deepEqual(layout.fields,['333','91'])
 assert.equal(rendererLayout(target,[...questions.slice(0,-1),{...questions.at(-1),key:'question_333'}]),null)
 assert.equal(rendererLayout({...target,url:'https://fixture.invalid/test'},questions),null)
 const city={reviewed:answers[1],label:'Example',latitude:1,longitude:2}
 const params={destination:job.url,contact,screen,city,attachment:{matches:()=>true}}
 const data={first_name:contact.first,last_name:contact.last,email:contact.email,phone:'+1'+contact.phone,answers_attributes:{
  333:{question_id:'333',priority:0,text_value:answers[2]},91:{question_id:'91',priority:1,boolean_value:0}},
  demographic_answers:{},data_compliance:{},attachments:{},from_job_board_renderer:true,employments:{},location:city.label,
  latitude:'1',longitude:'2',resume_url:'fixture',resume_url_filename:'review.pdf',educations:{},mapped_url_token:null,appcast_click_id:null,time_zone:'UTC'}
 const matches=()=>matchesApplication(params,job.url.replace('job-boards','boards'),{job_application:data},undefined,layout)
 assert(matches())
 data.answers_attributes[91].question_id='92'
 assert(!matches())
})
test('duplicate aliases are normalized and unsupported hosts refused',()=>{
 assert.equal(destination(job.url),destination(job.url.replace('job-boards','boards')+'?x=1'))
 assert.throws(()=>destination('https://jobs.example.invalid/'))
})
test('no send on GET, unknown origin, expired identity, or missing explicit confirmation',async()=>{
 let calls=0
 const origin='https://app.invalid'
 const route=handler({origin,authenticate:req=>req.headers.get('session'),service:{approveOnce(){calls++}}})
 for(const [method,site,session] of [['GET',origin,'a'],['POST','https://else.invalid','a'],['POST',origin,''],['POST',origin,'a']]){
   const r=await route(new Request(origin,{method,headers:{origin:site,session,'content-type':'application/json'},
     body:method==='POST'?JSON.stringify({action:'approveOnce',id:'job',input:{}}):undefined}))
   assert(r.status>=400)
 }
 assert.equal(calls,0)
})

import {hostedTransport} from './host.mjs'
import {reviewedRenderer} from '../greenhouse-packet.mjs'
import {requestBudget} from '../delivery-budget.mjs'
import {attendedSender} from '../delivery-session.mjs'

test('scoped hosted packet keeps reviewed bytes, arbitrary version and answer count, ordered grants',async()=>{
 const resume=await file('Different synthetic resume')
 const card=deliveryCard(material(context,{answers,resume}),12,Date.now())
 const seen=[]
 const route=attendedSender(async(packet,guard,progress,viewer)=>{
   assert(reviewedRenderer(packet))
   assert.equal(packet.files.resume,resume)
   assert.equal(packet.docs.version,12)
   assert(!reviewedRenderer({...packet,authorization:'no'}))
   assert(!reviewedRenderer({...packet,files:{resume:'invalid'}}))
   assert(!reviewedRenderer({...packet,questions:[]}))
   assert(!reviewedRenderer({...packet,docs:{...packet.docs,url:'https://example.invalid'}}))
   assert(await viewer({origin:'https://sb-private-fixture.vercel.run',ticket:'c'.repeat(64)}))
   await guard()
   assert.equal(await guard.beforeFill(),true)
   assert.equal(guard.budget.canSend(),false)
   assert(await guard.beforeUpload(()=>true,async()=>true))
   assert(await guard.beforeApplication())
   await assert.rejects(guard.beforeApplication())
   return {reason:'uncertain'}
 },async()=>true)
 const stream=Object.assign(()=>true,{current:()=>true,retire:()=>seen.push('end')})
 const send=hostedTransport((packet,guard)=>route(packet,guard,()=>true,stream),requestBudget())
 const step=name=>async()=>{seen.push(name);return true}
 const input={card,check:step('verified'),upload:step('file'),final:step('sent')}
 await send(input)
 await assert.rejects(send(input))
 assert.deepEqual(seen,['verified','file','sent','end'])
})

import {eligible} from './service.mjs'
import {matchJob} from '../workflow.mjs'
import {readCompletion} from '../completion-view.mjs'
test('an empty archive or scope cannot clear a prior warning or older submission evidence',async()=>{
 const now=Date.now()
 const saved={packet:material(context,{answers,resume:await file('Fictional résumé')}),revision:3}
 const c={...context,job:{...job,versions:[]},form:{...form,at:now,screen:true},
   held:false,workspacePaused:false,permitted:true,complete:true,live:true,verified:true,running:false,
   history:[],jobs:[],archive:[],duplicate:false,receipt:false}
 eligible(c,saved,[],now)
 assert.equal(matchJob({...job,priorFlag:'review'},[]).kind,'possible')
 for(const patch of [{priorFlag:'review'},{historyDuplicate:true},{submittedAt:'2026-01-03'},
   {status:'Interview'},{status:'Offer'},{versions:[{number:1,dispatch:{state:'running'}}]},
   {versions:[{number:1,attemptIds:['prior']}]}]){
    assert.throws(()=>eligible({...c,job:{...c.job,...patch}},saved,[],now),/duplicate/)
 }
 assert.throws(()=>eligible({...c,priorIssue:'verify'},saved,[],now),/history/)
})
test('a verified receipt can report pending tracker reconciliation without inviting replay',async()=>{
 const stream=['opening','form','answers','attached','checking'].map(stage=>({type:'step',stage}))
 const read=reason=>readCompletion(new Response([...stream,{type:'result',status:200,reason,trackingPending:true}]
   .map(row=>JSON.stringify(row)+'\n').join('')),()=>{})
 assert.equal((await read('confirmed')).trackingPending,true)
 assert.equal((await read('uncertain')).trackingPending,undefined)
})
