// Network-isolated smoke test; build against a synthetic workspace URL.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {launchBrowser} from './employer-browser.mjs'
import {workspace,blankJob,saveJob,today} from './workflow.mjs'

test('record a completed external application and never send it',{skip:process.env.ASCEND_REVIEW_TEST!=='1'},async()=>{
  const origin='https://ascend-test.invalid',actor='recorder@example.org'
  const data=saveJob(workspace(),{...blankJob(),company:'Example Studio',title:'External analyst',url:'https://example.org/jobs/1'},actor)
  let snapshot={data,revision:0}
  const errors=[]
  const browser=await launchBrowser()
  try{
    const p=await browser.newPage()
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
      if(path==='/auth/v1/token')return json({access_token:'mock',expires_at:2100000000,user:{email:actor,id:'mock'}})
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
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})
