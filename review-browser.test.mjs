// Optional post-build smoke test. Use the fictional Supabase URL for the build.
// Every browser request is intercepted. No real workspace or employer is used.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {launchBrowser} from './employer-browser.mjs'
import {submissionHold} from './submission-pause.mjs'
import {workspace,blankJob,saveJob,today} from './workflow.mjs'

test('review, edit, save, reopen, and stage an AI revision without applying',{skip:process.env.ASCEND_REVIEW_TEST!=='1'},async()=>{
  const routed=process.env.ASCEND_TEST_ROUTING==='1'
  const origin='https://ascend-test.invalid'
  const actor='alex@example.org'
  const role={...blankJob(),company:'Northwind',title:'Analyst',url:'https://job-boards.greenhouse.io/example/jobs/12345',
    descriptionKind:'full',description:'Reconcile monthly regional sales figures with SQL and report to business leaders. '.repeat(9),
    resume:'ALEX TAYLOR\nOrlando, FL | 202-555-0100 | alex@example.org\n\nEXPERIENCE\n• Built Power BI dashboards to reconcile weekly sales.\n• Led reporting projects to check duplicate returns and investigate discrepancies across stores.',
    coverLetter:'Dear hiring team,\n\nI build reports for retail teams and reconcile weekly sales.\n\nBest,\nAlex Taylor'}
  const data=saveJob(workspace(),role,actor,'approve')
  data.dailyBatch={ids:[data.jobs[0].id],date:today()}
  let snapshot={data,revision:0}
  let preferences=false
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
      if(path==='/rest/v1/rpc/shared_review_role')return json('helper')
      if(path==='/rest/v1/members')return json([{id:'mock'}])
      if(path==='/rest/v1/career_records'&&u.searchParams.has('record_key'))
        return req.respond({status:200,headers:{'Content-Range':'*/0'},contentType:'application/json',body:'[]'})
      if(path==='/rest/v1/pipeline'){
        if(req.method()==='PATCH'){
          if(u.searchParams.get('revision')!=='eq.'+snapshot.revision)errors.push('Revision mismatch')
          snapshot=JSON.parse(req.postData())
        }
        return json([snapshot])
      }
      if(path==='/api/check-form')return json({screen:true,digest:'a'.repeat(64),at:Date.now(),questions:preferences?[
        {key:'work',kind:'combo',label:'Are you authorized to work in the United States?',choices:['Yes','No']},
        {key:'pay',kind:'number',label:'Desired salary',choices:[]}
      ]:[
        {key:'project',label:'Describe a Power BI project',kind:'textarea',choices:[],limit:routed?165:200}]})
      if(path==='/api/apply')errors.push('Unexpected attempt to submit')
      if(path==='/api/study')return json({})
      return json([])
    })
    await p.evaluateOnNewDocument(()=>{
      Object.defineProperty(window,'LanguageModel',{configurable:true,value:{
        availability:async()=>'available',
        create:async()=>({destroy(){},prompt:async body=>{
          const question=JSON.parse(body)
          if(Array.isArray(question.current)){
            const line=question.current.find(x=>x.text.includes('Built weekly sales reports')||x.text.includes('Built Power BI dashboards'))
            return JSON.stringify({feedback:'Check scope.',changes:[{id:line.id,after:'• Created weekly sales reports using Tableau.',why:'Use a direct verb.'}]})
          }
          return JSON.stringify({feedback:'Check the audience.',draft:question.section?'• Built weekly sales reports and cut costs by 40%.':question.conversation.length?'I reconciled sales for stores.':'I built weekly sales reports.'})
        }})
      }})
    })
    const routes=async (...expected)=>{
      if(!routed)return
      const actual=await p.evaluate(()=>window.routingTrace)
      assert.deepEqual(actual,expected)
      console.log('Intercepted dispatch',actual)
    }
    const sol=['openai','gpt-6.2-sol','medium']
    const astra=['openai','gpt-6.3-astra','max']
    const strict=['google','gemini-4-hydrogen','high']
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
      const batch=await p.waitForSelector('details:has(> summary + * article)')
      if(!await batch.evaluate(e=>e.open))await click('Batch tools')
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
    await p.$eval('dialog[open] button[aria-label="Close dialog"]',e=>e.click())
    await p.waitForSelector('dialog[open]',{hidden:true})
    assert.equal(await p.$eval('article input[type=checkbox]',el=>el.disabled),true)
    assert.equal(await p.evaluate(()=>document.body.innerText.includes('Select all ready')),false)
    const dialogClick=async name=>{
      const button=await p.waitForFunction(name=>[...document.querySelectorAll('dialog button')].find(b=>
        !b.disabled&&b.getClientRects().length&&b.textContent.trim().startsWith(name)),{},name)
      await button.evaluate(b=>b.click())
    }
    await click('Chat about this application')
    await p.type('article textarea[aria-label="Application message"]',routed?'Revise both documents':'Revise my résumé')
    await click('Ask about application')
    await p.waitForFunction(()=>document.querySelector('article')?.innerText.includes('Suggested changes (1)'))
    const correctChat=async scope=>{
      const panel=scope+' section[aria-label="Application chat"]'
      await p.waitForFunction(sel=>document.querySelector(sel)?.innerText.includes('Check evidence for tool “Tableau”'),{},panel)
      assert(await p.$eval(panel,e=>[...e.querySelectorAll('button')].find(b=>b.textContent==='Accept').disabled))
      const after=panel+' label textarea'
      if(scope==='article'){
        await p.$eval(after,e=>e.select())
        await p.keyboard.sendCharacter('• I created weekly sales reports.')
        await click('Accept')
        await click('Review selected edits in Materials')
        await p.waitForFunction(sel=>document.querySelector(sel)?.innerText.includes('without first-person pronouns'),{},panel)
      }
      await p.$eval(after,e=>e.select())
      await p.type(after,'• Created weekly sales reports.')
      assert.equal(await p.$eval(panel,e=>e.innerText.includes('without first-person pronouns')),false)
    }
    await routes(astra)
    await correctChat('article')
    await click('Review Application')
    await p.waitForFunction(()=>document.querySelector('dialog[open]')?.innerText.includes('Already applied? Mark as Applied'))
    assert.match(await p.$eval('dialog',e=>e.innerText),/Automated submissions are paused/)
    assert.equal(await p.evaluate(()=>[...document.querySelectorAll('button')].some(e=>/^(Apply now|Approve & apply)/.test(e.textContent.trim()))),false)
    await dialogClick('Materials')
    await dialogClick('Chat about this application')
    await dialogClick('Accept')
    await dialogClick('Fit')
    await dialogClick('Materials')
    await dialogClick('Chat about this application')
    await p.waitForFunction(()=>document.querySelector('dialog')?.innerText.includes('Insert selected edits (1)'))
    await p.$eval('dialog[open] button[aria-label="Close dialog"]',e=>e.click())
    await p.waitForSelector('dialog[open]',{hidden:true})
    await p.waitForFunction(()=>document.querySelector('article')?.innerText.includes('Review selected edits in Materials (1)'))
    await click('Clear chat')
    const before=await value(answer)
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
    await routes(astra,strict,strict)
    await click('Use answer')
    assert.equal(await value(answer),'I reconciled sales for stores.')
    await click('Save all answers')
    await p.waitForFunction(()=>document.body.innerText.includes('Review changes'))
    assert.equal(snapshot.data.answerBook,undefined)
    await click('Confirm save')
    await click('Saved answers (1)')
    assert.equal(snapshot.data.answerBook[0].value,'I reconciled sales for stores.')
    assert(!JSON.stringify(snapshot.data).includes('Emphasize reconciliation'))
    await open()
    // A model-assisted written answer remains searchable but cannot be evidence.
    assert.equal(await value(answer),before)
    assert.equal(await p.$eval('article input[type=checkbox]',el=>el.disabled),true)
    await click('Saved answers (1)')
    await click('Edit saved answer')
    await p.$eval('textarea[maxlength="2500"]',el=>el.select())
    await p.type('textarea[maxlength="2500"]','Fictional correction')
    await click('Preview change')
    assert.equal(snapshot.data.answerBook[0].value,'I reconciled sales for stores.')
    await click('Save reviewed change')
    await p.waitForFunction(()=>document.body.innerText.includes('Saved answer updated.'))
    assert.equal(snapshot.data.answerBook[0].value,'Fictional correction')
    assert.equal(await value(answer),before)
    await click('Forget')
    await click('Confirm removal')
    await click('Restore forgotten answer')
    await click('Save reviewed change')
    await click('Edit saved answer')
    assert.equal(snapshot.data.answerBook[0].value,'Fictional correction')
    await click('Cancel')
    await click('Forget')
    await click('Confirm removal')
    await p.waitForFunction(()=>![...document.querySelectorAll('summary')].some(s=>s.textContent.startsWith('Saved answers (')))
    assert.equal(snapshot.data.answerBook.length,0)
    assert.equal(await value(answer),before)
    await click('Add answer')
    await p.type('textarea[maxlength="1000"]','Describe a Power BI project')
    await p.type('textarea[maxlength="15000"]','A fictional report')
    await click('Save draft to bank')
    await click('Save reviewed change')
    await p.waitForFunction(()=>document.body.innerText.includes('Draft saved to Answer Bank.'))
    assert(snapshot.data.answerBook[0].id.startsWith('draft:'))
    await open()
    await click('Saved answers (1)')
    await p.type('input[aria-label="Search saved answers"]','fictional')
    await click('Edit draft')
    await p.$eval('textarea[maxlength="15000"]',el=>el.select())
    await p.type('textarea[maxlength="15000"]','A fictional report revised')
    await click('Preview change')
    await click('Save reviewed change')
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
    await p.waitForFunction(()=>document.body.innerText.includes('Check evidence for number or metric “40%”'))
    assert(await p.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Review in Materials').disabled))
    const revision='textarea[aria-label="Suggested revision"]'
    await p.$eval(revision,e=>e.select())
    await p.type(revision,'• Built weekly sales reports.')
    await click('Review in Materials')
    await p.waitForSelector('dialog[open] textarea[aria-label="Résumé"]')
    const staged=await value('dialog textarea[aria-label="Résumé"]')
    assert(staged.includes('• Built weekly sales reports.'))
    assert(staged.startsWith('ALEX TAYLOR'))
    // Leave and return to Materials with an unsaved but unchanged draft.
    await dialogClick('Chat about this application')
    await p.type('dialog textarea[aria-label="Application message"]','Revise my résumé')
    await dialogClick('Ask about application')
    await p.waitForFunction(()=>document.querySelector('dialog')?.innerText.includes('Suggested changes (1)'))
    await dialogClick('Fit')
    await dialogClick('Materials')
    await dialogClick('Chat about this application')
    await correctChat('dialog')
    await dialogClick('Accept')
    await dialogClick('Insert selected edits (1)')
    assert.match(await value('dialog textarea[aria-label="Résumé"]'),/Created weekly sales reports/)
    await p.waitForFunction(()=>document.querySelector('dialog')?.innerText.includes('Application context changed'))
    assert.equal(snapshot.data.jobs[0].resume,role.resume)
    await routes(sol,sol)
    assert.equal(snapshot.revision,8)
    preferences=true
    await open()
    const work='select[aria-label^="Are you authorized"]',pay='input[aria-label="Desired salary"]'
    await p.select(work,'Yes')
    await p.type(pay,'84000')
    await click('Save all answers')
    await p.type(pay,'0')
    await p.waitForFunction(()=>document.body.innerText.includes('Form or saved answers changed'))
    assert.equal(snapshot.revision,8)
    await click('Cancel preview')
    await p.focus(pay)
    await p.keyboard.press('Backspace')
    await click('Save all answers')
    await click('Confirm save')
    await click('Saved answers (2)')
    assert.match(await p.evaluate(()=>document.body.innerText),/U.S. only/)
    assert.match(await p.evaluate(()=>document.body.innerText),/This role only/)
    await open()
    assert.equal(await value(work),'')
    assert.equal(await value(pay),'')
    await click('Saved answers (2)')
    await click('Restore in this view')
    await click('Restore in this view')
    await p.waitForFunction((w,s)=>document.querySelector(w).value==='Yes'&&document.querySelector(s).value==='84000',{},work,pay)
    await p.select(work,'')
    await click('Recheck questions')
    await p.waitForFunction(()=>document.body.innerText.includes('Recheck questions'))
    assert.equal(await value(work),'')
    assert.equal(snapshot.revision,9)
    assert.deepEqual(snapshot.data.jobs,data.jobs)
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})
