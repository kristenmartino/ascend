import test from 'node:test'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import {restrictForm,handleForm} from './form-browser.mjs'
import {planForm} from './assist.mjs'

// Opt-in local integration test. No network access or real user data.
// Set ASCEND_TEST_CHROME to a local Chrome executable to run it.
test('native fallback requires the reviewed form and complete upload capture', {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
  const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,headless:true,pipe:true,args:['--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=<-loopback>','--disable-quic']})
  try{
    const page=await browser.newPage()
    const meta={url:'https://fixture.invalid/jobs/example',title:'Analyst'}
    const docs={first:'Alex',last:'Taylor',email:'alex@example.org',phone:'2025550100',company:'Example',resume:'ALEX TAYLOR\nalex@example.org | 202.555.0100\nExample\n\nEXPERIENCE\nReporting and dashboards.'}
    const html='<h1>Analyst</h1><form method="post" enctype="multipart/form-data">'+
      '<label>First name<input name="first" required></label><label>Last name<input name="last" required></label>'+
      '<label>Email<input type="email" name="contact" required></label>'+
      '<label>Upload resume<input type="file" name="resume" accept=".pdf" required></label>'+
      '<button type="submit">Submit application</button></form>'
    let body=html,requests=0,posts=0,guard=0
    // Replace the transport before attaching the production policy. No call
    // can continue to a network, even if a destination check regresses.
    page.on('request',req=>{
      req.continue=async()=>{
        assert.equal(req.url(),meta.url)
        requests++
        if(req.method()==='POST')posts++
        return req.respond({contentType:'text/html',body:req.method()==='POST'?'<main>Thank you for applying!</main>':body})
      }
    })
    const network=await restrictForm(page,meta.url)
    const inspect=async str=>{
      body=str
      await page.goto(meta.url,{waitUntil:'domcontentloaded'})
      return handleForm(page,meta,null,null,network)
    }
    const clean=await inspect(html)
    assert.ok(clean.fields,JSON.stringify(clean))
    const proof=await planForm(clean)
    assert.deepEqual(proof.keys,['first','last','email','resume'])
    assert.equal(await page.evaluate(()=>Array.from(document.querySelectorAll('input')).every(el=>!el.value)),true)
    for(const [str,reason] of [
      [html.replace('Analyst','Director'),'changed'],
      [html.replace('method=','action="https://outside.invalid/" method='),'unverified'],
      [html.replace('<button','<button formaction="/elsewhere"'),'unverified'],
      [html.replace('Submit application','Next'),'steps'],
      [html.replace('<button','<label>SMS Consent *<select name="consent"><option>Yes</option></select></label><button'),'consent'],
      [html.replace('<button','<label>Expected salary *<input name="salary" required></label><button'),'questions'],
      [html.replace('<button','<div data-sitekey="example"></div><button'),'verification'],
      [html.replace('<button','<input type="password"><button'),'login'],
      [html.replace('<button','<label>Optional <input type="checkbox" checked></label><button'),'questions'],
      [html+'<p>By submitting, I agree to be contacted</p>','consent'],
      ['<h1>Analyst</h1><button>Apply now</button>','interactive']
    ])assert.equal((await inspect(str)).reason,reason)
    let final=false
    const authorize=Object.assign(async()=>{guard++},{final:async()=>{final=true},budget:{canSend:()=>final}})
    const send=assist=>handleForm(page,{...meta,assist},docs,authorize,network)
    await inspect(html.replace('first" required','changed" required'))
    assert.equal((await send(proof)).reason,'changed')
    await inspect(html)
    assert.equal((await send({...proof,keys:['last','first','email','resume']})).reason,'changed')
    assert.equal(posts,0)
    assert.equal(guard,0)
    const result=await send(proof)
    assert.equal(final,true)
    // Some native Chromium builds cannot expose paused file bytes.
    // A fixed complete capture is independently exercised by receipt-browser.test.
    assert.equal(posts,network.sent?1:0)
    assert.equal(result.reason,network.sent?'confirmed':'uncertain')
    assert.ok(network.post)
    assert.ok(network.sent||network.invalid)
    assert.equal(guard,1)
    assert(requests>10)
  }finally{await browser.close()}
})
