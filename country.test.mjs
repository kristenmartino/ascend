import test from 'node:test'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import {checkDropdowns} from './employer-questions.mjs'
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
