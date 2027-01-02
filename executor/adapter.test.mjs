import test from 'node:test'
import assert from 'node:assert/strict'
import {workdayDraft,telemetry} from '../adapters/workday-draft.mjs'
const portal='https://example.wd99.myworkdayjobs.com',home=portal+'/en-US/Jobs'
const task={home,portal,tenant:'Jobs',mode:'login',purpose:'draft',approved:true,posting:home+'/job/Remote/Example_Ab-45',reqId:'Ab-45',expires:Date.now()+50000}
const start=portal+'/wday/cxs/example/jobpostings/Example_Ab-45/jobapplications'
const record=portal+'/wday/calypso/cxs/jobapplication/example/jobapplication/'+'b'.repeat(32)+'/'
test('only one start, only verified fields, no final operation',()=>{
 const w=workdayDraft(task)
 assert(!w.permits(start,'POST'))
 w.edit(false)
 assert(!w.permits(start.replace('Ab-45','a'),'POST'))
 assert(w.permits(start,'POST'))
 assert(!w.permits(start,'POST'))
 assert(w.permits(record+'source','PUT'))
 assert(!w.permits(record.replace('bbbb','cccc')+'source','PUT'))
 assert(w.permits(record+'resumeattachments','POST'))
 assert(w.permits(record+'workexperiences','POST'))
 assert(!w.permits(record+'finalize','POST'))
 w.attachments(true)
 assert(w.permits(record+'resumeattachments','POST'))
 for(const end of ['submit','submitapplication','source/submit','complete','apply','name?submit=true','withdraw'])assert(!w.permits(record+end,'POST'))
 assert(!w.location(task.posting+'2'))
 assert(!w.location(task.posting+'/apply?redirect=bad'))
 assert.throws(()=>w.edit(false))
})
test('reopen only, no cross-account or expired draft',()=>{
 const w=workdayDraft(task)
 w.edit(true)
 assert(!w.permits(start,'POST'))
 for(const change of [{approved:false},{tenant:'Other'},{reqId:'no'},{purpose:'login'}])assert.throws(()=>workdayDraft({...task,...change}))
 assert(!workdayDraft({...task,expires:1}).location(task.posting))
})
import {surface,populate} from '../adapters/workday-controls.mjs'
import puppeteer from 'puppeteer-core'
test('private draft verifies text, native checkbox, and a selection with a child menu, stops on review', {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const b=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true})
 try{
  const page=await b.newPage()
  await page.setContent(`<main>current step 2 of 4<br><label>First Name<input type=text></label>
   <label><input type=checkbox>Required terms</label>
   <button type=button aria-haspopup=listbox onclick="document.getElementById('list').hidden=false">Select One</button>
   <label>Month<input type=text data-automation-id=dateSectionMonth-input onblur="this.value=String(Number(this.value))"></label><div hidden id=list><button role=option onclick="document.querySelector('main button').innerText='Phone';this.parentElement.hidden=true">Phone</button></div></main>`)
  const run=async (id,value,confirmed=false)=>{
   const s=await page.evaluate(surface)
   const {type,label}=s.fields[id]
   return populate(page,{}, {kind:'fill',id,value,type,label,confirmed},async()=>true)
  }
  assert.equal((await run(0,'Rae')).verified,0)
  await assert.rejects(run(0,'Mae'),/existing/)
  await assert.rejects(run(1,true),/consent/)
  assert.equal((await run(1,true,true)).verified,1)
  assert.equal((await run(2,'Phone')).verified,2)
  assert.equal((await run(3,'05')).verified,3)
  await assert.rejects(run(3,'13'),/date/)
  await page.evaluate(()=>document.querySelector('main').insertAdjacentHTML('beforeend','<button>Submit</button>'))
  await assert.rejects(run(0,'Rae'),/step/)
 }finally{await b.close()}
})

test('diagnostics are distinct from saves, attachments are one per selection',()=>{
 const w=workdayDraft(task)
 const url=portal+'/wday/calypso/cxs/common/example/attachments'
 w.edit(false)
 assert(w.permits(start,'POST'))
 assert(w.permits(record+'source','POST'))
 assert(telemetry(portal+'/diagnostics/log/info/ApplyFlowSectionEvent/ApplyFlow','POST'))
 assert(!telemetry(record+'source','POST'))
 assert(!w.permits(url,'POST'))
 w.attachments(true)
 assert(w.permits(url,'POST'))
 assert(!w.permits(url,'POST'))
 assert(!w.permits(url+'/submit','POST'))
 w.attachments(false)
 assert(!w.permits(url,'POST'))
})
test('questionnaire definitions accept context only within a bound application',()=>{
 const w=workdayDraft(task)
 const q=portal+'/wday/calypso/cxs/common/example/questionnaire/ABC$22/definition'
 w.edit(false)
 assert(!w.permits(q,'POST'))
 assert(w.permits(record+'source','PUT'))
 for(const suffix of ['','?locale=en-US','?context=application&lang=en'])assert(w.permits(q+suffix,'POST'))
 assert(w.permits(record+'source?locale=en','POST'))
 for(const bad of [q+'/save',q+'?submit=true',q+'?action=finish',q.replace('ABC','AAA%2fBBB'),q.replace('common/example','common/other'),q.replace('definition','answer'),record+'source?locale=en&action=submit'])assert(!w.permits(bad,'POST'))
 assert(!w.permits(q,'PUT'))
})

test('draft context belongs to the same record, with no final or routing commands',()=>{
 const w=workdayDraft(task)
 w.edit(false)
 const path=record+'questionnaireresponse'
 assert(!w.permits(path+'?locale=en-US','POST'))
 assert(w.permits(record+'source','PUT'))
 for(const field of ['questionnaireresponse','workexperiences','address']){
   assert(w.permits(record+field+'?locale=en_US&context=application&questionnaireId=Key%2411','POST'))
 }
 for(const query of ['submit=true','next=finalize','action=save','redirect=job','other=https://example.org','complete=true','applicationId=other','context=apply','method=delete','submitApplication=false','state=sent'])
  assert(!w.permits(path+'?'+query,'POST'),query)
 assert(!w.permits(path.replace('bbbb','cccc')+'?locale=en','POST'))
 assert(!w.permits(path+'?locale=en','DELETE'))
 assert(!w.permits(record+'submit?locale=en','POST'))
})

test('diagnostics separate unsupported context from a changed draft without recording data',()=>{
 const reasons=[],w=workdayDraft(task)
 w.edit(true)
 const post=url=>w.permits(url,'POST',false,x=>reasons.push(x))
 assert(post(record+'address'))
 assert(post(record+'questionnaireresponse?locale=en-US'))
 assert(!post(record+'questionnaireresponse?locale=en&Locale=private'))
 assert(!post(record.replace('bbbb','cccc')+'questionnaireresponse'))
 assert(!post(record.replace(/b{32}/,'unknown')+'questionnaireresponse'))
 assert.deepEqual(reasons,['field context accepted','unsupported field context','different draft','unrecognized draft identifier'])
})

import {signOutDraft} from '../adapters/workday-controls.mjs'
test('explicit sign-out uses an isolated account page and verifies the signed-out state', {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true})
 const seen=[],messages=[]
 try{
  const fixture={newPage:async()=>{
   const p=await browser.newPage()
   p.on('request',req=>{
    req.continue=async()=>{
     const path=new URL(req.url()).pathname
     if(path.endsWith('favicon.ico'))return req.respond({status:204})
     seen.push([req.method(),path])
     return req.respond({status:200,contentType:'text/html',body:req.url()===home?
      '<button onclick="document.querySelector(\'div\').hidden=false">demo@example.invalid</button><div hidden><button onclick="fetch(\'/logout\',{method:\'POST\'}).then(()=>document.body.innerHTML=\'<button>Sign In</button>\')">Sign Out</button></div>':'OK'})
    }
   })
   return p
  }}
  await signOutDraft(fixture,{...task,mailbox:'demo@example.invalid'},d=>messages.push(d))
  assert.deepEqual(seen,[['GET','/en-US/Jobs'],['POST','/logout']])
  assert.deepEqual(messages,['sign-out response 200','sign-out confirmed'])
 }finally{await browser.close()}
})

import {signedPage} from '../adapters/workday-controls.mjs'
test('a fresh draft check observes history even with an empty heading and cannot rebuild the record', {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true})
 const scope={...task,verifyDraft:true,title:'Analyst',mailbox:'user@example.invalid',expires:Date.now()+40000}
 const diag=[],writes=[]
 try{
  const fixture={newPage:async()=>{
   const p=await browser.newPage()
   p.on('request',req=>{
    req.continue=async()=>{
     if(req.method()!=='GET')writes.push(req.method())
     const body=req.url()===home+'/userHome'?'My Applications<br>You have no applications<br>Drafts <li>Analyst Ab-45 In Progress</li>':'Analyst Ab-45 <button>Continue Application</button>'
     return req.respond({status:200,contentType:'text/html',body:'<p>user@example.invalid</p>'+body})
    }
   })
   return p
  }}
  const driver=await signedPage({browser:fixture,scope,current:async()=>true,diagnostic:s=>diag.push(s),reviewHistory:async text=>text.includes('Ab-45 In Progress')})
  assert.deepEqual(diag,['history unclear'])
  assert.throws(()=>driver.arm('begin'),/read only/)
  driver.arm('resume')
  assert.throws(()=>driver.enter({kind:'fill'}),/read only/)
  assert.throws(()=>driver.arm('advance'),/read only/)
  assert.equal(await driver.page.evaluate(url=>fetch(url,{method:'POST'}).then(()=>true,()=>false),start),false)
  assert.deepEqual(writes,[])
 }finally{await browser.close()}
})

import {mkdtemp,rmdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {hash} from '../review/material.mjs'
import {checkedClick} from './observe.mjs'
test('unrelated applicant portal: native upload, one final request and a matching receipt, all intercepted', {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const folder=await mkdtemp(tmpdir()+'/draft-browser-')
 const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']})
 try{
  const writes=[],actor='user@example.invalid',base='/wday/cxs/example/jobapplication/'+'a'.repeat(32)
  const bytes=Buffer.from('%PDF-1.4 test')
  const fixture={newPage:async()=>{
   const p=await browser.newPage()
   p.on('request',req=>{
    req.continue=async()=>{
     let body='<p>'+actor+'</p>'
     if(req.method()==='POST'){
      writes.push(new URL(req.url()).pathname)
      return req.respond({status:200,body:'{}'})
     }
     if(req.url()===home+'/userHome')body+='My Applications<br>You have no applications'
     else if(req.url()===task.posting)body+='Analyst Ab-45'
     else body+=`<p>Analyst Ab-45</p><main>current step 1 of 2<br><label>Résumé<input type=file></label></main>
      <script>const view=document.querySelector('main')
      document.querySelector('input').onchange=async e=>{
       await fetch('/wday/calypso/cxs/common/example/attachments',{method:'POST',body:e.target.files[0]})
       view.insertAdjacentHTML('beforeend','<p>sample.pdf Successfully Uploaded!</p>')
      }
      function review(){
       view.innerHTML='current step 2 of 2<br>Review<br>sample.pdf<br><button data-automation-id="pageFooterNextButton">Submit</button>'
       view.querySelector('button').onclick=async e=>{
        if(!e.isTrusted)return
        await fetch('${base}/finalize',{method:'POST'})
        view.textContent='Application submitted'
       }
      }</script>`
     return req.respond({status:200,contentType:'text/html',body})
    }
   })
   return p
  }}
  const scope={...task,delivery:true,title:'Analyst',mailbox:actor,packet:'test',expires:Date.now()+55000}
  const d=await signedPage({browser:fixture,scope,current:async()=>true,diagnostic:()=>{}},folder)
  d.arm('begin')
  await d.page.goto(task.posting+'/apply/applyManually')
  await d.page.evaluate(async path=>{await fetch(path,{method:'POST'})},base+'/initialize')
  const q=(await d.inspect()).fields[0]
  await d.enter({...q,kind:'file',value:bytes.toString('base64'),document:{name:'sample.pdf',bytes:bytes.length,sha256:hash(bytes)}},d.valid)
  await d.page.evaluate(()=>window.review())
  const action=d.finalControl(await d.inspect())
  assert.equal(action.kind,'final')
  await checkedClick(d.page,await d.control(action),d.valid,()=>d.armFinal())
  assert.equal((await d.receipt()).state,'confirmed')
  assert.equal(await d.page.evaluate(path=>fetch(path,{method:'POST'}).then(()=>true,()=>false),base+'/finalize'),false)
  assert.deepEqual(writes,[base+'/initialize','/wday/calypso/cxs/common/example/attachments',base+'/finalize'])
 }finally{await browser.close();await rmdir(folder)}
})
