// Intercepted /sample only. A request off origin or any write is a failure.
import {launchBrowser} from '../employer-browser.mjs'
import {submissionHold,submissionsPaused} from '../submission-pause.mjs'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
assert.equal(submissionHold,true)
for(const member of ['one','two'])assert.equal(submissionsPaused({member,automatedSubmissionsPaused:false}),true)
const routing=process.env.ASCEND_TEST_ROUTING==='1'
const browser=await launchBrowser()
try{
  for(const width of [1200,860,390]){
    const page=await browser.newPage(),errors=[],origin='https://ascend-test.invalid'
    page.setDefaultTimeout(6000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.setViewport({width,height:900})
    await page.setRequestInterception(true)
    page.on('request',async req=>{
      const {origin:actual,pathname:path}=new URL(req.url())
      if(actual===origin&&path==="/favicon.ico"&&req.method()==="GET")return req.respond({status:204})
      if(actual!==origin||req.method()!=='GET'||(path!=='/sample'&&!path.startsWith('/_next/static/'))){
        errors.push(path)
        return req.abort()
      }
      const html=path==='/sample'
      return req.respond({status:200,contentType:html?'text/html; charset=utf-8':path.endsWith('.css')?'text/css':'application/javascript',
        body:await readFile(html?'.next/server/pages/sample.html':'.next'+path.slice(6))})
    })
    await page.evaluateOnNewDocument(()=>{
      window.trialPrompts=[]
      Object.defineProperty(window,'LanguageModel',{configurable:true,value:{
        availability:async()=>window.innerWidth===860?'unavailable':'available',
        create:async()=>({destroy(){},prompt:async json=>{
          const input=JSON.parse(json)
          window.trialPrompts.push(json)
          if(input.passages?.[0]?.checks)return JSON.stringify([{part:'letter',text:'I checked sales reports.\n[NAME]'}])
          if(input.passages)return JSON.stringify(input.passages.map(({part,records})=>({
            reviewId:input.reviewId,part,supported:true,complete:true,reason:'Checked the evidence.',
            references:Object.fromEntries(records.flatMap(r=>Object.keys(r.evidence).map(k=>[k,true])))
          })))
          if(input.draft)return 'Keep internal reporting scope.'
          if(input.first){
            if(window.innerWidth<500)input.first.coverLetter='I increased sales by 40%.'
            return JSON.stringify(input.first)
          }
          const item=input.evidence.find(e=>e.id==='accuracy')
          return JSON.stringify({resume:'[CONTACT]\n• '+item.text,coverLetter:'I checked sales reports.\n[NAME]',
            answers:['I used SQL to investigate discrepancies.'],notes:{letterIds:[item.id],answerIds:[[item.id]],gaps:[]}})
        }})
      }})
    })
    await page.goto(origin+'/sample',{waitUntil:'networkidle0'})
    const click=text=>page.evaluate(text=>{
      const e=[...document.querySelectorAll('summary,button')].find(e=>e.textContent===text)
      if(!e)throw Error('Missing '+text)
      e.click()
    },text)
    await click('Plan the full application')
    await click('Writing preferences · 0 selected')
    await page.evaluate(()=>[...document.querySelectorAll('label')].find(e=>e.textContent.includes('Keep it concise')).querySelector('input').click())
    await click('Add a question')
    const box='textarea',limit='input[type=number]',preview='section[aria-label="Package preview"]'
    await page.waitForSelector(box)
    await page.type(box,'Describe a project using SQL to investigate sales reports.')
    await page.type(limit,'250')
    await click('Preview package')
    await page.waitForSelector(preview)
    const text=await page.$eval(preview,e=>e.textContent)
    assert.match(text,/used SQL to trace/)
    assert.match(text,/Dear Sample Markets hiring team/)
    assert.match(text,/no direct match|accuracy/i)
    await click('Lead with this example')
    await page.waitForFunction(()=>document.querySelector('section[aria-label="Package preview"] small:last-child')&&
      [...document.querySelectorAll('small')].some(e=>e.textContent.startsWith('Sources · accuracy')))
    await click('Cover letter')
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true)
    assert.match(text,/haven’t received a writing or factual review/)
    if(width===860){
      assert.doesNotMatch(text,/Draft, critique and revise on device|On-device revision/)
      assert.deepEqual(await page.evaluate(()=>window.trialPrompts),[])
    }else{
      await click(routing?'Review with automatic model selection':'Draft, critique and revise on device')
      await page.waitForFunction(title=>document.body.innerText.includes(title),{},routing?'Routed revision':'On-device revision')
      if(routing){
        const trace=await page.evaluate(()=>window.routingTrace)
        const sol=['openai','gpt-6.2-sol','medium']
        const critic=['openai','gpt-6.3-astra','medium']
        assert.deepEqual(trace,width<500?[sol,critic,sol,sol]:[sol,critic,sol])
        console.log(width,'writer, critic, revision, optional correction',trace,'then local audit')
      }
      assert.match(await page.$eval(preview,e=>e.textContent),/I used SQL to investigate discrepancies/)
      const requests=await page.evaluate(()=>window.trialPrompts)
      assert.equal(requests.length,width<500?5:4)
      if(width<500){
        assert.match(await page.$eval(preview,e=>e.textContent),/focused correction · letter/)
        assert.match(requests[3],/40%/)
        assert.doesNotMatch(requests[4],/40%/)
      }
      assert.equal(JSON.parse(requests[0]).strategy.preferredId,'accuracy')
      assert.match(JSON.parse(requests[1]).style[0],/Remove filler/)
      assert.doesNotMatch(requests.join(''),/alex@example|Alex Taylor/i)
    }
    await page.type(box,' What is your salary?')
    await page.waitForSelector(preview,{hidden:true})
    await click('Preview package')
    await page.waitForSelector('[role=alert]')
    assert.equal(await page.$(preview),null)
    await page.select('select','1')
    await page.waitForSelector(box,{hidden:true})
    assert.deepEqual(errors,[])
    await page.close()
    console.log(width,'package visible, source and answer present, invalidated on edit and role switch, compensation excluded, no writes or external requests')
  }
}finally{await browser.close()}
