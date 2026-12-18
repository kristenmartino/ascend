// Network-isolated smoke test; build against a synthetic workspace URL.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {launchBrowser} from './employer-browser.mjs'
import {workspace,blankJob,saveJob,today} from './workflow.mjs'

test('two members reuse a shared answer and preserve the actual external submission without sending',{skip:process.env.ASCEND_REVIEW_TEST!=='1'},async()=>{
  const origin='https://ascend-test.invalid',actor='recorder@example.org'
  const data=saveJob(workspace(),{...blankJob(),company:'Example Studio',title:'External analyst',url:'https://example.org/jobs/1'},actor)
  let snapshot={data,revision:0}
  const errors=[]
  const browser=await launchBrowser()
  try{
    async function member(actor,width=1200){
      const p=await browser.newPage()
      await p.setViewport({width,height:850})
      await p.evaluateOnNewDocument(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}}))
      p.setDefaultTimeout(10000)
      p.on('pageerror',e=>errors.push(e.message))
      await p.setRequestInterception(true)
      p.on('request',async req=>{
        const u=new URL(req.url()),path=u.pathname
        if(u.protocol==='data:')return req.continue() // Embedded icons; no network request.
        if(u.origin!==origin){errors.push('Unexpected origin: '+u.origin);return req.abort()}
        if(path==='/'||path.startsWith('/_next/static/')){
          const file=path==='/'?'.next/server/pages/index.html':'.next'+path.slice(6)
          return req.respond({status:200,contentType:path==='/'?'text/html; charset=utf-8':path.endsWith('.css')?'text/css':'application/javascript',body:await readFile(file)})
        }
        const json=body=>req.respond({status:200,contentType:'application/json',body:JSON.stringify(body)})
        if(path==='/auth/v1/token')return json({access_token:'mock',expires_at:2100000000,user:{email:actor,id:actor}})
        if(path==='/rest/v1/pipeline'){
          if(req.method()==='PATCH'){
            if(u.searchParams.get('revision')!=='eq.'+snapshot.revision)errors.push('Revision mismatch')
            snapshot=JSON.parse(req.postData())
          }
          return json([snapshot])
        }
        if(path==='/api/apply'||path==='/api/check-form')errors.push('Unexpected delivery or form inspection')
        return json([])
      })
      const click=async(name,exact=true)=>{
        const el=await p.waitForFunction((label,eq)=>[...document.querySelectorAll('button')].find(e=>
          e.getClientRects().length&&!e.disabled&&(eq?e.textContent.trim()===label:e.textContent.trim().startsWith(label))),{},name,exact)
        await el.evaluate(e=>e.click())
      }
      await p.goto(origin,{waitUntil:'networkidle0'})
      await p.type('input[name=email]',actor)
      await p.type('input[name=password]','example')
      await click('Sign in')
      return {p,click}
    }
    const applicant='applicant@example.org'
    const question='Describe a project',answer='Built a report.\nValidated weekly totals.'
    const bank=async({p,click})=>{
      await click('Review')
      const summary=await p.waitForFunction(()=>[...document.querySelectorAll('summary')].find(e=>e.textContent.includes('Answer Bank')))
      await summary.evaluate(e=>e.click())
    }
    const author=await member(applicant)
    await bank(author)
    await author.click('Add answer')
    await author.p.type('textarea[rows="2"]',question)
    await author.p.type('textarea[rows="7"]',answer)
    await author.click('Save draft to bank')
    await author.click('Save reviewed change')
    await author.click('Copy answer')
    assert.equal(snapshot.data.answerBook[0].value,answer)
    await author.p.close()
    const helper=await member(actor,390)
    const {p,click}=helper
    await bank(helper)
    await click('Copy answer')
    await p.waitForFunction(value=>window.copied===value,{},answer)
    await click('Today')
    await click('External analyst',false)
    await click('External submission')
    await p.waitForSelector('dialog[open]')
    const isDisabled=()=>p.evaluate(()=>[...document.querySelectorAll('dialog button')].find(b=>b.textContent==='Record external application').disabled)
    assert.equal(await isDisabled(),true)
    await p.type('dialog input[placeholder="Your name or the person who applied"]','Helper')
    assert.equal(await isDisabled(),true)
    await p.click('dialog input[type=checkbox]')
    assert.equal(await isDisabled(),false)
    await click('Record external application')
    await p.waitForFunction(()=>!document.querySelector('dialog[open]'))
    assert.equal(snapshot.data.jobs[0].status,'Applied')
    assert.equal(snapshot.data.jobs[0].appliedOn,today())
    assert.equal(snapshot.data.jobs[0].externalSubmission.appliedBy,'Helper')
    assert.deepEqual(snapshot.data.jobs[0].versions,[])
    await click('Today')
    await p.waitForFunction(()=>document.querySelector('[aria-label="Weekly activity"]')?.textContent.includes('1 submitted'))
    assert.equal(await p.evaluate(()=>[...document.querySelectorAll('main button')].some(b=>b.textContent.startsWith('External analyst'))),false)
    await click('Applications')
    await click('Submitted archive')
    await click('Example Studio')
    await p.waitForFunction(()=>document.querySelector('dialog[open]')?.textContent.includes('Applied by Helper'))
    await p.waitForFunction(()=>document.querySelector('dialog[open]')?.textContent.includes('No copy of the screening answers was found'))
    // A missing record must never borrow the saved answer. Now use a
    // second job to check submitted wording and cross-account visibility.
    assert.equal(await p.evaluate(()=>document.querySelector('dialog[open]').textContent.includes('Built a report.')),false)
    await p.close()
    snapshot={revision:snapshot.revision+1,data:saveJob(snapshot.data,{...blankJob(),company:'Other Studio',title:'Reporting analyst',
      url:'https://example.org/jobs/2',reqId:'second'},applicant)}
    const recording=await member(actor)
    await recording.click('Reporting analyst',false)
    await recording.click('External submission')
    await recording.p.type('dialog input[placeholder="Your name or the person who applied"]','Helper')
    const sent=question+'\n'+answer+'\nChecked final figures.'
    await recording.p.type('dialog textarea',sent)
    await recording.p.click('dialog input[type=checkbox]')
    await recording.click('Record external application')
    await recording.p.waitForFunction(()=>!document.querySelector('dialog[open]'))
    await recording.p.close()
    const viewer=await member(applicant,390)
    await bank(viewer)
    await viewer.click('Edit draft')
    await viewer.p.$eval('textarea[rows="7"]',el=>{el.focus();el.select()})
    await viewer.p.keyboard.type('Later change.')
    await viewer.click('Preview change')
    await viewer.click('Save reviewed change')
    await viewer.click('Copy answer')
    assert.equal(snapshot.data.answerBook[0].value,'Later change.')
    await viewer.click('Applications')
    await viewer.click('Submitted archive')
    await viewer.p.type('input[aria-label="Search submitted applications"]','Other Helper')
    await viewer.click('Other Studio')
    await viewer.p.waitForFunction(text=>[...document.querySelectorAll('dialog[open] p')].some(x=>x.textContent===text),{},sent)
    const detail=await viewer.p.$eval('dialog[open]',e=>e.textContent)
    assert.match(detail,/Applied by Helper/)
    assert.ok(detail.includes('Recorded by '+actor))
    assert.ok(!detail.includes('Later change.'))
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})
