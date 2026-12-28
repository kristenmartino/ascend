import test from 'node:test'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import {accepted,clickOnce,verifyConfirmation} from './greenhouse-two-step.mjs'
import {automaticForm} from './automatic-form.mjs'
import {inspectForm} from './employer-browser.mjs'
import {checkDropdowns,fillScreen,questionControls,screenPage} from './employer-questions.mjs'
import {makePdf,filename} from './application-pdf.mjs'
import {submissionHold} from './submission-pause.mjs'
import {receiptSyncHold} from './recovery-policy.mjs'

const url='https://demo.invalid/job/101'
const contact={first:'Chris',last:'Sample',email:'chris@example.invalid',phone:'2025550100'}
const docs={...contact,company:'Sample',title:'Analyst',reqId:'101',url,version:2,
  resume:'Chris Sample\nchris@example.invalid 202-555-0100\n\n'+'Checked fictional reports. '.repeat(15)}
const answers=['United States +1','Example, FL','Mapped a sample workflow.','Compared sample SQL totals.','https://profile.invalid/sample','Yes']
const menu=(id,options)=>`<div class="select__control"><span class="select__single-value"></span>
  <input id="${id}" aria-label="${id}" role="combobox" aria-required="true" aria-expanded="false" aria-controls="list-${id}">
  <div id="list-${id}">${options.map(x=>'<div role="option">'+x+'</div>').join('')}</div></div>`
const html=`<!doctype html><link rel="icon" href="data:,"><h1>Analyst</h1>
<form id="application-form">
<input id="first_name" required><input id="last_name" required><input type="email" id="email" required>
<input type="tel" id="phone" required>
${menu('country',['Canada +1','United States +1'])}
${menu('candidate-location',['Example, FL'])}
<textarea id="process" aria-label="Workflow" required></textarea>
<textarea id="sql" aria-label="SQL" required></textarea>
<input id="profile" aria-label="Profile" required>
${menu('work',['Yes','No'])}
<input type="file" id="resume"><button type="submit">Submit application</button>
</form><script>
window.attachments=0
document.querySelector('form').onsubmit=async event=>{
  event.preventDefault()
  const values=['first_name','last_name','email','phone','country','candidate-location','process','sql','profile','work']
    .map(id=>{const el=document.getElementById(id);return el.closest('.select__control')?.querySelector('span').innerText||el.value})
  const file=document.getElementById('resume').files[0]
  const response=await fetch(location.href,{method:'POST',body:JSON.stringify({values,name:file.name,attachments:window.attachments})})
  await response.json()
  setTimeout(()=>location.assign(location.href+'/confirmation'),160)
}
document.querySelector('#resume').onchange=()=>window.attachments++
for(const row of document.querySelectorAll('[role=option]')){
  row.onclick=()=>{
    const group=row.closest('.select__control')
    group.querySelector('span').textContent=row.textContent
    group.querySelector('input').value=''
  }
}
</script>`

test('one original private form from six reviewed answers through exact PDF, without a network',
  {skip:!process.env.ASCEND_TEST_CHROME},async t=>{
  assert.equal(submissionHold,true)
  assert.equal(receiptSyncHold,true)
  const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,
    headless:true,pipe:true,args:['--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND']})
  t.after(()=>browser.close())
  const bytes=Buffer.from(await makePdf(docs))
  const resume={name:filename(docs,'resume'),size:bytes.length,data:bytes.toString('base64')}
  for(const mode of ['ok','confirmed','wrongRole','lateError','revoked','invalid','prompt','swap','exhausted','double','mutation']){
    await t.test(mode,async()=>{
      const page=await browser.newPage()
      const endToEnd=['confirmed','wrongRole','lateError'].includes(mode)
      let external=0,loaded=false,posts=0,receipt=false
      const gate={url,allowed:()=>!gate.bad}
      page.on('response',async res=>{
        if(res.request()===gate.post){
          gate.responseOK=res.status()===200
          gate.accepted=accepted(await res.json(),'101')
        }
        if(res.url()===url+'/confirmation')gate.confirmed=res.status()===200
      })
      await page.setRequestInterception(true)
      page.on('request',req=>{
        if(!loaded&&req.url()===url&&req.method()==='GET'){
          loaded=true
          return req.respond({contentType:'text/html',body:html})
        }
        if(endToEnd&&gate.clicked&&req.method()==='POST'&&req.url()===url&&posts++===0){
          gate.post=req
          // Model the asynchronous final guard before responding to the browser.
          return new Promise(resolve=>setTimeout(resolve,180)).then(()=>{
            if(gate.bad||performance.now()>=gate.requestDeadline)return req.abort()
            gate.postSent=true
            return req.respond({contentType:'application/json',body:JSON.stringify({
              success:true,application_id:'138',job_id:mode==='wrongRole'?'202':'101',message:'Application received.'})})
          })
        }
        if(endToEnd&&gate.post&&req.url()===url+'/confirmation'&&!receipt&&req.method()==='GET'){
          receipt=true
          const late=mode==='lateError'?'<script>setTimeout(()=>document.body.innerHTML="<main>Failed</main>",580)</script>':''
          return req.respond({contentType:'text/html',body:'<link rel="icon" href="data:,"><main>Application received.</main>'+late})
        }
        external++
        return req.abort()
      })
      await page.goto(url)
      const view={url,title:'Analyst',provider:'greenhouse',screened:true}
      const report=await screenPage(page,view)
      assert.equal(report.questions.length,6)
      const meta={...view,screen:{digest:report.digest,answers,at:Date.now(),letter:false}}
      let calls=0,live=true
      const run=await automaticForm(page,url,{beforeFill:async()=>++calls===1&&mode!=='revoked'},()=>live)
      try{
        if(mode==='prompt')await page.evaluate(()=>document.body.insertAdjacentHTML('beforeend',
          '<div role="dialog">Verify your email <input autocomplete="one-time-code"></div>'))
        if(mode==='invalid')await page.evaluate(()=>document.querySelector('#sql').setAttribute('aria-invalid','true'))
        if(['revoked','prompt','invalid'].includes(mode)){
          await assert.rejects(run.start)
          assert.equal(calls,mode==='revoked'?1:0)
          assert.equal(await page.$eval('#first_name',x=>x.value),'')
          return
        }
        await run.start()
        if(mode==='double'){await assert.rejects(run.start);await assert.rejects(run.check);return}
        if(mode==='swap')await page.evaluate(()=>{const f=document.querySelector('form');f.replaceWith(f.cloneNode(true))})
        if(mode==='exhausted')live=false
        if(['swap','exhausted'].includes(mode)){await assert.rejects(run.check);return}
        const result=await fillScreen(page,meta,run.check,'Example',run.check)
        assert.deepEqual(result.answers?.answers,answers)
        const same=async()=>await checkDropdowns(page,result.answers)&&
          (await page.evaluate(questionControls,'greenhouse','verify',result.answers)).ok
        await run.contact(inspectForm,view,contact,same)
        assert.equal(await page.evaluate(()=>window.attachments),0)
        if(mode==='mutation'){
          await page.$eval('#email',e=>e.value='another@example.invalid')
          await assert.rejects(run.attach(inspectForm,view,{...contact,resume},same))
          return
        }
        await run.attach(inspectForm,view,{...contact,resume},same)
        const file=await page.$eval('#resume',async el=>[el.files[0].name,Array.from(new Uint8Array(await el.files[0].arrayBuffer()))])
        assert.equal(file[0],resume.name)
        assert.deepEqual(Buffer.from(file[1]),bytes)
        assert.equal(await same(),true)
        if(endToEnd){
          await run.check()
          assert.ok(await clickOnce(page,gate))
          assert.deepEqual(JSON.parse(gate.post.postData()),{values:[...Object.values(contact),...answers],name:resume.name,attachments:1})
          assert.equal(await verifyConfirmation(page,gate,()=>true),mode==='confirmed')
          assert.equal(await clickOnce(page,gate),false)
          assert.equal(posts,1)
          return
        }
        await assert.rejects(run.attach(inspectForm,view,{...contact,resume},same))
      }finally{
        await run.dispose()
        if(!endToEnd)assert.equal(await page.evaluate(()=>window.attachments),mode==='ok'?1:0)
        assert.equal(external,0)
        await page.close()
      }
    })
  }
})
