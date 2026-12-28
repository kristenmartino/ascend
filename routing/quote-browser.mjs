// Run on a hosted build compiled only with the fictional Supabase URL.
// Every request is intercepted. There is no real provider, account or payment.
import {createHash} from 'node:crypto'
import {pin} from '../signed-materials.mjs'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {launchBrowser} from '../employer-browser.mjs'
import {workspace,blankJob,saveJob,today} from '../workflow.mjs'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'
import {submissionHold,workspacePaused} from '../submission-pause.mjs'

const origin='https://ascend-test.invalid',actor='mock',email='fixture@example.org'
// Only the intercepted fixture assets use the synthetic applicant identity.
const applicant=process.env.ASCEND_AUTO_FIXTURE==='1'
const automatic=applicant||process.env.ASCEND_MEMBER_AUTO_FIXTURE==='1'
const match=createHash('sha256').update(JSON.stringify(['recipient.v1',pin,email])).digest('hex')
const original=(await readFile('signed-materials.mjs','utf8')).match(/const recipient='([0-9a-f]{64})'/)[1]
const overlap=process.env.ASCEND_OVERLAP_FIXTURE==='1'
const recheck=overlap||process.env.ASCEND_RECHECK_FIXTURE==='1'
const reason='The posting does not establish both workflows.'
const revisedLetter='Dear team,\nI built internal reports.\n[NAME]'
let firstReview
const direct=process.env.ASCEND_DIRECT_FIXTURE==='1'
const oversized=process.env.ASCEND_OVERSIZE_FIXTURE==='1'
const audit=oversized||process.env.ASCEND_AUDIT_FIXTURE==='1'
const letters=process.env.ASCEND_LETTER_FIXTURE==='1'
const hybrid=process.env.ASCEND_HYBRID_FIXTURE==='1'
const example='Built Orbit, an independent AI assistant for sales reporting.'
const comparison=process.env.ASCEND_COMPARE_FIXTURE==='1'
const link='https://job-boards.greenhouse.io/sample/jobs/123456'
const profile=structuredClone(sampleProfile)
if(comparison)profile.items.push(...['planning','returns'].map(id=>({...profile.items[0],variant:id+'-v1',id,text:'Reviewed weekly '+id+'.'})))
if(hybrid){
 profile.jobs.push({id:'EMP-INDEPENDENT',name:'Independent projects',title:'Developer',start:'2026'})
 profile.items.push({id:'orbit',variant:'orb1',job:'EMP-INDEPENDENT',text:example,topics:['AI'],limits:['Fictional data only.']})
 profile.library={owner:profile.name,styles:['concise'],stars:[],projects:[{id:'pr2',name:'PrivateOrbit',summary:'AI research experiment',tags:['AI'],ids:[],status:'Unverified'}]}
}
const data=saveJob(workspace(),{...blankJob(),...sampleJobs[0],...(letters?{coverLetter:'This current draft is a fictional example saved from a different screen.'}:{}),...(hybrid?{resume:profile.contact+'\nEXPERIENCE\n• '+profile.items[0].text+'\nEDUCATION\nDegree'}:{}),postingInfo:{kind:'edited'}},email,'save')
data.dailyBatch={ids:[data.jobs[0].id],date:today()}
assert(submissionHold&&workspacePaused(data))
const browser=await launchBrowser()
try{
 const p=await browser.newPage()
 await p.setViewport({width:1220,height:900})
 p.setDefaultTimeout(6000)
 let savedProfile={owner_id:actor,revision:1,payload:JSON.stringify(profile)}
 const quotes=[],sends=[],errors=[]
 let seen=2,deviceOnly=false
 await p.setRequestInterception(true)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('request',async req=>{
  const {pathname:path,origin:site}=new URL(req.url())
  if(req.url().startsWith('data:image/svg+xml;base64,')&&req.resourceType()==='image')return req.abort()
  const deny=()=>{errors.push(path);return req.abort()}
  if(site!==origin)return deny()
  if(req.method()==='GET'&&(path==='/'||path.startsWith('/_next/static/'))){
   const file=path==='/'?'.next/server/pages/index.html':'.next'+path.slice(6)
   const contentType=path==='/'?'text/html; charset=utf-8':path.endsWith('.css')?'text/css':'application/javascript'
   let body=await readFile(file)
   if(applicant&&path.endsWith('.js'))body=Buffer.from(body.toString().replaceAll(original,match))
   return req.respond({status:200,contentType,body})
  }
  const json=body=>req.respond({status:200,contentType:'application/json',body:JSON.stringify(body)})
  if(path==='/api/posting'&&JSON.parse(req.postData()).kind==='employer'){
    assert.deepEqual(JSON.parse(req.postData()),{kind:'employer',company:'Sample Markets',url:''})
    const {note}=await import('../quality/letter-browser.mjs')
    return json(letters?[{url:'https://samplemarkets.invalid/products',blocks:[note],checkedOn:new Date().toISOString().slice(0,10)}]:[])
  }
  if(comparison&&path==='/api/posting'){
    assert.deepEqual(JSON.parse(req.postData()),{url:link})
    return json({...sampleJobs[0],url:link,description:sampleJobs[0].description.repeat(3),checkedAt:new Date().toISOString()})
  }
  if(letters&&path==='/api/posting'){
    const {url,note}=await import('../quality/letter-browser.mjs')
    assert.deepEqual(JSON.parse(req.postData()),{kind:'company-page',url})
    return json({blocks:[note],checkedOn:'2025-05-02'})
  }
  if(path==='/auth/v1/token')return json({access_token:'mock',expires_at:2100000000,user:{email,id:actor}})
  if(path==='/rest/v1/rpc/shared_review_role')return json('member')
  if(path==='/api/draft'&&req.method()==='POST'){
   const b=JSON.parse(req.postData())
   const spending={spent:sends.length?'300000000':'299999999',seen,unverified:'1000000'}
   if(b.action==='status'){
    assert.equal(b.automatic,applicant&&!deviceOnly?true:undefined)
    return json({spending,automatic:automatic&&(!applicant||!deviceOnly)})
   }
   if(b.action==='ack'){
    assert.equal(b.step,3)
    seen=b.step
    return json({spending:{...spending,seen}})
   }
   if(b.action==='quote'){
    assert.equal(b.automatic,automatic?true:undefined)
    const n=quotes.push(b)
    return json({ticket:{...b,id:'test'+n,actor,expires:Date.now()+(n===2?850:120000)},spending})
   }
   if(b.action==='dispatch'){
    assert.equal(b.automatic,automatic?true:undefined)
    sends.push([b.ticket.id,b.packet.persona,b.consent])
    spending.spent=String(299999999+sends.length)
    if(comparison){
     const {persona,input}=b.packet
     assert.equal(input.version,'coordinated-v1')
     assert.doesNotMatch(JSON.stringify(input),/alex@example/)
     const fixture=await import('../quality/comparison-browser.mjs')
     return json({id:b.ticket.id,charge:1,spending,value:fixture.respond(persona,input)})
    }
    if(hybrid){
     assert.equal(b.packet.task,'application')
     assert.match(JSON.stringify(b.packet),/Built Orbit/)
     assert.doesNotMatch(JSON.stringify(b.packet),/PrivateOrbit|alex@example/)
     return json({id:b.ticket.id,charge:1,spending,value:JSON.stringify({feedback:'Mock career review',changes:[]})})
    }
    if(recheck&&b.packet.persona==='correction'){
     const [passage]=b.packet.input.passages
     if(overlap){
       assert.match(passage.checks[0],/repeats 12/)
       assert.match(passage.guidance,/decision/)
       assert.equal(passage.sources[0].firstPerson,undefined)
     }else assert.deepEqual(passage.checks,[reason])
     assert.deepEqual(passage.sources.map(s=>s.id),['report'])
     return json({id:b.ticket.id,charge:1,spending,value:JSON.stringify([{part:'letter',text:revisedLetter}])})
    }
    if(audit&&b.packet.persona==='audit'){
     const {reviewId,passages}=b.packet.input
     const veto=recheck&&!overlap&&!firstReview
     if(recheck&&!firstReview){
       firstReview=reviewId
       assert.match(passages[0].text,overlap?/weekly targets/:/both workflows/)
     }else if(recheck){
       assert.notEqual(reviewId,firstReview)
       assert.equal(passages[0].text,revisedLetter)
       assert.doesNotMatch(JSON.stringify(b.packet.input),/both workflows/)
     }
     assert.equal(passages.length,1)
     assert.equal(passages[0].records[0].id,'report')
     assert.equal(b.ticket.model,'gpt-6.3-astra')
     return json({id:b.ticket.id,charge:1,spending,value:JSON.stringify({rows:[
       {reviewId,part:'letter',reason:veto?reason:'Checked the example.',supported:!veto,complete:true,references:{P1E1:true}}
     ]})})
    }
    if(!audit&&automatic&&b.packet.persona==='revision'){
     // A metered failure must stop the workflow without another paid call.
     return req.respond({status:422,contentType:'application/json',body:JSON.stringify({
      id:b.ticket.id,charge:1,settled:true,discard:'output-limit',spending})})
    }
    if(audit&&b.packet.persona==='critic'){
      return json({id:b.ticket.id,charge:1,spending,value:oversized?'検'.repeat(18000):'Check support. '.repeat(1600)})
    }
    if(audit&&b.packet.persona==='revision'){
      assert.equal(b.packet.input.feedback,'Check support. '.repeat(1600))
      assert.ok(b.ticket.reserve>(32000+1024)*80+4096*400)
    }
    const draft={resume:'[CONTACT]\n• '+sampleProfile.items[0].text,coverLetter:overlap?'Dear team,\nI built '+sampleProfile.items[0].text.slice(6)+'\n[NAME]':recheck?revisedLetter.replace('[NAME]','Your team is improving both workflows.\n[NAME]'):revisedLetter,answers:[],
      notes:{letterIds:['report'],answerIds:[],gaps:[]}}
    return json({id:b.ticket.id,charge:1,spending,value:['writer','revision'].includes(b.packet.persona)?JSON.stringify(draft):'Keep the internal scope.'})
   }
  }
  if(path==='/rest/v1/career_profiles'){
    if(req.method()==='PATCH'&&new URL(req.url()).searchParams.get('revision')==='eq.'+savedProfile.revision){
      savedProfile={...savedProfile,...JSON.parse(req.postData())}
    }else if(req.method()!=='GET')return deny()
    return json([savedProfile])
  }
  if(req.method()!=='GET')return deny()
  if(path==='/rest/v1/pipeline')return json([{data,revision:0}])
  if(path==='/api/study')return json({})
  if(path==='/favicon.ico'||path.startsWith('/rest/v1/'))return json([])
  return deny()
 })
 // The entire hosted path must work without an installed device model.
 await p.evaluateOnNewDocument(()=>Object.defineProperty(window,'LanguageModel',{value:undefined}))
 const click=async(name,scope='body')=>{
  const el=await p.waitForFunction((n,s)=>[...document.querySelectorAll(s+' :is(button,summary)')].find(e=>
    e.getClientRects().length&&!e.disabled&&e.textContent.trim().startsWith(n)),{},name,scope)
  // The standard browser fixture dispatches a DOM click on the
  // selected control. No live browser or account is used here.
  await el.evaluate(e=>e.click())
 }
 await p.goto(origin)
 await p.type('input[name=email]',email)
 await p.type('input[name=password]','fixture')
 await click('Sign in')
 await click('Daily applications')
 if(!automatic){
  await p.waitForFunction(()=>document.querySelector('[aria-label="Drafting provider"]')?.innerText.includes('Next alert at $30'))
  assert.ok(await p.$('[aria-label="Drafting provider"] button[aria-pressed=false]'))
  await click('Enable hosted drafting')
 }
 await p.waitForSelector('[aria-label="Drafting provider"] button[aria-pressed=true]')
 if(automatic)assert.match(await p.$eval('[aria-label="Drafting provider"]',el=>el.innerText),/Hosted AI is automatic/)
 if(letters){
  await p.click('button[aria-label="Career profile"]')
  await click('Foundational cover letters','dialog')
  await p.waitForSelector('dialog textarea[maxlength="800"]',{visible:true})
  await click('Close','dialog')
 }
 if(comparison){
  await click('Review')
  await click('Compare tailored drafts')
  await p.type('details[open] textarea',link)
  await click('Generate paid previews')
  await p.waitForFunction(()=>document.body.innerText.includes('Preview finished')).catch(async e=>{console.error(errors,sends,await p.evaluate(()=>document.body.innerText.slice(0,1700)));throw e})
  await click('Copy comparison data')
  const rows=await p.$eval('details[open] textarea[readonly]',e=>JSON.parse(e.value))
  assert.equal(rows.length,1)
  assert.ok(rows[0].draft?.coverLetter.includes('Sample Markets')&&rows[0].draft.resume.includes('ALEX TAYLOR'))
  assert.deepEqual(sends.map(r=>r[1]),['writer','critic','revision','audit'])
  assert.equal(quotes.length,4)
  assert.deepEqual(errors,[])
  console.log('Comparison preview completed four intercepted stages, local contact assembly and zero application writes.')
 }else{
 await click('Edit Draft','article')
 await click('Tailor','dialog')
 await p.waitForFunction(()=>document.querySelector('[aria-label="Application tailoring"]')?.innerText.includes('approved examples'))
 assert.doesNotMatch(await p.$eval('[aria-label="Application tailoring"]',e=>e.innerText),/Add career profile/)
 if(letters){
  const {checkLetters}=await import('../quality/letter-browser.mjs')
  await checkLetters(p,click,()=>JSON.parse(savedProfile.payload))
  assert.equal(sends.length,0)
 }else if(hybrid){
  await click('Career library','dialog')
  await click('Star this résumé','dialog')
  await p.waitForFunction(()=>document.querySelector('dialog').innerText.includes('1 starred'))
  assert.equal(JSON.parse(savedProfile.payload).library.stars.length,1)
  assert.equal(JSON.parse(savedProfile.payload).references,undefined)
  if(process.env.ASCEND_FOUNDATIONS_FIXTURE==='1'){
    const {foundationBrowser}=await import('./foundation-browser.mjs')
    await foundationBrowser(p,click,profile,()=>JSON.parse(savedProfile.payload))
    assert.equal(sends.length,0)
  }
  await click('Materials','dialog')
  await click('Chat about this application','dialog')
  const send=async request=>{
    const selector='dialog textarea[aria-label="Application message"]'
    await p.$eval(selector,(el,value)=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,value)
      el.dispatchEvent(new Event('input',{bubbles:true}))
    },request)
    assert.equal(await p.$eval(selector,e=>e.value),request)
    await click('Ask about application','dialog')
  }
  await send('Revise my résumé with my Orbit project')
  const preview='dialog[aria-labelledby="draft-consent"][open]'
  if(automatic){
   await p.waitForFunction(()=>document.querySelector('dialog').innerText.includes('Mock career review'))
   assert.equal(await p.$(preview),null)
  }else{
  await p.waitForSelector(preview)
  const wire=await p.$eval(preview+' pre',e=>e.textContent)
  assert.match(wire,/Built Orbit/)
  assert.match(wire,/Fictional data only/)
  assert.doesNotMatch(wire,/PrivateOrbit|alex@example/)
  await click('Cancel',preview)
  await p.waitForSelector(preview,{hidden:true})
  }
  await p.waitForFunction(()=>!document.querySelector('dialog textarea[aria-label="Application message"]').disabled)
  await send('Add all relevant AI projects to my resume')
  await click('Insert selected projects (1)','dialog')
  const after=await p.$eval('dialog textarea[aria-label="Résumé"]',e=>e.value)
  assert.ok(after.includes('SELECTED INDEPENDENT PROJECTS')&&after.includes(example))
  assert.doesNotMatch(after,/PrivateOrbit/)
  assert.equal(sends.length,automatic?1:0)
  assert.equal(quotes.length,1)
  assert.deepEqual(errors,[])
  console.log('Starred the draft, verified the career preview, and inserted one approved project. No live calls.')
 }else{
 await click('Plan the full application')
 if(direct)assert.ok(automatic&&audit)
 if(!automatic)assert.equal(await p.$eval('dialog[open]',el=>el.textContent.includes('Start hosted review')),false)
 if(!direct)await click('Preview package')
 assert.equal(sends.length,0)
 assert.equal(quotes.length,0)
 const modal='dialog[aria-labelledby="draft-consent"][open]'
 await click(direct?'Start hosted review':'Review with automatic')
 if(oversized){
  await p.waitForFunction(()=>document.querySelector('dialog[open]')?.innerText.includes('Nothing was sent for this step.'))
  assert.match(await p.$eval('dialog[open]',e=>e.innerText),/Revising the package stopped.*allows 40000/)
  assert.deepEqual(sends.map(x=>x[1]),['writer','critic'])
  assert.equal(quotes.length,2)
  assert.equal(await p.$(modal),null)
  console.log('Oversize is identified at revision before a quote. No retry or audit call.')
 }else if(audit){
  assert.ok(automatic)
  await p.waitForFunction(()=>document.querySelector('dialog[open]')?.textContent.includes('Final factual review · Astra Medium'))
  assert.equal(await p.$(modal),null)
  const expected=['writer','critic','revision','audit']
  if(recheck){
    expected.push('correction','audit')
    if(overlap)assert.match(await p.$eval('dialog[open]',e=>e.innerText),/Rewrote repeated résumé wording/)
    assert.match(await p.$eval('dialog[open]',e=>e.innerText),/repeated the full factual review · letter/)
  }
  assert.deepEqual(sends.map(x=>x.slice(1)),expected.map(stage=>[stage,undefined]))
  assert.equal(quotes.length,expected.length)
  assert.deepEqual(errors,[])
  if(direct)console.log('Single hosted start with no preliminary local draft.')
  if(recheck)console.log('Fresh factual check passed after a scoped correction. Six automatic stages and zero application writes.')
  else console.log('Four automatic stages including a revision above 32,000 bytes and the hosted audit. No browser model, Send once or application writes.')
 }else if(automatic){
  await p.waitForFunction(()=>document.querySelector('[aria-label="Drafting provider"]')?.innerText.includes('output limit'))
  assert.equal(await p.$(modal),null)
  assert.deepEqual(sends,[['test1','writer',undefined],['test2','critic',undefined],['test3','revision',undefined]])
  assert.equal(quotes.length,3)
  const banner='dialog[open] [role=alert]'
  assert.match(await p.$eval(banner,e=>e.innerText),/spending reached \$30/)
  assert.equal(seen,2)
  async function signBackIn(){
   await p.goto('about:blank')
   await p.goto(origin,{waitUntil:'networkidle0'})
   for(const [field,value] of [['email',email],['password','fixture']]){
    const selector='input[name='+field+']'
    await p.$eval(selector,(el,text)=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,text)
      el.dispatchEvent(new Event('input',{bubbles:true}))
    },value)
    assert.equal(await p.$eval(selector,e=>e.value),value)
   }
   await click('Sign in')
  }
  await signBackIn()
  await p.waitForSelector('[aria-label="Drafting provider"] button[aria-pressed=true]')
  const bar='[aria-label="Drafting provider"]'
  assert.match(await p.$eval(bar,e=>e.innerText),/spending reached \$30/)
  await click('Use on-device AI')
  await p.waitForSelector(bar+' button[aria-pressed=false]')
  deviceOnly=true
  await signBackIn()
  await p.waitForSelector(bar+' [role=alert]',{visible:true})
  assert.ok(await p.$(bar+' button[aria-pressed=false]'))
  assert.match(await p.$eval(bar,e=>e.innerText),/spending reached \$30/)
  await click('Dismiss $30 alert',bar)
  await p.waitForSelector(bar+' [role=alert]',{hidden:true})
  assert.equal(quotes.length,3)
  assert.equal(sends.length,3)
  assert.equal(seen,3)
  deviceOnly=false
  await click('Enable hosted drafting',bar)
  await p.waitForSelector(bar+' button[aria-pressed=true]')
  assert.match(await p.$eval(bar,e=>e.innerText),/Hosted AI is automatic/)
  assert.equal(sends.length,3)
  console.log(applicant?'Applicant':'Additional member','started a package with three automatic calls. No approval or retry. Alert visible in editor, on next login and after signing in with hosted AI off. Dismissal and local switch incurred no calls.')
 }else{
  await p.waitForSelector(modal)
  assert.match(await p.$eval(modal,e=>e.innerText),/Next alert at \$30/)
  await click('Send once',modal)
  await p.waitForFunction(s=>document.querySelector(s)?.innerText.includes('package critic'),{},modal)
  const banner=modal+' [role=alert]'
  assert.match(await p.$eval(banner,e=>e.innerText),/spending reached \$30/)
  await click('Dismiss $30 alert',modal)
  await p.waitForSelector(banner,{hidden:true})
  assert.equal(sends.length,1)
  const wire=()=>p.$eval(modal+' pre',e=>e.textContent)
  const before=await wire()
  assert.equal(JSON.parse(before).reasoning.effort,'medium')
  assert.equal(JSON.parse(before).model,'gpt-6.3-astra')
  assert.ok(JSON.parse(before).max_output_tokens>4096)
  assert.match(await p.$eval(modal,e=>e.innerText),/medium · package critic/)
  await p.waitForFunction(s=>document.querySelector(s)?.innerText.includes('Refresh quote'),{},modal)
  assert.equal(quotes.length,2)
  assert.equal(sends.length,1)
  assert.equal(await p.$eval(modal,e=>e.innerText.includes('Send once')),false)
  await click('Refresh quote',modal)
  await p.waitForFunction(s=>document.querySelector(s)?.innerText.includes('Send once'),{},modal)
  assert.equal(await wire(),before)
  assert.deepEqual(quotes[1],quotes[2])
  assert.equal(await p.$(banner),null)
  assert.equal(sends.length,1)
  await click('Send once',modal)
  await p.waitForFunction(s=>document.querySelector(s)?.innerText.includes('package revision'),{},modal)
  await click('Cancel',modal)
  await p.waitForSelector(modal,{hidden:true})
  assert.deepEqual(sends,[['test1','writer','send-once'],['test3','critic','send-once']])
  assert.equal(quotes.length,4)
  assert.equal(seen,3)
  console.log('Other member kept manual review. Expired quote required explicit refresh. Revision cancelled.')
 }
 }
 }
 assert.deepEqual(errors,[])
}finally{await browser.close()}
