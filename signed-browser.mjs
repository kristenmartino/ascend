import fs from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {launchBrowser} from './employer-browser.mjs'
import {sha,openMaterials} from './signed-materials.mjs'
import {PDFDocument} from 'pdf-lib'
const pdf=await PDFDocument.create();pdf.addPage();pdf.addPage()
const bytes=new Uint8Array(115842);bytes.set(await pdf.save());const resumeBase64=Buffer.from(bytes).toString('base64')
const resume={filename:'Fixture.pdf',bytes:bytes.length,sha256:await sha(bytes)}
const posting='https://example.invalid/test',destination=posting+'/apply'
const questions=['Authorized?','Sponsorship?','Describe the rollout','Describe obstacles'].map((prompt,i)=>({prompt,required:true,answer:['Yes','No','A fictional migration','The first delay'][i]}))
const prompts='Questions\n'+questions.map((q,i)=>q.prompt+'\n✱\n'+(i<2?'Yes\nNo\n':'')).join('')+'We may use artificial intelligence for review.'
const draft={employer:'Sample Labs',role:'Implementation Manager',status:'local draft',posting,destination,
  locationSelectionVerified:false,historyVerified:false,approval:false,submission:false,questions,resume,
  contact:{name:'Alex Test',email:'test@example.invalid',phone:'555-0100',location:'Sample City',LinkedIn:'example.invalid'},
  optionalFieldsLeftBlank:['Company','Other','Notes']}
const draftText=JSON.stringify(draft)
const index={kind:'local review only',posting,destination,sourceSHA256:await sha(draftText),visibleTextSHA256:await sha(prompts),
  completeForm:false,approval:false,submission:false,ownerId:null,workspaceJobId:null,savedRevision:null,selectedLocation:null,resume,
  questions:questions.map(({prompt},i)=>({prompt,required:true,index:i,ownerConfirmedHere:false,selection:null,providerControl:null,visibleOptions:i<2?['Yes','No']:[]}))}
const listing={text:draft.role,hostedUrl:posting,applyUrl:destination,categories:{location:'USA'},workplaceType:'remote',salaryRange:{min:29,max:31}}
const indexText=JSON.stringify(index),listingText=JSON.stringify(listing)
const sample={kind:'ascend.private-packet.v1',draft,index,listing,prompts,resumeBase64,draftText,indexText,listingText}
const file=obj=>new File([JSON.stringify(obj)],'sample.json')
const pin=await sha(JSON.stringify(await Promise.all([draftText,indexText,listingText,prompts,bytes].map(sha))))
import {workspace} from './workflow.mjs'
const actor='owner@example.invalid'
const recipient=await sha(JSON.stringify(['recipient.v1',pin,actor]))
const src=fs.readFileSync('signed-materials.mjs','utf8')
const old=src.match(/const pin='(\w+)'/)[1],oldOwner=src.match(/const recipient='(\w+)'/)[1]
await assert.rejects(openMaterials(file(sample)))
const browser=process.env.ASCEND_TEST_CHROME?await (await import('puppeteer-core')).default.launch({
  executablePath:process.env.ASCEND_TEST_CHROME,pipe:true,headless:true,
  args:['--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND']
}):await launchBrowser()
let rows=[],errors=[],writes=0,failNext=false
const origin='https://ascend-test.invalid'
const panel='section[aria-label="Private materials review"]'
async function create(){
  const page=await browser.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror',e=>errors.push(e.message.slice(0,90)))
  await page.setRequestInterception(true)
  page.on('request',async req=>{
    const u=new URL(req.url()),path=u.pathname
    const stop=()=>{errors.push(path.slice(0,60));return req.abort()}
    if(u.origin!==origin)return stop()
    if(path==='/favicon.ico')return req.respond({status:204})
    if(path==='/'||path.startsWith('/_next/static/')){
      const name=path==='/'?'.next/server/pages/index.html':'.next'+path.slice(6)
      const contentType=path==='/'?'text/html; charset=utf-8':path.endsWith('.css')?'text/css':'application/javascript'
      return req.respond({status:200,contentType,body:fs.readFileSync(name,'utf8').replaceAll(old,pin).replaceAll(oldOwner,recipient)})
    }
    const respond=body=>req.respond({status:200,contentType:'application/json',body:JSON.stringify(body)})
    if(path==='/auth/v1/token'){
      const {email}=JSON.parse(req.postData()),id=email===actor?'owner':'other'
      return respond({user:{email,id},access_token:id,expires_at:Math.floor(Date.now()/1000)+3600})
    }
    if(path==='/auth/v1/logout'||path==='/api/study')return respond({})
    if(path==='/rest/v1/pipeline'&&req.method()==='GET')return respond([{data:workspace(),revision:4}])
    if(path==='/rest/v1/planner_days'&&req.method()==='GET')return respond([])
    if(path!=='/rest/v1/career_records')return stop()
    const filters=u.searchParams.getAll('record_key')
    if(filters.includes('not.like.v:materials1:*')&&req.method()==='GET')return respond([])
    if(req.headers().authorization!=='Bearer owner')return stop()
    if(req.method()==='GET')return respond(rows.filter(r=>filters[0]?.includes(r.record_key)))
    if(/example.invalid|Sample Labs|Test|%PDF|fictional migration|Fiction|answer|approval|selections|prompt|Authorized/.test(req.postData().replace(/"ciphertext":"[^"]+"/g,'')))return stop()
    const data=JSON.parse(req.postData())
    if(req.method()==='POST'&&rows.length===0&&data.length===3){
      writes++
      rows=data.map(x=>({...x,owner_id:'owner',revision:1}))
      return respond(rows)
    }
    if(failNext&&req.method()==='PATCH'){failNext=false;return req.respond({status:409})}
    const row=rows.find(r=>filters[0]==='eq.'+r.record_key)
    if(req.method()==='PATCH'&&row&&row===rows[2]&&u.searchParams.get('revision')==='eq.'+row.revision){
      writes++
      Object.assign(row,data);return respond([row])
    }
    return stop()
  })
  await page.goto(origin+'/#review')
  await page.waitForSelector('section[aria-label="Private review import"]')
  return page
}
const sign=async(p,who=actor)=>{
  await p.type('input[name=email]',who)
  await p.type('input[name=password]','fixture')
  await p.click('button[type=submit]')
}
const visible=async(p,s)=>p.waitForFunction((s)=>document.body.innerText.includes(s),{polling:100},s)
const click=(page,sel,i=0)=>page.$$eval(panel+' '+sel,(els,i)=>els[i].click(),i)
const stage=async(p,obj)=>{
  await p.evaluate(obj=>{
    const f=document.querySelector('input[type=file]'),data=new DataTransfer()
    data.items.add(new File([JSON.stringify(obj)],'review.json',{type:'application/json'}))
    f.files=data.files;f.dispatchEvent(new Event('change',{bubbles:true}))
  },obj)
}
const press=async(p,label)=>p.evaluate(label=>{
  const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()===label&&!e.disabled)
  if(!b)throw Error('Missing '+label)
  b.click()
},label)
const openDraft=async p=>{
  await visible(p,'Sample Labs')
  assert.equal(await p.$(panel),null)
  await p.evaluate(()=>[...document.querySelectorAll('button')].find(e=>e.innerText.includes('Sample Labs')).click())
  await p.waitForSelector('dialog[open] '+panel)
}
try{
  const p=await create()
  await p.click('summary')
  await stage(p,{...sample,resumeBase64:'QUJD'})
  await visible(p,'does not match')
  await stage(p,sample)
  await visible(p,'Private review ready for sign-in')
  assert.equal(writes,0)
  await sign(p,'other@example.invalid')
  await visible(p,'belongs to another sign-in')
  assert.equal(writes,0)
  await p.$eval('input[name=email]',e=>e.select())
  await sign(p)
  await openDraft(p)
  await press(p,'Employer questions')
  await p.waitForSelector(panel+' textarea')
  assert.equal(writes,1)
  assert.equal(await p.$$eval(panel+' input:checked',els=>els.length),0)
  for(const width of [390,1280]){
    await p.setViewport({width,height:860})
    assert(await p.$eval(panel,e=>e.scrollWidth<=e.clientWidth+1))
    assert.equal(await p.$$eval('dialog[open]',xs=>xs.length),1)
  }
  console.log('PASS tampered file, staging without transmission, wrong recipient refusal, signed-in import, blank choices, two widths')
  await click(p,'input[type=radio]',0);await click(p,'input[type=radio]',3)
  await p.type(panel+' textarea',' change')
  await press(p,'Save private draft')
  await p.waitForFunction(()=>document.body.innerText.includes('Private revision 2'))
  const value=()=>p.$eval(panel+' textarea',e=>e.value)
  const savedText=await value()
  failNext=true
  await p.type(panel+' textarea',' discard')
  await press(p,'Save private draft')
  await visible(p,'Could not verify the save')
  p.once('dialog',d=>d.accept())
  await click(p,'[role=alert] button')
  await p.waitForFunction(()=>!document.querySelector('dialog [role=alert]')&&!!document.querySelector('dialog textarea:not([readonly])'))
  assert.equal(await value(),savedText)
  console.log('PASS unsuccessful write, discard and same-revision reload restore saved text')
  const stale=await create();await sign(stale);await openDraft(stale);await visible(stale,'Private revision 2')
  await p.bringToFront()
  await press(p,'Review application')
  await visible(p,'Saved privately')
  await click(p,'input[type=checkbox]',0);await click(p,'input[type=checkbox]',1)
  assert(await p.$$eval(panel+' aside button',btns=>btns[1].disabled))
  await p.$eval(panel+' aside a',a=>a.addEventListener('click',e=>e.preventDefault()))
  await click(p,'aside a');await click(p,'input[type=checkbox]',2)
  await click(p,'aside button',1);await visible(p,'Materials approved')
  assert.equal(writes,3)
  await stale.bringToFront()
  await visible(stale,'Materials approved')
  await press(stale,'Employer questions')
  await stale.waitForSelector(panel+' textarea')
  assert.equal(await stale.$eval(panel+' textarea',e=>e.readOnly),true)
  assert.equal(writes,3)
  const other=await create();await sign(other,'other@example.invalid');await other.waitForSelector('nav')
  assert.equal(await other.$(panel),null)
  await p.bringToFront()
  await p.click('button[aria-label="Close dialog"]')
  await p.click('button[aria-label="Lock workspace"]');await visible(p,'Welcome back')
  assert.equal(await p.$(panel),null)
  await sign(p);await openDraft(p);await visible(p,'Materials approved');await press(p,'Employer questions');await p.waitForSelector(panel+' textarea')
  assert((await p.$eval(panel+' textarea',e=>e.value)).includes('change'))
  await press(p,'Materials');await p.waitForSelector(panel+' aside button');await click(p,'aside button')
  await visible(p,'Private revision 4')
  assert.equal(writes,4)
  console.log('PASS save, exact review conditions, protected approval, stale tab, second member, lock, reopen, clear')
  rows[0].payload=rows[1].payload
  const broken=await create();await sign(broken);await visible(broken,'Reopen private draft');await press(broken,'Reopen private draft');await visible(broken,'Could not open your private materials')
  assert.equal(await broken.$(panel+' textarea'),null)
  assert.deepEqual(errors,[])
  console.log('PASS altered encrypted record rejected. Four private writes. Zero shared writes, applications or external traffic.')
}catch(e){
  console.log(errors)
  for(const page of await browser.pages())console.log((await page.evaluate(()=>document.body?.innerText||'')).slice(0,1400))
  throw e
}finally{await browser.close()}
