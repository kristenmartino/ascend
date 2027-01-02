import {test} from 'node:test'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import {workdayDraft} from '../adapters/workday-draft.mjs'
import {signedPage,navigation,instructionText,nextAssessment,publicIntroduction} from '../adapters/workday-controls.mjs'
import {prepareSession} from './prepare-session.mjs'

const portal='https://example.wd99.myworkdayjobs.com',home=portal+'/en-US/Jobs'
const scope={home,portal,tenant:'Jobs',mode:'login',purpose:'draft',approved:true,posting:home+'/job/Remote/Example_Ab-45',reqId:'Ab-45',expires:Date.now()+240000,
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
 assert(f.instructionPath(endpoint+'?locale=en-US'))
 for(const suffix of ['?start=true','?%73tart=true','?locale=en&locale=fr','?id=other','/launch','#private'])
   assert(!f.instructionPath(endpoint+suffix))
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
test('instruction excerpt excludes private links, test content and untrusted markup',()=>{
 assert.equal(publicIntroduction('<p>Allow 20 minutes.</p>'),'Allow 20 minutes.')
 for(const v of [undefined,{},'<iframe src="a">','https://example.invalid','Question 1','Access code 999','<a href="private">Open</a>','x'.repeat(100)])
   assert.equal(publicIntroduction(v),'')
})
for(const mode of ['delayed','immediate','unarmed','repeat','broken','revoked','parallel'])test(mode+' native request loads instructions with no automatic start or second write',{skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']})
 try{
  const writes=[],diag=[];let live=true
  const fixture={newPage:async()=>{
    const page=await browser.newPage()
    page.on('request',req=>{req.continue=async()=>{
      if(req.method()!=='GET'){
       writes.push(req.url())
       return req.respond({status:200,contentType:'application/json',body:'{}'})
      }
      if(req.url().split('?')[0]===endpoint)return req.respond({status:200,contentType:'application/json',body:JSON.stringify({
       instructionalText:'<p>Set aside twenty minutes.</p>',url:'https://private.invalid/sensitive',other:'SECRET'
      })})
      const body=req.url()===home+'/userHome'?'My Applications<br>You have no applications':'Analyst Ab-45 <button>Apply</button>'
      return req.respond({status:200,contentType:'text/html',body:'<p>user@example.invalid</p>'+body})
    }})
    return page
  }}
  const current=async()=>live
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
     await fetch(url,{method:'POST',headers:{'form-definition':'true'},body:'{}'}).catch(()=>{})
    },endpoint)
    assert.deepEqual(writes,[record+'/address'])
    assert(diag.includes('instruction step mismatch'))
    return
  }
  const readURL=mode==='repeat'?endpoint+'?locale=en-US':endpoint
  driver.arm('advance',before)
  if(mode==='revoked'){
   await driver.page.exposeFunction('revoke',()=>{live=false})
  }
  await driver.page.evaluate(async (url,late,mode)=>{
    const heading='user@example.invalid<br>current step 3 of 5<br>Take Assessment<br>'
    if(!late)document.body.innerHTML=heading
    const headers={'form-definition':'true','content-type':'application/json'}
    await fetch(url)
    const parallel=mode==='parallel'?fetch(url,{method:'POST',headers,body:'{}'}):null
    await fetch(url,{method:'POST',headers,body:late?'{"siteId":"Jobs","assessmentConfiguration":{"redirectURL":"https://example.invalid/a?region=us"}}':'locale=en&site=Jobs'})
    if(parallel)await parallel
    document.body.innerHTML=heading
    if(mode==='repeat'||mode==='revoked'){
      if(mode==='revoked')await window.revoke()
      const definition=await fetch(url,{method:'POST',headers,body:'{}'}).catch(()=>null)
      if(!definition?.ok){document.body.innerHTML+='Something went wrong.';return}
      for(const path of [url+'?action=start',url+'/submit',url.replace('a'.repeat(32),'c'.repeat(32))]){
        await fetch(path,{method:'POST',headers,body:'{}'}).catch(()=>{})
      }
    }
    if(mode==='broken'){console.error('TypeError: Invalid URL https://private.invalid/SECRET');document.body.innerHTML+='Something went wrong. Please refresh the page and then try again.';return}
    document.body.innerHTML+='Allow twenty minutes.<button data-automation-id="inlineAssessmentButton" onclick="window.started=true">Take Assessment</button>'
    for(const target of [url,url+'/start',url+'/answers',url+'/submit',url.replace('/inlineassessment','/name')]){
      await fetch(target,{method:'POST'}).catch(()=>{})
    }
  },readURL,mode==='delayed',mode)
  if(mode==='revoked'){
    assert.deepEqual(writes,[record+'/address',endpoint])
    assert(diag.includes('instruction session mismatch'))
    return
  }
  const out=await prepareSession({page:driver.page,driver,current,review:assert.fail,vision:assert.fail})
  assert.match(out.instructions,/twenty minutes/)
  assert.equal(await driver.page.evaluate(()=>window.started),undefined)
  assert.deepEqual(writes,[record+'/address',readURL,...(['repeat','parallel'].includes(mode)?[readURL]:[])])
  assert(diag.includes('instruction response 200'))
  assert.equal(driver.instructionsRendered(),mode!=='broken')
  if(mode==='broken'){
    assert.equal(out.instructions,'Set aside twenty minutes.')
    assert.match(driver.instructionDetail(),/invalid link/)
  }
  assert.match(driver.instructionDetail(),/Instructions 200 .*form definition 200/)
  assert.doesNotMatch(JSON.stringify([diag,out,driver.instructionDetail()]),/SECRET|private.invalid|sensitive/)
 }finally{await browser.close()}
})
