import test from 'node:test'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import {inspectForm,inspectDirect} from './employer-browser.mjs'
import {inspectPublicForm,visitForm} from './form-browser.mjs'
import {browserPath,formMessages} from './assist.mjs'

// All page content is local. No applicant, session or employer data.
test('signed-out handoffs identify known blockers before a form renders',{skip:!process.env.ASCEND_TEST_CHROME},async()=>{
  const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,headless:true,pipe:true,
    args:process.env.ASCEND_TEST_SINGLE_PROCESS==='1'?['--no-sandbox','--single-process','--disable-gpu','--no-zygote']:['--disable-gpu']})
  try{
    const page=await browser.newPage()
    const url='https://example.invalid/opening'
    const requests=[]
    await page.setRequestInterception(true)
    page.on('request',req=>{
      if(req.url()!=='https://example.invalid/favicon.ico'||req.method()!=='GET')requests.push(req.method()+' '+req.url())
      void (req.url()===url?req.respond({contentType:'text/html',body:'<main></main>'}):req.abort())
    })
    await page.goto(url)
    const gaps=[]
    for(const provider of ['greenhouse','lever','nextera']){
      const inspect=provider==='nextera'?inspectPublicForm:inspectForm
      for(const [html,reason] of [
        ['Please sign in to continue your application','login'],
        ['<input type="password">','login'],
        ['<input hidden type="password"><input type="password">','login'],
        ['Verify that you’re human','verification'],
        ['You have already applied','prior'],
        ['This job has been filled','closed'],['Position has been filled','closed'],
        ['Posting has expired','closed'],['You previously applied','prior'],['Log in to your account to apply','login'],
        ['Confirm you are not a robot','verification'],['Checking if the site connection is secure','verification']
      ]){
        await page.setContent('<h1>Analyst</h1>'+html)
        const actual=await page.evaluate(inspect,{provider,url,title:'Analyst'})
        if(actual.reason!==reason)gaps.push({provider,expected:reason,actual:actual.reason})
      }
    }
    for(const text of ['If you previously applied, check status','If you have already applied, check status','Already applied? Check your status','Open until the job is filled','Sign in to apply faster with your saved profile']){
      await page.setContent('<h1>Analyst</h1><form id="application-form"><input id="first_name"><input id="last_name"><input type="email" id="email"><input type="file" id="resume"><button type="submit">Submit Application</button>'+text+'</form>')
      const meta={url,title:'Analyst',provider:'greenhouse',inspection:true}
      const actual=await page.evaluate(inspectForm,meta)
      if(actual.reason)gaps.push({text,actual:actual.reason})
      await page.setContent('<h1>Analyst</h1>'+text)
      const pub=await page.evaluate(inspectPublicForm,meta)
      if(pub.reason!=='interactive')gaps.push({text,public:pub.reason})
    }
    await page.setContent('<h1>Analyst</h1>Please sign in to continue your application')
    for(const provider of ['greenhouse','lever']){
      const stop=await page.evaluate(inspectForm,{provider,url:url+'/other',title:'Analyst'})
      if(stop.reason!=='changed')gaps.push({provider,expected:'changed',actual:stop.reason})
    }
    assert.deepEqual(requests,['GET '+url])
    assert.deepEqual(gaps,[])
  }finally{await browser.close()}
})

test('NextEra blocks a sign-in redirect without following it or exposing its URL',async t=>{
  const target=browserPath({url:'https://jobs.nexteraenergy.com/job/example/111'})
  assert.equal(target.provider,'nextera')
  const body='<div itemtype="https://schema.org/JobPosting"><h1 itemprop="title">Analyst</h1>'+
    '<p itemprop="description">Required Qualifications '+('Analyze mock data. '.repeat(40))+'</p></div>'
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response(body,{headers:{'content-type':'text/html'}}))
  const listeners={},frame={}
  let blocked=0,followed=0
  const page={
    setBypassServiceWorker(){},setJavaScriptEnabled(){},setRequestInterception(){},
    on(event,fn){listeners[event]=fn},mainFrame:()=>frame,
    async goto(){
      for(const [url,chain] of [[target.url,[]],['https://example.invalid/login?private=hidden',[{}]]]){
        listeners.request({url:()=>url,method:()=> 'GET',isNavigationRequest:()=>true,frame:()=>frame,
          resourceType:()=> 'document',redirectChain:()=>chain,continue:async()=>{followed++},abort:async()=>{blocked++}})
      }
      throw Error('Navigation blocked')
    }
  }
  const launch=async()=>({newPage:async()=>page,close:async()=>{}})
  const result=await visitForm(launch,target,{company:'NextEra Energy',title:'Analyst'})
  assert.equal(fetch.mock.callCount(),1)
  assert.equal(followed,1)
  assert.equal(blocked,1)
  assert.deepEqual(result,{reason:'changed'})
  for(const [status,reason] of [[401,'login'],[404,'missing'],[410,'closed'],[503,'unavailable']]){
    page.url=()=>target.url
    page.goto=async()=>({status:()=>status,ok:()=>false})
    const stop=await visitForm(launch,target,{company:'NextEra Energy',title:'Analyst'})
    assert.deepEqual(stop,{reason})
  }
})

test('preflight reports blocked redirects, sign-in and closure without opening a browser or exposing URLs',async t=>{
  const target=browserPath({url:'https://jobs.nexteraenergy.com/job/example/111'})
  const direct={provider:'greenhouse',url:'https://job-boards.greenhouse.io/demo/jobs/123'}
  const job={company:'Example',title:'Analyst'}
  let status,opens=0
  const launch=async()=>{opens++;throw Error('unexpected browser')}
  const request=t.mock.method(globalThis,'fetch',async()=>new Response(null,{status,
    headers:{location:'https://example.invalid/private?token=hidden'}}))
  for(const [code,reason] of [[302,'changed'],[401,'login'],[404,'missing'],[410,'closed'],[503,'unavailable']]){
    status=code
    if(code===404)assert.match(formMessages[reason],/not found/i)
    assert.deepEqual(await visitForm(launch,target,job),{reason})
    assert.deepEqual(await inspectDirect(direct,job,launch),{reason})
  }
  assert.equal(opens,0)
  assert.equal(request.mock.callCount(),10)
  for(const {arguments:[url,options]} of request.mock.calls){
    assert.equal(options.redirect,'manual')
    assert.equal(options.credentials,'omit')
    assert.doesNotMatch(url,/private|hidden/)
  }
})

test('direct inspection stops a different requisition or same-host redirect before reading a form',async t=>{
  const direct={provider:'greenhouse',url:'https://job-boards.greenhouse.io/demo/jobs/123'}
  const job={company:'Example',title:'Analyst',reqId:'REQ-1'}
  let body=JSON.stringify({id:123,requisition_id:'REQ-1',company_name:'Example',title:'Analyst',content:'Analyze mock data. '.repeat(40)})
  t.mock.method(globalThis,'fetch',async()=>new Response(body,{headers:{'content-type':'application/json'}}))
  const frame={}
  let opens=0,intercept,blocked=0
  const followed=[]
  const page={
    setBypassServiceWorker(){},setRequestInterception(){},mainFrame:()=>frame,
    on(event,fn){if(event==='request')intercept=fn},
    async goto(){
      for(const method of ['POST','HEAD','OPTIONS','PUT']){
        intercept({url:()=>direct.url,method:()=>method,isNavigationRequest:()=>false,
          resourceType:()=> 'fetch',continue:async()=>{followed.push(method)},abort:async()=>{blocked++}})
      }
      for(const url of [direct.url,direct.url+'4?tracking=private']){
        intercept({url:()=>url,method:()=> 'GET',isNavigationRequest:()=>true,frame:()=>frame,
          resourceType:()=> 'document',continue:async()=>{followed.push(url)},abort:async()=>{blocked++}})
      }
      throw Error('Navigation blocked')
    }
  }
  const launch=async()=>{opens++;return {newPage:async()=>page,close:async()=>{}}}
  assert.deepEqual(await inspectDirect(direct,{...job,reqId:'REQ-2'},launch),{reason:'changed'})
  assert.equal(opens,0)
  assert.deepEqual(await inspectDirect(direct,job,launch),{reason:'changed'})
  assert.equal(opens,1)
  assert.deepEqual(followed,[direct.url])
  assert.equal(blocked,5)
  body=JSON.stringify({...JSON.parse(body),requisition_id:null})
  assert.deepEqual(await inspectDirect(direct,job,launch),{reason:'changed'})
  assert.equal(opens,1,'must not open a form without the saved requisition')
  body=JSON.stringify({...JSON.parse(body),requisition_id:' REQ-1 '})
  await inspectDirect(direct,job,launch)
  assert.equal(opens,2)
  page.url=()=>direct.url+'/'
  page.goto=async()=>{
    intercept({url:page.url,method:()=> 'GET',isNavigationRequest:()=>true,frame:()=>frame,
      resourceType:()=> 'document',continue:async()=>followed.push(page.url()),abort:async()=>{blocked++}})
    return {status:()=>410}
  }
  assert.deepEqual(await inspectDirect(direct,job,launch),{reason:'closed'})
  assert.equal(followed.at(-1),direct.url+'/')
  page.url=()=>direct.url+'?gh_src=private'
  assert.deepEqual(await inspectDirect(direct,job,launch),{reason:'changed'})
  assert.equal(blocked,11)
})
