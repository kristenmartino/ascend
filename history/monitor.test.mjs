import test from 'node:test'
import assert from 'node:assert/strict'
import {monitor,scheduled} from '../mail/monitor.mjs'
import {service,callback} from '../mail/service.mjs'
import {graphMailbox} from '../mail/graph.mjs'
import {viewerParent} from '../viewer-state.mjs'
const config={owner:'owner',mailbox:'reader@example.invalid',redirectUri:callback}
const base=Date.now()-3600000
const jobs=[{id:1,company:'Example Works',title:'Product Analyst',status:'Applied',appliedOn:new Date(base-86400000).toISOString().slice(0,10)}]
function simulate(){
 const record={cache:'example'},targets={owner:config.owner,email:'applicant',mailbox:config.mailbox,jobs,history:[]}
 const messages=['We received your application','We invite you to interview','Please complete an assessment',
 'Your application update','We regret to inform you','Your verification code is 123456','Your sign-in code is 123456',
 'Please confirm your email address for your application','We received your application at Another Firm']
 .map((text,i)=>({subject:text,bodyPreview:i===8?'':jobs[0].company+' '+jobs[0].title,
   id:String(i+1),from:{emailAddress:{address:'team@company.invalid'}},isDraft:false,
   toRecipients:[{emailAddress:{address:config.mailbox}}],receivedDateTime:new Date(base-500+i).toISOString()}))
 let reads=0
 const options={now:()=>base,ownerCheck:async email=>email===targets.email,transaction:async(_,fn)=>fn(record,async()=>[{targets}]),
  provider:()=>({reader:async()=>graphMailbox({owner:config.owner,mailbox:config.mailbox,token:'mock',user:'fixture',
    request:async url=>{if(!url.includes('/messages?'))return Response.json({id:'fixture',mail:config.mailbox})
      reads++;return Response.json({value:messages})}})})}
 const action=async action=>(await service({method:'POST',headers:{'content-type':'application/json',origin:viewerParent,
   'sec-fetch-site':'same-origin'},body:{action}},config,{...options,authorize:async()=>async()=>{}})).data
 return {record,options,targets,action,run:()=>monitor(config,options),count:()=>reads}
}
test('schedule requires an exact server secret and GET',()=>{
 const key='x'.repeat(54)
 assert.ok(scheduled('GET','Bearer '+key,key))
 for(const [method,auth,secret] of [['POST','Bearer '+key,key],['GET','Bearer '+key+' ',key],['GET','Bearer '+'y'.repeat(54),key],['GET','Bearer x','x'],['GET',undefined,undefined]])assert.equal(scheduled(method,auth,secret),false)
})
test('background Graph → private timeline once, no code, activation, status change or raw mail',async()=>{
 const t=simulate()
 assert.equal(await t.run(),'complete')
 const status=await t.action('status')
 assert.equal(status.automatic,base)
 const events=status.notes['n:mail:a:1'].events
 assert.deepEqual(events.map(e=>e.kind),['confirmation','interview','assessment','response','rejection'])
 assert.equal(status.unassigned.length,1)
 assert.doesNotMatch(JSON.stringify(t.record),/123456|team@|regret|your application/)
 assert.equal(await t.run(),'recent')
 t.options.now=()=>base+600000
 assert.equal(await t.run(),'complete')
 assert.deepEqual(t.record.notes['n:mail:a:1'].events,events)
 assert.equal(t.record.review,6)
 assert.equal(jobs[0].status,'Applied')
 assert.equal(t.count(),2)
})
test('pause, membership, mailbox, disconnect and stale grant fail closed',async()=>{
 const t=simulate()
 await t.action('pause')
 assert.equal(await t.run(),'inactive')
 await t.action('resume')
 t.targets.mailbox='another'
 assert.equal(await t.run(),'inactive')
 t.targets.mailbox=config.mailbox
 t.options.ownerCheck=async()=>false
 assert.equal(await t.run(),'inactive')
 t.options.ownerCheck=async()=>true
 t.options.provider=({trace})=>({reader:async record=>{record.cache='bad';trace('renewal');throw Error('sign_in_required')}})
 assert.equal(await t.run(),'failed renewal sign_in_required')
 assert.equal(t.record.cache,'example')
 assert.equal(t.record.scanned,undefined)
 assert.equal((await t.action('status')).problem,'consent')
 await t.action('disconnect')
 assert.equal(await t.run(),'inactive')
 assert.deepEqual(t.record,{})
 assert.equal(t.count(),0)
})
