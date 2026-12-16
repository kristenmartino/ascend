import test from 'node:test'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import {inspectForm} from './employer-browser.mjs'
import {inspectPublicForm,visitForm} from './form-browser.mjs'
import {browserPath} from './assist.mjs'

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
      requests.push(req.method()+' '+req.url())
      void (req.url()===url?req.respond({contentType:'text/html',body:'<main></main>'}):req.abort())
    })
    await page.goto(url)
    const gaps=[]
    for(const provider of ['greenhouse','lever','nextera']){
      const inspect=provider==='nextera'?inspectPublicForm:inspectForm
      for(const [html,reason] of [
        ['Please sign in to continue your application','login'],
        ['<input type="password">','login'],
        ['Verify that you’re human','verification'],
        ['You have already applied','prior'],
        ['This job has been filled','closed']
      ]){
        await page.setContent('<h1>Analyst</h1>'+html)
        const actual=await page.evaluate(inspect,{provider,url,title:'Analyst'})
        if(actual.reason!==reason)gaps.push({provider,expected:reason,actual:actual.reason})
      }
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
  for(const [status,reason] of [[401,'login'],[410,'closed'],[503,'unavailable']]){
    page.url=()=>target.url
    page.goto=async()=>({status:()=>status,ok:()=>false})
    const stop=await visitForm(launch,target,{company:'NextEra Energy',title:'Analyst'})
    assert.deepEqual(stop,{reason})
  }
})
