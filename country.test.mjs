import test from 'node:test'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import {checkDropdowns,cityReadback} from './employer-questions.mjs'
test('compact phone selector requires the United States indicator and matching dial code',{skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const b=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true,headless:true,
   args:['--disable-gpu','--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND']})
 try{
   const page=await b.newPage()
   await page.setRequestInterception(true)
   page.on('request',req=>void req.abort())
   const selected={fields:[{key:'country',kind:'dial'}],answers:['United States +1']}
   for(const [flag,text,valid,expanded=false] of [
     ['us','+1',true],['ca','+1',false],['us','+44',false],['','+1',false],
     ['hidden','+1',false],['us','+1',false,true],['','United States +1',true]
   ]){
     const marker=flag==='hidden'?'<div class="iti__flag iti__us" hidden></div>':flag?'<div class="iti__flag iti__'+flag+'"></div>':''
     await page.setContent('<form id="application-form"><div class="select__control"><div class="select__single-value">'+marker+'<span>'+text+'</span></div><input id="country" role="combobox" aria-expanded="'+expanded+'"></div></form>')
     assert.equal(await checkDropdowns(page,selected),valid)
   }
 }finally{await b.close()}
})

test('city search selects the full locality without treating typed text as a selection',{skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const b=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true,headless:true,
   args:['--disable-gpu','--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND']})
 try{
   const page=await b.newPage()
   await page.setRequestInterception(true)
   page.on('request',req=>void req.abort())
   await page.setContent('<form id="application-form"><div class="select__control"><span class="select__single-value"></span><input id="candidate-location" role="combobox" aria-expanded="false" aria-controls="menu"></div><div id="menu"></div></form>')
   await page.evaluate(()=>{
     const input=document.querySelector('input')
     input.oninput=()=>{
       if(input.value!=='Orlando, FL')return
       input.setAttribute('aria-expanded','true')
       const item=document.createElement('div')
       item.setAttribute('role','option')
       item.textContent='Orlando, Florida, United States'
       item.onclick=()=>{
         document.querySelector('span').textContent=item.textContent
         input.value=''
         input.setAttribute('aria-expanded','false')
         item.remove()
       }
       document.querySelector('#menu').append(item)
     }
   })
   const approved={fields:[{key:'candidate-location',kind:'city'}],answers:Object.freeze(['Orlando, FL, United States'])}
   assert(await checkDropdowns(page,approved,true,'Orlando, FL'))
   assert.equal(await cityReadback(page),'Orlando, Florida, United States')
   await page.evaluate(()=>{document.querySelector('input').value='Orlando, Florida, United States'})
   assert.equal(await cityReadback(page),null)
   await page.evaluate(()=>{document.querySelector('input').value='';document.querySelector('span').hidden=true})
   assert.equal(await cityReadback(page),null)
 }finally{await b.close()}
})
