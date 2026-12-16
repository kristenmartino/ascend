// Optional post-build smoke test. Use the fictional Supabase URL for the build.
// Every browser request is intercepted. No real workspace or employer is used.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {launchBrowser} from './employer-browser.mjs'
import {submissionHold} from './submission-pause.mjs'
import {workspace,blankJob,saveJob,today} from './workflow.mjs'

test('review, edit, save, reopen, and stage an AI revision without applying',{skip:process.env.ASCEND_REVIEW_TEST!=='1'},async()=>{
  const origin='https://ascend-test.invalid'
  const actor='alex@example.org'
  const role={...blankJob(),company:'Northwind',title:'Analyst',url:'https://job-boards.greenhouse.io/example/jobs/12345',
    descriptionKind:'full',description:'Reconcile monthly regional sales figures with SQL and report to business leaders. '.repeat(9),
    resume:'ALEX TAYLOR\nOrlando, FL | 202-555-0100 | alex@example.org\n\nEXPERIENCE\n• Built Power BI dashboards to reconcile weekly sales.\n• Led reporting projects to check duplicate returns and investigate discrepancies across stores.',
    coverLetter:'Dear hiring team,\n\nI build reports for retail teams and reconcile weekly sales.\n\nBest,\nAlex Taylor'}
  const data=saveJob(workspace(),role,actor,'approve')
  data.answerBook=[{id:'draft:demo',label:'Describe a Power BI project',value:'I used Oracle.\n\nI led a team.',savedAt:new Date().toISOString()}]
  data.dailyBatch={ids:[data.jobs[0].id],date:today()}
  let snapshot={data,revision:0}
  const errors=[]
  const browser=await launchBrowser()
  try{
    const p=await browser.newPage()
    p.setDefaultTimeout(6500)
    p.on('pageerror',e=>errors.push(e.message))
    await p.setRequestInterception(true)
    p.on('request',async req=>{
      const u=new URL(req.url()),path=u.pathname
      if(u.origin!==origin){errors.push('Unexpected origin');return req.abort()}
      if(path==='/'||path.startsWith('/_next/static/')){
        const file=path==='/'?'.next/server/pages/index.html':'.next'+path.slice(6)
        const contentType=path==='/'?'text/html; charset=utf-8':path.endsWith('.css')?'text/css':'application/javascript'
        return req.respond({status:200,contentType,body:await readFile(file)})
      }
      const json=body=>req.respond({status:200,contentType:'application/json',body:JSON.stringify(body)})
      if(path==='/auth/v1/token')return json({access_token:'mock',expires_at:2100000000,user:{email:actor,id:'mock'}})
      if(path==='/rest/v1/pipeline'){
        if(req.method()==='PATCH'){
          if(u.searchParams.get('revision')!=='eq.'+snapshot.revision)errors.push('Revision mismatch')
          snapshot=JSON.parse(req.postData())
        }
        return json([snapshot])
      }
      if(path==='/api/check-form')return json({screen:true,digest:'a'.repeat(64),at:Date.now(),questions:[
        {key:'project',label:'Describe a Power BI project',kind:'textarea',choices:[],limit:200}]})
      if(path==='/api/answer')errors.push('Unexpected hosted draft request')
      if(path==='/api/apply')errors.push('Unexpected attempt to submit')
      if(path==='/api/study')return json({})
      return json([])
    })
    await p.evaluateOnNewDocument(()=>{
      Object.defineProperty(window,'LanguageModel',{configurable:true,value:{
        availability:async()=>'available',
        create:async()=>({destroy(){},prompt:async body=>{
          const question=JSON.parse(body)
          if(question.stage==='critique')return JSON.stringify({pass:true,feedback:'Specific project with a cited source.'})
          if(question.stage==='draft')return JSON.stringify({paragraphs:[{source:question.input.evidence[0].id,text:'I built Power BI dashboards to reconcile weekly sales.'}]})
          return JSON.stringify({feedback:'Check the audience.',draft:question.section?'• Built weekly sales reports.':question.conversation.length?'I reconciled sales for stores.':'I built weekly sales reports.'})
        }})
      }})
    })
    const click=async name=>{
      const el=await p.waitForFunction(prefix=>[...document.querySelectorAll('button,summary')].find(e=>
        e.getClientRects().length&&!e.disabled&&e.textContent.trim().startsWith(prefix)),{},name)
      await el.evaluate(e=>e.click())
    }
    const value=selector=>p.$eval(selector,e=>e.value)
    async function open(){
      await p.goto(origin,{waitUntil:'networkidle0'})
      await p.type('input[name=email]',actor)
      await p.type('input[name=password]','example')
      await click('Sign in')
      await click('Daily applications')
      await click('Check questions')
      await click('Review questions')
    }
    const answer='textarea[aria-label="Describe a Power BI project"]'
    const ask=async text=>{
      await p.waitForSelector('textarea[aria-label="Ask AI a question"]',{visible:true})
      await p.type('textarea[aria-label="Ask AI a question"]',text)
      await p.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Ask'&&!b.disabled))
      await p.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Ask'&&!b.disabled).click())
    }
    await open()
    await click('View settings')
    const pause=await p.waitForSelector('dialog[open] input[role=switch]')
    assert.deepEqual(await pause.evaluate(e=>[e.checked,e.disabled]),[true,submissionHold])
    await p.click('dialog button[aria-label="Close dialog"]')
    assert.equal(await p.$eval('article input[type=checkbox]',el=>el.disabled),true)
    assert.equal(await p.evaluate(()=>document.body.innerText.includes('Select all ready')),false)
    await click('Review Application')
    await p.waitForFunction(()=>document.querySelector('dialog[open]')?.innerText.includes('Already applied? Mark as Applied'))
    assert.match(await p.$eval('dialog',e=>e.innerText),/Automated submissions are paused/)
    assert.equal(await p.evaluate(()=>[...document.querySelectorAll('button')].some(e=>/^(Apply now|Approve & apply)/.test(e.textContent.trim()))),false)
    await p.click('dialog button[aria-label="Close dialog"]')
    const before=await value(answer)
    await click('Draft with evidence')
    assert.match(await p.evaluate(()=>document.body.innerText),/Matches power, bi/i)
    const bank='select:has(option[value="draft:demo"])'
    assert.equal(await value(bank),'')
    await p.select(bank,'draft:demo')
    await p.select('select:has(option[value=hosted])','hosted')
    await p.waitForFunction(()=>document.body.innerText.includes('This preview stays on this device'))
    const preview=await p.evaluate(()=>document.body.innerText)
    assert.match(preview,/Selected format · 2 paragraph/)
    assert(!preview.includes('Oracle')&&!preview.includes('Generate proposal'))
    assert.equal(await value(answer),before)
    await click('Return to on-device drafting')
    await click('Generate proposal')
    await p.waitForFunction(()=>document.body.innerText.includes('Sources by paragraph'))
    assert.equal(await value(answer),before)
    await p.type(answer,'manual')
    const edited=await value(answer)
    assert(edited.includes('manual')&&edited!==before)
    await p.waitForFunction(()=>!document.body.innerText.includes('Use proposal'))
    await click('Draft with evidence')
    await click('Generate proposal')
    await p.waitForFunction(()=>document.body.innerText.includes('Use proposal'))
    await p.evaluate(()=>{const now=Date.now();Date.now=()=>now+3700000})
    await click('Use proposal')
    await p.waitForFunction(()=>document.body.innerText.includes('Recheck questions before using'))
    assert.equal(await value(answer),edited)
    assert.equal(snapshot.revision,0)
    await open()
    await click('Draft with evidence')
    await click('Generate proposal')
    await click('Use proposal')
    assert.equal(await value(answer),'I built Power BI dashboards to reconcile weekly sales.')
    assert.equal(snapshot.revision,0)
    snapshot.data.answerBook=[] // Restore the empty fixture before testing saved answers.
    await open()
    assert.equal(await value(answer),before)
    await click('Ask AI')
    await ask('Make it shorter')
    await p.waitForSelector('textarea[aria-label="Suggested revision"]')
    assert.equal(await value(answer),before)
    await ask('Emphasize reconciliation')
    await p.waitForFunction(()=>document.querySelector('textarea[aria-label="Suggested revision"]')?.value==='I reconciled sales for stores.')
    for(const width of [390,1280]){
      await p.setViewport({width,height:880})
      assert.equal(await p.evaluate(()=>document.body.scrollWidth),width)
    }
    await click('Use answer')
    assert.equal(await value(answer),'I reconciled sales for stores.')
    await click('Save all answers')
    await click('Saved answers (1)')
    assert.equal(snapshot.data.answerBook[0].value,'I reconciled sales for stores.')
    assert(!JSON.stringify(snapshot.data).includes('Emphasize reconciliation'))
    await open()
    assert.equal(await value(answer),'I reconciled sales for stores.')
    assert.equal(await p.$eval('article input[type=checkbox]',el=>el.disabled),true)
    await click('Saved answers (1)')
    await click('Forget')
    await click('Confirm removal')
    await p.waitForFunction(()=>![...document.querySelectorAll('summary')].some(s=>s.textContent.startsWith('Saved answers (')))
    assert.equal(snapshot.data.answerBook.length,0)
    assert.equal(await value(answer),'I reconciled sales for stores.')
    await click('Add answer')
    await p.type('textarea[maxlength="1000"]','Describe a Power BI project')
    await p.type('textarea[maxlength="15000"]','A fictional report')
    await click('Save draft to bank')
    await p.waitForFunction(()=>document.body.innerText.includes('Draft saved to Answer Bank.'))
    assert(snapshot.data.answerBook[0].id.startsWith('draft:'))
    await open()
    await click('Saved answers (1)')
    await p.type('input[aria-label="Search saved answers"]','fictional')
    await click('Edit draft')
    await p.$eval('textarea[maxlength="15000"]',el=>el.select())
    await p.type('textarea[maxlength="15000"]','A fictional report revised')
    await click('Save draft to bank')
    await p.waitForFunction(()=>document.body.innerText.includes('Draft saved to Answer Bank.'))
    assert.equal(snapshot.data.answerBook.length,1)
    assert.equal(snapshot.data.answerBook[0].value,'A fictional report revised')
    assert.equal(await value(answer),before)
    await click('Forget')
    await click('Confirm removal')
    await p.waitForFunction(()=>![...document.querySelectorAll('summary')].some(s=>s.textContent.startsWith('Saved answers (')))
    assert.equal(snapshot.data.answerBook.length,0)
    await click('Review materials')
    await p.evaluate(()=>[...document.querySelectorAll('article details')].find(e=>e.querySelector('summary')?.textContent.startsWith('Review materials')).querySelector('button').click())
    await ask('Shorten this bullet')
    await click('Review in Materials')
    await p.waitForSelector('dialog[open] textarea[aria-label="Résumé"]')
    const staged=await value('dialog textarea[aria-label="Résumé"]')
    assert(staged.includes('• Built weekly sales reports.'))
    assert(staged.startsWith('ALEX TAYLOR'))
    assert.equal(snapshot.data.jobs[0].resume,role.resume)
    assert.equal(snapshot.revision,5)
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})

test('comparison is isolated, responsive and resets votes on reload',{skip:process.env.ASCEND_REVIEW_TEST!=='1'},async()=>{
  const browser=await launchBrowser()
  const origin='https://ascend-test.invalid'
  const errors=[]
  try{
    const p=await browser.newPage()
    p.setDefaultTimeout(6000)
    p.on('pageerror',e=>errors.push(e.message))
    await p.setRequestInterception(true)
    p.on('request',async req=>{
      const u=new URL(req.url())
      const html=u.pathname==='/answer-benchmark'
      if(u.origin!==origin||(!html&&!u.pathname.startsWith('/_next/static/'))||req.method()!=='GET'){
        errors.push(u.pathname)
        return req.abort()
      }
      const path=html?'.next/server/pages/answer-benchmark.html':'.next'+u.pathname.slice(6)
      return req.respond({status:200,contentType:html?'text/html; charset=utf-8':path.endsWith('.css')?'text/css':'application/javascript',body:await readFile(path)})
    })
    await p.goto(origin+'/answer-benchmark')
    await p.waitForSelector('section:nth-child(2)')
    assert.equal(await p.$$eval('section',els=>els.length),2)
    assert.equal(await p.$$eval('select:nth-of-type(1)',els=>els[1].options.length),32)
    await p.evaluate(()=>document.querySelectorAll('[role=group]').forEach(g=>g.querySelector('button').click()))
    await p.waitForFunction(()=>document.body.innerText.includes('1 of 32 fully reviewed'))
    await p.click('input[type=checkbox]')
    await p.waitForFunction(()=>document.body.innerText.includes('Withheld.'))
    await p.click('input[type=checkbox]')
    await p.select('select','Applied AI')
    await p.waitForFunction(()=>document.body.innerText.includes('1 of 5')&&document.querySelectorAll('section')[1]?.innerText.includes('retrieval recall'))
    for(const width of [390,1280]){
      await p.setViewport({width,height:860})
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width)
      assert.equal(await p.evaluate(()=>document.querySelectorAll('section')[0].offsetTop===document.querySelectorAll('section')[1].offsetTop),width>680)
    }
    await p.reload()
    await p.waitForSelector('section')
    assert.equal(await p.$$eval('[aria-pressed=true]',els=>els.length),0)
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})
