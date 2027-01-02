import test from 'node:test'
import assert from 'node:assert/strict'
import {controller,commandOK} from './takeover.mjs'
import {randomUUID} from 'node:crypto'
import puppeteer from 'puppeteer-core'

test('control has no free input, arbitrary command, navigation or start',()=>{
 const frame=randomUUID()
 for(const c of [{type:'type',frame},{type:'take',url:'/'},{type:'read'},null,{type:'submit',frame},
   {type:'start',frame},{type:'point',x:1,y:0,frame},{type:'close',name:'x'}])assert(!commandOK(c))
})
test('return revokes input and observes the current page, no new browser',async()=>{
 let stage='instructions',now=1
 const call=controller({page:{evaluate:async()=>true,screenshot:async()=>'/9j/test'},check:async()=>stage,until:5,now:()=>now})
 const {frame}=await call({type:'take'})
 stage='assessment'
 assert.deepEqual(await call({type:'return',frame}),{state:'returned',stage})
 await assert.rejects(call({type:'read',frame}))
 const next=await call({type:'take'})
 assert.notEqual(frame,next.frame)
 now=5
 await assert.rejects(call({type:'take'}))
})
test('owner loss during capture discards frame, simultaneous command rejected',async()=>{
 let valid=true
 const call=controller({page:{evaluate:async()=>true,screenshot:async()=>{valid=false;return '/9j/test'}},check:async()=>valid,until:Date.now()+5000})
 const pair=await Promise.allSettled([call({type:'take'}),call({type:'take'})])
 assert(pair.every(r=>r.status==='rejected'))
})
test('same signed-in document across take, disclosure, return and retake, with no write or start',{skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const browser=await puppeteer.launch({pipe:true,executablePath:process.env.ASCEND_TEST_CHROME,args:['--host-resolver-rules=MAP * ~NOTFOUND']})
 try{
  const page=await browser.newPage()
  await page.setRequestInterception(true)
  page.on('request',r=>r.abort())
  await page.setContent('<details><summary>View instructions</summary>Example information</details><button type="button" onclick="window.bad=1">Start assessment</button><button type="button" onclick="window.bad=1">Submit</button>')
  const command=controller({page,check:async()=>'assessment',until:Date.now()+15000})
  let state=await command({type:'take'})
  for(const el of await page.$$('summary,button')){
    const {x,y}=await el.evaluate(e=>{const b=e.getBoundingClientRect();return {x:(b.x+8)/innerWidth,y:(b.y+6)/innerHeight}})
    const last=state.frame
    state=await command({type:'point',x,y,frame:last})
    assert.equal(state.accepted,await el.evaluate(e=>e.tagName==='SUMMARY'))
    await assert.rejects(command({type:'point',x,y,frame:last}))
    state=await command({type:'take'})
  }
  await command({type:'return',frame:state.frame})
  assert.equal(await page.evaluate(()=>document.querySelector('details').open&&!window.bad),true)
 }finally{await browser.close()}
})
