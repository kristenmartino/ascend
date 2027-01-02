import {test} from 'node:test'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import {workdayDraft} from '../adapters/workday-draft.mjs'
import {signedPage,navigation,instructionText,nextAssessment} from '../adapters/workday-controls.mjs'
import {prepareSession} from './prepare-session.mjs'

const portal='https://example.wd99.myworkdayjobs.com',home=portal+'/en-US/Jobs'
const scope={home,portal,tenant:'Jobs',mode:'login',purpose:'draft',approved:true,posting:home+'/job/Remote/Example_Ab-45',reqId:'Ab-45',expires:Date.now()+120000,
 title:'Analyst',mailbox:'user@example.invalid',delivery:false,instructions:true}
const record=portal+'/wday/calypso/cxs/jobapplication/example/jobapplication/'+'a'.repeat(32)
const endpoint=record+'/inlineassessment'
test('one native initialization only after a verified record, no later writes',()=>{
 const f=workdayDraft(scope)
 assert(!f.takeInstructions(endpoint,'POST'))
 f.edit(false)
 assert(!f.takeInstructions(endpoint,'POST'))
 assert(f.permits(record+'/address','PUT'))
 for(const path of [endpoint+'?start=true',endpoint+'/start',endpoint.replace('a'.repeat(32),'b'.repeat(32)),endpoint.replace('example.','else.')])
   assert(!f.takeInstructions(path,'POST'))
 for(const action of ['start','answers','response','submit','finalize']){
  assert(!f.takeInstructions(endpoint+'/'+action,'POST'))
  assert(!f.takeInstructions(endpoint+'?action='+action,'POST'))
 }
 assert(!f.takeInstructions(endpoint,'PUT'))
 assert(f.takeInstructions(endpoint,'POST'))
 assert(!f.takeInstructions(endpoint,'POST'))
 assert(!f.permits(record+'/address','PUT'))
 assert.throws(()=>f.armFinal())
})
test('no implicit access for delivery, inspection or unapproved scopes',()=>{
 for(const diff of [{delivery:true},{delivery:undefined},{instructions:undefined},{verifyDraft:true}]){
  const f=workdayDraft({...scope,...diff})
  f.edit(false)
  assert(f.permits(record+'/name','PUT'))
  assert(!f.permits(endpoint,'POST'))
  assert(!f.takeInstructions(endpoint,'POST'))
 }
})
test('any adapter can require a handoff without planning, entering or sending',async()=>{
 const state={handoff:'assessment',instructions:'Allow 30 minutes',intermediate:true,buttons:[{label:'Next'}]}
 assert(!navigation(state,'advance'))
 const args={current:async()=>true,driver:{valid:async()=>true,inspect:async()=>state},review:assert.fail,vision:assert.fail}
 const result=await prepareSession(args)
 assert.equal(result.instructions,state.instructions)
 await assert.rejects(prepareSession({...args,authorize:assert.fail}),/assessment/)
 const s={...state,fields:[],text:'current step 2 of 4\nTake Assessment\nVisit https://private.invalid/key\nBack'}
 assert(!instructionText(s).includes('private.invalid'))
 assert.equal(instructionText({...s,text:s.text.replace('Visit','Question 2')}),'')
 assert.equal(instructionText({...s,fields:[{type:'radio'}]}),'')
})
test('only an adjacent assessment can arm the transition',()=>{
 const s={intermediate:true,text:'current step 1 of 3\nProfile\nstep 2 of 3\nTake Assessment\nstep 3 of 3\nReview'}
 assert(nextAssessment(s))
 assert(!nextAssessment({...s,invalid:true}))
 assert(!nextAssessment({...s,text:s.text.replace('2 of','3 of')}))
 assert(!nextAssessment({...s,text:s.text.replace('2 of 3','2 of 5')}))
 assert(!nextAssessment({...s,challenge:true}))
 assert(!nextAssessment({...s,review:true}))
 assert(!nextAssessment({...s,applied:true}))
})
for(const mode of ['delayed','immediate','unarmed'])test(mode+' native request loads instructions with no automatic start or second write',{skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']})
 try{
  const writes=[],diag=[]
  const fixture={newPage:async()=>{
    const page=await browser.newPage()
    page.on('request',req=>{req.continue=async()=>{
      if(req.method()!=='GET'){
       writes.push(req.url())
       return req.respond({status:200,contentType:'application/json',body:'{}'})
      }
      const body=req.url()===home+'/userHome'?'My Applications<br>You have no applications':'Analyst Ab-45 <button>Apply</button>'
      return req.respond({status:200,contentType:'text/html',body:'<p>user@example.invalid</p>'+body})
    }})
    return page
  }}
  const current=async()=>true
  const driver=await signedPage({browser:fixture,scope,current,diagnostic:x=>diag.push(x)})
  driver.arm('begin')
  await driver.page.goto(scope.posting+'/apply/applyManually')
  await driver.page.evaluate(async base=>{
    document.body.innerHTML='user@example.invalid<br>current step 2 of 5<br>Profile<br>step 3 of 5<br>Take Assessment'
    await fetch(base+'/address',{method:'PUT'})
  },record)
  const before=await driver.inspect()
  assert.equal(before.handoff,undefined)
  assert(nextAssessment(before))
  if(mode==='unarmed'){
    await driver.page.evaluate(async url=>{
     document.body.innerHTML='user@example.invalid<br>current step 3 of 5<br>Take Assessment<br>'
     await fetch(url,{method:'POST',body:'{}'}).catch(()=>{})
    },endpoint)
    assert.deepEqual(writes,[record+'/address'])
    assert(diag.includes('instruction step mismatch'))
    return
  }
  driver.arm('advance',before)
  await driver.page.evaluate(async (url,late)=>{
    const heading='user@example.invalid<br>current step 3 of 5<br>Take Assessment<br>'
    if(!late)document.body.innerHTML=heading
    await fetch(url,{method:'POST',body:late?'{"siteId":"Jobs","assessmentConfiguration":{"redirectURL":"https://example.invalid/a?region=us"}}':'locale=en&site=Jobs'})
    document.body.innerHTML=heading+'Allow twenty minutes.<button onclick="window.started=true">Start</button>'
    for(const target of [url,url+'/start',url+'/answers',url+'/submit',url.replace('/inlineassessment','/name')]){
      await fetch(target,{method:'POST'}).catch(()=>{})
    }
  },endpoint,mode==='delayed')
  const out=await prepareSession({page:driver.page,driver,current,review:assert.fail,vision:assert.fail})
  assert.match(out.instructions,/twenty minutes/)
  assert.equal(await driver.page.evaluate(()=>window.started),undefined)
  assert.deepEqual(writes,[record+'/address',endpoint])
  assert(diag.includes('instruction response 200'))
 }finally{await browser.close()}
})
