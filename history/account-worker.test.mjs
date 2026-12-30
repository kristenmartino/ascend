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
  assert.deepEqual([result,phases,steps],['verified',['registration','activation','login'],['form_choice','form_fields','form','registration','form_choice','form','login']])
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

import {graphMailbox} from '../mail/graph.mjs'
import {invitation} from '../accounts/invitation.mjs'
import {accountReturn} from '../accounts/portal.mjs'
function mailFixture(){
 const sender='test@otp.workday.com',address=address=>({emailAddress:{address}})
 const scope={...task,mailbox:config.mailbox,applicant:config.owner,mode:'register',purpose:'registration',
  sender,subject:'Verify your candidate account',approved:true,expires:Date.now()+90000}
 const prefix=origin+'/General/activate/'
 const link=prefix+'x'.repeat(48)
 const meta={id:'sample-Q_01=',internetMessageId:'event',isDraft:false,sender:address(sender),from:address(sender),
   toRecipients:[address(config.mailbox)],receivedDateTime:new Date(Date.now()-5000).toISOString(),
   subject:scope.subject,bodyPreview:'Please verify your account '+prefix}
 const window={since:Date.now()-7000,until:Date.now()}
 const list=[meta],detail={...meta,body:{contentType:'html',content:'<a href="'+link+'">Verify your account</a>'}}
 let reads=0
 const reader=()=>graphMailbox({...config,token:'fake',user:'fixture',request:async(url,options)=>{
   assert.equal(options.method,'GET')
   assert.equal(options.redirect,'error')
   if(url.includes('/me?'))return Response.json({mail:config.mailbox,id:'fixture'})
   if(url.includes('/messages?'))return Response.json({value:list})
   assert.match(url,/\/mailFolders\/inbox\/messages\/sample-Q_01%3D\?\$select=.+,body$/)
   reads++
   return Response.json(detail)
 }})
 return {scope,meta,window,link,list,detail,reader,count:()=>reads,check:async()=>invitation(await reader(),scope,window)}
}
test('truncated Inbox previews resolve to a single matching activation in the full message',async()=>{
 for(const type of ['text','html']){
   const f=mailFixture()
   if(type==='text')f.detail.body={contentType:type,content:'Verify your account\n'+f.link}
   assert.equal((await f.check())[0].bodyPreview,f.link)
   assert.equal(f.count(),1)
 }
})
test('no body fetch for a different sender, recipient, stale registration or duplicate message',async()=>{
 for(const mismatch of [{sender:null,from:null},{subject:'Password reset'},{toRecipients:[]},{receivedDateTime:new Date(0).toISOString()}]){
   const f=mailFixture()
   Object.assign(f.meta,mismatch)
   assert.deepEqual(await f.check(),[])
   assert.equal(f.count(),0)
 }
 const f=mailFixture()
 f.list.push(f.meta)
 await assert.rejects(f.check(),/ambiguous/)
 assert.equal(f.count(),0)
})
test('unlisted IDs, changed mail, reset links, other hosts, unapproved redirects and multiple activations stop',async()=>{
 const f=mailFixture()
 await assert.rejects((await f.reader()).registrationMessage(f.meta),/identity/)
 for(const patch of [{id:'another'},{sender:null},{internetMessageId:'unrelated'},{toRecipients:[]},
   ...[f.link+'?redirect=bad',f.link.replace('activate','reset'),f.link.replace('test.','other.'),f.link+' '+f.link+'z']
   .map(content=>({body:{contentType:'text',content}}))]){
   const x=mailFixture()
   Object.assign(x.detail,patch)
   await assert.rejects(x.check())
 }
})
test('email activation can lead only to the current tenant sign-in page or home',()=>{
 for(const url of [task.home,task.home+'/login',origin+'/General/login?redirect=%2FGeneral']){
   assert.ok(accountReturn(task,url))
 }
 for(const url of [task.home+'/job/12',task.home+'/login?redirect=https://example.invalid',origin+'/another/login',origin+'/General/activate/abc']){
   assert.ok(!accountReturn(task,url))
 }
})

test('intercepted delayed account choices ignore hidden fields and handle direct registration and email login',
 {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const puppeteer=(await import('puppeteer-core')).default
 const root=await mkdtemp(join(await realpath(tmpdir()),'ascend-dialog-'))
 const stages=[],writes=[]
 try{
   const result=await executeTask({task:demo,config,isolate:(scope,run)=>run(async p=>{
     const site=portal(scope,join(root,'site'))
     const mock=r=>{
       if(r.method()==='POST')writes.push(p.phase)
       if(r.url()===scope.home){
         const respond=r.respond.bind(r)
         const link=p.phase==='registration'?'<button type=button onclick="create()">Create Account</button>':
           '<button onclick="document.body.innerHTML=sign">Sign In   With Email</button>'
         const dialog='<input type=password hidden><div role=dialog>'+link+'</div>'
         r.respond=opts=>respond({...opts,body:opts.body.replace('document.body.innerHTML=sign','choose()')+
           '<script>function choose(){document.body.innerHTML="Loading";setTimeout(()=>document.body.innerHTML='+JSON.stringify(dialog)+',220)}</script>'})
       }
       return site(r)
     }
     const launch=opts=>puppeteer.launch({...opts,pipe:true,executablePath:process.env.ASCEND_TEST_CHROME,args:['--disable-background-networking']})
     return accountStep({...p,root,launch,mock,stage:s=>stages.push(s)})
   })})
   assert.equal(result,'verified')
   assert.deepEqual(writes,['registration','login'])
   assert.ok(stages.includes('form_email'))
 }finally{await rm(root,{recursive:true,force:true})}
})
test('applicant checks and existing-account notices stop before credentials or a registration action',
 {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const puppeteer=(await import('puppeteer-core')).default
 for(const [message,reason] of [['Verify you are human','challenge'],['Account already exists','form']]){
   const stages=[],writes=[]
   const result=await executeTask({task:demo,config,isolate:(scope,run)=>run(async p=>{
     const launch=opts=>puppeteer.launch({...opts,pipe:true,executablePath:process.env.ASCEND_TEST_CHROME,args:['--disable-background-networking']})
     const mock=r=>{
       if(r.method()!=='GET')writes.push(r.method())
       return r.respond({contentType:'text/html',body:'<button onclick="document.body.innerText=\''+message+'\'">Sign In</button>'})
     }
     return accountStep({...p,launch,mock,stage:s=>stages.push(s)}).catch(e=>e.message)
   })})
   assert.equal(result,reason)
   assert.deepEqual(stages,['form_choice'])
   assert.deepEqual(writes,[])
 }
})

import {retryDelay} from '../accounts/portal.mjs'
test('rate limit guidance accepts seconds or HTTP time, never arbitrary message content',async()=>{
 const at=Date.UTC(2026,8,1,0,0,0)
 assert.equal(retryDelay('120'),120)
 assert.equal(retryDelay(new Date(at+180000).toUTCString(),at),180)
 assert.equal(retryDelay(new Date(at-1000).toUTCString(),at),0)
 for(const value of ['123x','-1','',undefined,'12\nother'])assert.equal(retryDelay(value),null)
 let calls=0
 const state=await executeTask({task:demo,config,isolate:(scope,run)=>run(()=>{
   calls++
   return 'throttled:form_choice:120'
 })})
 assert.deepEqual([calls,state],[1,'challenge'])
})
test('HTTP 429 during the sign-in dialog stops immediately without another fetch or any writes',
 {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const puppeteer=(await import('puppeteer-core')).default
 const stages=[],requests=[]
 const state=await executeTask({task:demo,config,isolate:(scope,run)=>run(async p=>{
   const launch=opts=>puppeteer.launch({...opts,pipe:true,executablePath:process.env.ASCEND_TEST_CHROME,args:['--disable-background-networking']})
   const mock=r=>{
     if(r.url().endsWith('/favicon.ico'))return r.abort()
     requests.push(r.method())
     if(r.url()===scope.home)return r.respond({contentType:'text/html',body:'<button onclick="setTimeout(()=>fetch(\'/dialog\'),100)">Sign In</button>'})
     return r.respond({status:429,headers:{'Retry-After':'90'},body:'untrusted text'})
   }
   return accountStep({...p,launch,mock,stage:s=>stages.push(s)}).catch(()=>stages.at(-1))
 })})
 assert.equal(state,'challenge')
 assert.deepEqual(requests,['GET','GET'])
 assert.deepEqual(stages,['form_choice','throttled:form_choice:90'])
})
test('registration and activation share one browser, then fresh login proves credential reuse',
 {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const puppeteer=(await import('puppeteer-core')).default
 const root=await mkdtemp(join(await realpath(tmpdir()),'ascend-same-'))
 const views=[],stages=[]
 let launches=0
 try{
   const result=await executeTask({task:demo,config,isolate:(scope,run)=>{
     const site=portal(scope,join(root,'account'))
     let waiting,deliver
     const launch=opts=>{launches++;return puppeteer.launch({...opts,pipe:true,executablePath:process.env.ASCEND_TEST_CHROME,args:['--disable-background-networking']})}
     const mock=r=>{
       if(r.url()===scope.home){
         views.push(['home',launches])
         const respond=r.respond.bind(r)
         r.respond=opts=>respond({...opts,body:'<div><section>Cookie preferences<button onclick="this.parentNode.remove()">Decline</button><button>Accept Cookies</button></section></div>'+opts.body})
       }
       if(r.url().includes('/activate/'))views.push(['activate',launches])
       return site(r)
     }
     return run(async p=>{
       if(p.phase==='activation'){deliver(p.activation);return waiting}
       const start=awaitLink=>accountStep({...p,root,launch,mock,stage:s=>stages.push(s),awaitLink})
       if(p.phase==='login')return start()
       const pending=new Promise((resolve,reject)=>{
         waiting=start(()=>new Promise(ok=>{deliver=ok;resolve('pending')}))
         waiting.then(()=>reject(Error('early exit')),reject)
       })
       return pending
     })
   }})
   assert.deepEqual([result,launches],['verified',2])
   assert.deepEqual(views,[['home',1],['activate',1],['home',2]])
   assert.deepEqual(stages.filter(s=>s==='form_cookies'),['form_cookies','form_cookies'])
 }finally{await rm(root,{recursive:true,force:true})}
})

import {completePending} from '../accounts/activation.mjs'
test('pending registration proof can activate once and sign back in but never register or skip the proof',async()=>{
 for(const mode of ['success','changed','used','expired','activation','login']){
   const f=mailFixture()
   const scope={...f.scope,posting:f.scope.home,session:randomUUID(),packet:randomUUID(),continuation:true,account:randomUUID(),requested:f.window.since}
   if(mode==='expired')scope.requested-=1800000
   const actions=[]
   const result=completePending(scope,{
     read:async window=>invitation(await f.reader(),scope,window),
     claim:async()=>mode!=='used',
     release:()=>({ref:scope.account,owner:scope.applicant,portal:scope.portal,
       tenant:mode==='changed'?'another':scope.tenant,email:scope.mailbox}),
     isolate:(s,use)=>use(async p=>{
       actions.push(p.phase)
       if(mode===p.phase)return 'challenge'
       return p.phase==='activation'?'activated':'verified'
     })
   })
   if(mode==='success')assert.equal(await result,'verified')
   else await assert.rejects(result)
   assert.deepEqual(actions,['expired','used'].includes(mode)?[]:['changed','activation'].includes(mode)?['activation']:['activation','login'])
 }
})
test('email proof can resolve a quiet registration page, never duplicate a click or ignore explicit rejection',
 {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const puppeteer=(await import('puppeteer-core')).default
 for(const mode of ['quiet','rejected']){
   const root=await mkdtemp(join(await realpath(tmpdir()),'ascend-invite-'))
   let writes=0
   try{
     const result=await executeTask({task:demo,config,isolate:(scope,run)=>run(async p=>{
       const site=portal(scope,join(root,'site'))
       const launch=opts=>puppeteer.launch({...opts,pipe:true,executablePath:process.env.ASCEND_TEST_CHROME,args:['--disable-background-networking']})
       const mock=r=>{
         if(r.url().endsWith('/register')){
           writes++
           const send=r.respond.bind(r)
           r.respond=opts=>send({...opts,body:mode==='quiet'?'Thank you':'Account already exists'})
         }
         return site(r)
       }
       return accountStep({...p,root,launch,mock,stage:()=>{}})
     })})
     assert.equal(result,mode==='quiet'?'verified':'registration')
     assert.equal(writes,1)
   }finally{await rm(root,{recursive:true,force:true})}
 }
})

import {loginControl} from '../accounts/portal.mjs'
test('a generic visible submit requires a single hidden native Sign In bound to those two inputs',
 {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const puppeteer=(await import('puppeteer-core')).default
 const browser=await puppeteer.launch({pipe:true,executablePath:process.env.ASCEND_TEST_CHROME,args:['--disable-background-networking']})
 try{
   const page=await browser.newPage()
   const widget='<div role="button" aria-label="Submit" style="width:100px;height:40px"></div>'
   const html='<form><input type=email><input type=password><button type=submit aria-hidden=true>Sign In</button>'+widget+'</form>'
   for(const sample of [html,html.replace('Sign In','Apply'),html.replace('aria-hidden=true',''),html.replace(widget,widget+widget),html.replace('<form>','<form action="https://example.invalid">'),html.replace('<form><input type=email>','<input type=email><form>')]){
     await page.setContent(sample)
     const found=await page.evaluateHandle(loginControl,await page.$('input[type=email]'),await page.$('input[type=password]'))
     const kind=await found.evaluate(node=>node?.getAttribute('aria-label')||node?.innerText||null)
     assert.equal(kind,sample===html?'Submit':sample===html.replace('aria-hidden=true','')?'Sign In':null,sample)
   }
 }finally{await browser.close()}
})
test('an offscreen login scrolls inside its panel and cannot click through a cover or choose a duplicate',
 {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const puppeteer=(await import('puppeteer-core')).default
 const browser=await puppeteer.launch({pipe:true,executablePath:process.env.ASCEND_TEST_CHROME,args:['--disable-background-networking']})
 try{
   const page=await browser.newPage()
   const control='<button type=button>Sign In</button>'
   for(const variant of ['outer','panel','cover','duplicate']){
     const panel=variant==='outer'?'':'height:125px;overflow:auto'
     const cover=variant==='cover'?'<div style="position:fixed;inset:0"></div>':''
     await page.setContent('<form style="'+panel+'"><input type=email><input type=password><div style="height:1800px"></div>'+control+
       (variant==='duplicate'?'<div style="height:1800px"></div>'+control:'')+'</form>'+cover)
     const found=await page.evaluateHandle(loginControl,await page.$('input[type=email]'),await page.$('input[type=password]'))
     assert.equal(!!found.asElement(),['outer','panel'].includes(variant),variant)
   }
 }finally{await browser.close()}
})
