// Disconnected browser regression. No credentials, posting reads or real destinations.
import test from 'node:test'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import {filename,makePdf} from './application-pdf.mjs'
import {drive,submitApplication} from './employer-browser.mjs'
import {screenPage} from './employer-questions.mjs'
import {screenStatus} from './screening.mjs'
import {restrictForm,handleForm} from './form-browser.mjs'
import {planForm} from './assist.mjs'
import {restrictDelivery,receiptText} from './receipt-evidence.mjs'
import {submissionHold,workspacePaused} from './submission-pause.mjs'

import {url,docs,answers,positive,negative,native,markup} from './receipt-fixture.mjs'
test('Only a complete unambiguous receipt is affirmative',()=>{
  assert.equal(receiptText(positive),'Thank you for applying!')
  for(const html of [negative,positive+negative,'<main>Application not submitted</main>',
    positive+'<script>void 0</script>',positive+'<div hidden>failed</div>','<main>Upload complete</main>'])
    assert.equal(receiptText(html),'')
  assert.equal(submitApplication.verifiesLiteralMultipart,true)
  assert.equal(submissionHold,true)
  assert.equal(workspacePaused({}),true)
})
const cases=[
 ['dynamic','confirmed',1],['dynamic-id','uncertain',0],['dynamic-upload','uncertain',0],
 ['normal','confirmed',1],['failure','uncertain',1],['mixed','uncertain',1],['late','uncertain',1],
 ['pending','uncertain',1],['redirect','uncertain',1],['json','uncertain',1],['no-dom','uncertain',1],
 ['duplicate','uncertain',1],['navigate','uncertain',1],['screen','uncertain',0],
 ...['answer','file','extra','duplicate-key','encoded','upload','telemetry','wrong','two-stage','expired'].map(x=>[x,'uncertain',0]),
 ['widgets','unverified',0],['early','unverified',0],['missing','unverified',0],['stale','prior',0],
 ['denied','uncertain',0],['dynamic-hidden','unverified',0],['dynamic-changed','uncertain',0],
 ['static-missing','uncertain',0],['static-ok','confirmed',1],['static-error','uncertain',1],['static-mixed','uncertain',1]
]
test('Guarded six-answer and native fixtures', {skip:!process.env.ASCEND_TEST_CHROME,concurrency:3},async t=>{
  const b=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true,headless:true,
    args:['--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
      '--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=<-loopback>','--disable-quic','--disable-component-update','--disable-sync']})
  try{
    await Promise.all(cases.map(([mode,reason,count])=>t.test(mode,async()=>{
      const page=await b.newPage()
      try{
        const fallback=mode.startsWith('static-')
        let sent=0,finals=0,expired=false,unexpected=0
        const guard=Object.assign(async()=>{},{
          final:async()=>{
            assert.equal(guard.budget.canSend(),false)
            finals++
            if(mode==='denied')throw Error('Dispatch unavailable')
            if(mode==='dynamic-changed')await page.evaluate(()=>{document.getElementById('question_1').value='Yes'})
          },
          budget:{canSend:()=>finals===1&&!expired,canObserve:()=>true,observationMs:()=>2400}
        })
        if(mode==='missing')delete guard.final
        // Native Chromium sometimes withholds file bytes while paused. Separate
        // deterministic transport simulations from the untouched native case.
        let capture
        if(fallback&&mode!=='static-missing'){
          const data=new FormData()
          data.append('first',docs.first)
          data.append('last',docs.last)
          data.append('contact',docs.email)
          data.append('resume',new Blob([await makePdf(docs)],{type:'application/pdf'}),filename(docs,'resume'))
          const response=new Response(data)
          capture={type:response.headers.get('content-type'),bytes:await response.bytes()}
        }
        page.on('request',req=>{
          if(req.method()==='POST'&&capture){
            req.content=async()=>capture.bytes
            req.headers=()=>({'content-type':capture.type})
          }
          req.continue=async()=>{
            if(req.url()!==url){unexpected++;return req.abort()}
            if(req.method()==='GET')return req.respond({contentType:'text/html',body:fallback?native:markup(mode)})
            sent++
            if(finals!==1||req.method()!=='POST')unexpected++
            const body=['failure','static-error'].includes(mode)?negative:['mixed','static-mixed'].includes(mode)?positive+negative:positive
            return req.respond({contentType:mode==='json'?'application/json':'text/html',body,
              status:mode==='pending'?202:mode==='redirect'?302:200,headers:mode==='redirect'?{location:'/thanks'}:{}})
          }
          if(req.method()==='POST'&&mode==='expired')expired=true
        })
        const network=fallback?await restrictForm(page,url):await restrictDelivery(page,url,r=>r.url()===url)
        await page.goto(url,{waitUntil:'domcontentloaded'})
        const meta={url,title:docs.title}
        let result
        if(fallback){
          const assist=await planForm(await handleForm(page,meta,null,null,network))
          result=await handleForm(page,{...meta,assist},docs,guard,network)
        }else{
          meta.provider='greenhouse'
          {
            const scan=await screenPage(page,meta)
            assert.equal(scan.questions.length,6)
            if(mode.startsWith('dynamic'))assert.deepEqual(scan.questions.map(q=>q.kind),['dial','city','textarea','textarea','text','combo'])
            meta.screen=screenStatus({...scan,answers,confirmed:true}).proof
            assert.ok(meta.screen)
          }
          result=await drive(page,meta,docs,async()=>{},guard)
          if(reason==='confirmed')assert.deepEqual(result.responses.map(x=>x.answer),answers)
        }
        assert.equal(unexpected,0)
        assert.equal(sent,count,'intercepted requests forwarded')
        assert.equal(result.reason,reason)
        assert.equal(finals,['unverified','prior'].includes(reason)?0:1)
        if(['widgets','missing','stale','dynamic-hidden'].includes(mode))
          assert.equal(await page.evaluate(()=>document.querySelector('#email').value),'')
        assert.equal(network.sent===true,count===1)
        console.log(mode,result.reason,'forwarded',sent,'final guards',finals)
      }finally{await page.close()}
    })))
  }finally{await b.close()}
})
