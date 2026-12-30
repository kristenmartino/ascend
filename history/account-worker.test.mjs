import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,rm,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {accountStep,sites,permit} from '../accounts/portal.mjs'
import {portal} from '../accounts/rehearsal.mjs'
import {executeTask} from '../accounts/worker.mjs'
import {activate} from '../accounts/activation.mjs'

const origin='https://test.wd34.myworkdayjobs.com'
const task={portal:origin,home:origin+'/en-US/General',tenant:'General',id:randomUUID(),ref:randomUUID(),mode:'login'}
const config={owner:randomUUID(),mailbox:'test@example.invalid'}
const demo={id:randomUUID(),mode:'rehearse'}
test('host policy binds site, tenant and mode, denies cross-site and unrelated actions',()=>{
 assert.equal(sites(task).length,3)
 for(const x of [{tenant:'other'},{home:task.home+'/job'},{mode:'rehearse'},{mode:'submit'},{portal:'http://test.invalid'}])
   assert.throws(()=>sites({...task,...x}))
 for(const path of ['/job/post','/apply','/ap%70ly','/upload','/reset','/changePassword','/jobs/submit','/api/application/login','/jobApplications']){
   for(const method of ['GET','POST'])assert.equal(permit(task,{url:origin+path,type:'fetch',method},'login'),false)
 }
 const req={url:origin+'/wday/authgwy/test/login.htmld',type:'xhr',method:'POST'}
 assert.ok(permit(task,req,'login'))
 assert.ok(!permit(task,req,'home'))
 assert.ok(!permit(task,{...req,url:'https://test.invalid/login'},'login'))
})
test('refuses missing or mismatched vault entries before invoking a browser',async()=>{
 for(const bad of [null,{ref:task.ref,owner:'other'}]){
   let calls=0
   assert.equal(await executeTask({task,config,release:()=>bad,isolate:(s,use)=>use(()=>calls++)}),'storage')
   assert.equal(calls,0)
 }
})
test('rehearsal uses no real credentials, never advances after an ambiguous state',async()=>{
 for(const stop of ['registration','activation','login']){
   let last,releases=0
   const state=await executeTask({task:demo,config,release:()=>releases++,isolate:(s,use)=>use(({phase})=>{
     last=phase
     return phase===stop?'unknown':phase==='registration'?'pending':'activated'
   })})
   assert.equal(state,stop)
   assert.equal(last,stop)
   assert.equal(releases,0)
 }
})
test('activation is bound to pending registration, sender, first-party path, freshness and one use',async()=>{
 let scope,email,visits=0
 await executeTask({task:demo,config,isolate:(s,run)=>run(p=>{
   scope=s
   if(p.activation)email=p.activation
   return p.phase==='registration'?'pending':'activated'
 })})
 const address=address=>({emailAddress:{address}})
 const m={id:'test',isDraft:false,sender:address(scope.sender),from:address(scope.sender),
   toRecipients:[address(scope.mailbox)],subject:scope.subject,bodyPreview:email,receivedDateTime:new Date().toISOString()}
 const invoke=(items,ok=true)=>activate(scope,Date.now()-1000,{read:()=>items,claim:()=>ok,visit:()=>++visits>0})
 for(const bad of [{bodyPreview:email.replace('candidate.invalid','example.invalid')},{bodyPreview:email+'?redirect=other'},
   {bodyPreview:email.replace('activate','password')},{receivedDateTime:new Date(0).toISOString()}])
   await assert.rejects(invoke([{...m,...bad}]))
 await assert.rejects(invoke([m,m]))
 await assert.rejects(invoke([m],false))
 assert.equal(visits,0)
 assert.equal(await invoke([m]),true)
 assert.equal(visits,1)
})
test('create, email activation, then a fresh executor login, all traffic intercepted',{skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const puppeteer=(await import('puppeteer-core')).default
 const root=await mkdtemp(join(await realpath(tmpdir()),'ascend-task-'))
 const phases=[]
 const steps=[]
 try{
  const result=await executeTask({task:demo,config,isolate:(scope,run)=>run(async p=>{
    phases.push(p.phase)
    const launch=opts=>puppeteer.launch({...opts,pipe:true,executablePath:process.env.ASCEND_TEST_CHROME,args:['--disable-background-networking']})
    return accountStep({...p,root,launch,mock:portal(scope,join(root,'site')),stage:s=>steps.push(s)})
  })})
  assert.deepEqual([result,phases,steps],['verified',['registration','activation','login'],['form','registration','form','login']])
 }finally{await rm(root,{recursive:true,force:true})}
})
test('legitimate careers site names are distinct from job routes',()=>{
 for(const tenant of ['Jobs','External_Jobs','JobBoard']){
   const scope={...task,tenant,home:origin+'/en-US/'+tenant}
   const req={url:origin+'/wday/cxs/test/'+tenant+'/',type:'fetch',method:'POST'}
   assert.ok(permit(scope,{...req,url:req.url+'jobs'},'home'))
   for(const path of ['job/42','applyManually','applications/login','jobApplication/login']){
     assert.ok(!permit(scope,{...req,url:req.url+path},'login'))
   }
 }
})
