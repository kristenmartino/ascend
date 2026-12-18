// Explicit post-build check. Run on Chrome for Testing with the synthetic config in README.md.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp,mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {unzipSync} from 'fflate'
import puppeteer from 'puppeteer-core'
import {workspace} from '../workflow.mjs'
import {readVisible} from './reader/visible.mjs'

const origin='https://ascend-test.invalid',email='applicant@example.test'
const host='fictional.wd5.myworkdayjobs.com',site='Careers',home='https://'+host+'/'+site+'/userHome'
const specific=home+'?Job_Application_ID=JA123&sig=PRIVATE-fixture'
const portalHtml='<header>'+email+'</header><h1>My Applications</h1>'+
  '<table><tr><th>Job Title</th><th>Requisition ID</th><th>Application Status</th></tr>'+
  '<tr><td>Operations Analyst</td><td>R123</td><td>In Review</td></tr>'+
  '<tr hidden><td>Other</td><td>R123</td><td>Closed</td></tr>'+
  '<tr><td>Other</td><td>R456</td><td>Interview</td></tr></table>'+
  '<h2>Tasks</h2><table><tr><th>Requisition ID</th><th>Task</th><th>Due Date</th></tr>'+
  '<tr><td>R123</td><td>Complete assessment</td><td>2026-12-23</td></tr></table>'
const cignaHtml='<header>The Cigna Group Careers <button>'+email+'</button></header>'+
  '<h3>My Tasks</h3><p>You have no tasks.</p><h3>My Applications</h3>'+
  '<table><tr><th>Job Title</th><th>Job Req</th><th>My Application Status</th><th>Date Submitted</th><th>Action</th></tr>'+
  '<tr><th scope="row">Test Analyst</th><td>R123</td><td>Application Received</td><td>December 10, 2026</td>'+
  '<td><button aria-label="Related Actions"></button></td></tr></table>'
const history={owner_id:'fictional-owner',record_key:'h:mock',revision:1,payload:JSON.stringify({
  title:'Operations Analyst',company:'Fictional',applied:'2026-12-02',source:'RocketJob',portal:'Submitted',
  ref:'JA123',url:'https://'+host+'/Careers/job/Test/R123',outcome:'Not assessed'
})}
const screen=async(page,name)=>{
  if (process.env.ASCEND_WORKDAY_SHOTS) {
    await mkdir(process.env.ASCEND_WORKDAY_SHOTS,{recursive:true})
    await page.screenshot({path:resolve(process.env.ASCEND_WORKDAY_SHOTS,name+'.png')})
  }
}

async function reader(browser,html,shared=false) {
  const readerHost=shared?'wd5.myworkdaysite.com':host
  const readerSite=shared?'recruiting/fictional/External':site
  const address=shared?'https://'+readerHost+'/en-US/'+readerSite+'/userHome':specific
  const p=await browser.newPage()
  await p.setRequestInterception(true)
  p.on('request',req=>req.url()===address ? req.respond({status:200,contentType:'text/html',body:html}) : req.abort())
  await p.goto(address)
  const read=()=>p.evaluate(readVisible,readerHost,readerSite,'R123')
  assert.doesNotMatch((await read()).table,/R456|Closed|PRIVATE/)
  await p.evaluate(()=>document.body.setAttribute('aria-busy','true'))
  assert.equal(await read(),null)
  await p.evaluate(()=>document.body.removeAttribute('aria-busy'))
  const ext=[...(await browser.extensions()).values()].find(e=>e.name==='Ascend Workday Reader')
  assert.ok(ext?.enabled)
  await p.bringToFront()
  await ext.triggerAction(p)
  const target=await browser.waitForTarget(t=>t.url().endsWith('/popup.html'),{timeout:5000})
  const popup=await target.asPage()
  popup.setDefaultTimeout(5000)
  await popup.waitForSelector('#req')
  await popup.type('#req','R123')
  await popup.click('#read')
  await popup.waitForFunction(()=>document.querySelector('#notice').textContent.length)
  const text=await popup.$eval('#output',x=>x.value)
  assert.ok(text,await popup.$eval('#notice',el=>el.textContent))
  assert.doesNotMatch(text,/PRIVATE|JA123|R456|Closed/)
  await popup.close()
  await p.close()
  return text
}

test('the packaged reader and submitted archive save only a reviewed private status', {timeout:65000},async()=>{
  const dir=await mkdtemp(resolve(tmpdir(),'ascend-reader-'))
  const archive=unzipSync(await readFile('public/ascend-workday-reader.zip'))
  for (const name of ['manifest.json','parse.mjs','visible.mjs','popup.html','popup.mjs']) {
    assert.deepEqual(Buffer.from(archive[name]),await readFile('workday/reader/'+name))
    await writeFile(resolve(dir,name),archive[name])
  }
  const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,headless:true,pipe:true,args:['--enable-unsafe-extension-debugging'],enableExtensions:[dir]})
  try {
    const cigna=JSON.parse(await reader(browser,cignaHtml))
    assert.deepEqual(cigna.statuses,['Application Received'])
    assert.equal(cigna.tasksVerified,true)
    assert.deepEqual(cigna.tasks,[])
    const shared=JSON.parse(await reader(browser,portalHtml,true))
    assert.equal(shared.host,'wd5.myworkdaysite.com')
    assert.equal(shared.site,'recruiting/fictional/External')
    assert.deepEqual(shared.statuses,['In Review'])
    const packet=await reader(browser,portalHtml)
    assert.equal(JSON.parse(packet).tasks.length,1)
    const p=await browser.newPage()
    p.setDefaultTimeout(6000)
    const errors=[],writes=[]
    let stored=null, conflict=false
    const data=workspace(),original=structuredClone(data)
    p.on('pageerror',e=>errors.push(e.message))
    await p.evaluateOnNewDocument(()=>{
      window.open=(url,target,features)=>{window.lastOpen={url,target,features};return null}
    })
    await p.setRequestInterception(true)
    p.on('request',async req=>{
      const u=new URL(req.url()),path=u.pathname
      if(u.protocol==='data:')return req.continue()
      if(u.origin!==origin){errors.push('Unexpected origin');return req.abort()}
      if(path==='/'||path.startsWith('/_next/static/')){
        const file=path==='/'?'.next/server/pages/index.html':'.next'+path.slice(6)
        return req.respond({status:200,contentType:path==='/'?'text/html':path.endsWith('.css')?'text/css':'application/javascript',body:await readFile(file)})
      }
      const json=(body,status=200)=>req.respond({status,contentType:'application/json',body:JSON.stringify(body)})
      if(path==='/auth/v1/token')return json({access_token:'mock',expires_at:2100000000,user:{email,id:history.owner_id}})
      if(path==='/rest/v1/pipeline' && req.method()==='GET')return json([{data,revision:1}])
      if(path==='/rest/v1/career_records'){
        if(req.method()==='GET')return json([history,...(stored?[stored]:[])])
        if(conflict)return json([],409)
        const raw=req.postData()
        if(/PRIVATE|JA123&|https?:|Job_Application_ID|My Applications|password/i.test(raw))errors.push('Transient data escaped')
        writes.push(raw)
        const body=JSON.parse(raw)
        if(req.method()==='POST'&&!stored&&body.length===1&&body[0].record_key==='v:workday1:h:mock'){
          stored={...body[0],owner_id:history.owner_id,revision:1}
          return json([stored])
        }
        if(req.method()==='PATCH'&&stored&&u.searchParams.get('owner_id')==='eq.'+history.owner_id&&
          u.searchParams.get('record_key')==='eq.'+stored.record_key&&u.searchParams.get('revision')==='eq.'+stored.revision){
          stored={...stored,...body}
          return json([stored])
        }
      }
      if(req.method()!=='GET'||path.startsWith('/api/'))errors.push(req.method()+' '+path)
      return json([])
    })
    const click=async name=>{
      const element=await p.waitForFunction(label=>[...document.querySelectorAll('button')].find(b=>
        b.getClientRects().length&&!b.disabled&&b.textContent.trim()===label),{},name)
      await element.evaluate(b=>b.click())
    }
    const fill=async (name,value)=>p.$eval('[name="'+name+'"]',(el,v)=>{
      el.focus()
      el.value=v
      el.dispatchEvent(new Event('input',{bubbles:true}))
    },value)
    const see=text=>p.waitForFunction(t=>document.querySelector('dialog[open]')?.innerText.includes(t),{},text)
    const start=async()=>{
      await p.goto(origin,{waitUntil:'networkidle0'})
      await p.type('input[name=email]',email)
      await p.type('input[name=password]','mock')
      await click('Sign in')
      await click('Applications')
      await click('Submitted archive')
      await click('Fictional')
    }
    const check=async text=>{
      await click('Check status')
      await fill('workdayText',text)
      await p.click('[name=workdayConfirmed]')
      await click('Review status')
    }
    await p.setViewport({width:1280,height:900})
    await start()
    await click('Connect Workday')
    await p.waitForFunction(()=>document.activeElement?.tagName==='H3')
    for(const key of ['Tab','Shift+Tab']){
      if(key==='Shift+Tab')await p.keyboard.down('Shift')
      for(let n=0;n<11;n++){
        await p.keyboard.press('Tab')
        assert.ok(await p.evaluate(()=>document.hasFocus()&&!!document.activeElement.closest('dialog[open]')))
      }
      if(key==='Shift+Tab')await p.keyboard.up('Shift')
    }
    const keyboardCancel=async label=>{
      await p.evaluate(()=>[...document.querySelectorAll('dialog button')].find(el=>el.textContent==='Cancel').focus())
      await p.keyboard.press('Enter')
      await p.waitForSelector('dialog button')
      await p.waitForFunction(name=>document.activeElement?.textContent===name,{timeout:2000},label)
    }
    await keyboardCancel('Connect Workday')
    assert.equal(writes.length,0)
    await p.keyboard.press('Enter')
    await p.waitForSelector('[name=workdayLink]')
    await fill('workdayLink',specific)
    await fill('workdayEmail',email)
    await fill('workdayRequisition','R123')
    await p.click('[name=workdayReceipt]')
    await click('Open Candidate Home')
    await see('Portal match unverified')
    assert.deepEqual(await p.evaluate(()=>window.lastOpen),{url:specific,target:'_blank',features:'noopener,noreferrer'})
    await check(packet)
    await see('Review before saving')
    assert.equal(writes.length,1)
    await click('Save check')
    await see('Check saved privately.')
    await see('Complete assessment')
    assert.equal(writes.length,2)
    await start()
    await see('In Review')
    for(const [width,height,name] of [[1280,900,'desktop'],[390,844,'mobile']]){
      await p.setViewport({width,height})
      assert.ok(await p.$eval('dialog[open]',d=>d.clientWidth>=d.scrollWidth-1))
      await screen(p,name)
    }
    await click('Sign-in expired')
    await see('Needs refresh')
    await see('In Review')
    const plain='Fictional\n'+email+'\nMy Applications\nRequisition ID\tStatus\nR123\tInterview\nNo tasks'
    await check(plain.replace(email,'other@example.test'))
    await see('original application email')
    await keyboardCancel('Check status')
    await click('Use confirmation link')
    await keyboardCancel('Use confirmation link')
    await check(plain)
    await see('Review before saving')
    await click('Save check')
    await see('Check saved privately.')
    assert.deepEqual(JSON.parse(stored.payload).history.map(x=>x.status),['In Review','Interview'])
    assert.deepEqual(JSON.parse(stored.payload).tasks,[])
    conflict=true
    await check(plain.replace('Interview','Closed'))
    await click('Save check')
    await see('Could not verify the private save')
    assert.equal(JSON.parse(stored.payload).status,'Interview')
    assert.equal(writes.length,4)
    assert.deepEqual(data,original)
    assert.deepEqual(errors,[])
  } finally {await browser.close()}
})
