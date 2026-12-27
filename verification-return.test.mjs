import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {watchAttempt} from './verification-return.mjs'
import {visibleStep} from './supervised-inspection.mjs'

const state=tracking=>({status:200,prior:true,held:true,receiptPaused:true,tracking})
function fixture(responses,hidden=false){
  const calls=[],updates=[],timers=new Set()
  const view=Object.assign(new EventTarget(),{hidden})
  const clock={
    setTimeout(f,n){assert.equal(n,5000);timers.add(f);return f},
    clearTimeout:f=>timers.delete(f)
  }
  const watcher=watchAttempt({view,clock,show:x=>updates.push(x),read:(inspect,signal)=>{
    calls.push({inspect,signal})
    if(!responses.length)throw Error('unexpected read')
    return responses.shift()
  }})
  return {...watcher,updates,calls,timers,move(hidden){
    view.hidden=hidden
    view.dispatchEvent(new Event('visibilitychange'))
  },async tick(){
    for(const timer of [...timers]){timers.delete(timer);timer()}
    await flush()
  }}
}

test('Returning to a visible pending review reads only its receipt, once',async()=>{
  const w=fixture([state('waiting'),state('confirmed')])
  await w.refresh()
  assert.equal(w.timers.size,1)
  w.move(true)
  await w.tick()
  assert.equal(w.timers.size,0)
  assert.equal(w.calls.length,1)
  w.move(false);w.move(false)
  await flush()
  assert.equal(w.updates.at(-1).tracking,'confirmed')
  w.move(true);w.move(false)
  await w.tick()
  assert.deepEqual(w.calls.map(c=>c.inspect),[false,false])
})
test('Visibility and button presses never confirm a prompt or repeat a blank check',async()=>{
  for(const [response,kind] of [[state('confirmed'),'confirmed'],[state('unverified'),'unverified'],
    [{...state('confirmed'),held:false},null],[{...state('waiting'),receiptPaused:false},null],
    [{status:403},null],[{...state('waiting'),tracking:'verified'},null]]){
    const w=fixture([response])
    await w.refresh()
    w.move(true);w.move(false)
    await w.tick()
    if(kind)assert.equal(w.updates.at(-1).tracking,kind)
    else assert.equal(w.updates.at(-1).error,true)
    assert.equal(w.calls.length,1)
  }
  for(const inspection of ['human','email','login','verification']){
    const w=fixture([state('unverified'),{...state('unverified'),inspection}])
    await w.refresh()
    await w.refresh(true)
    w.move(true);w.move(false)
    await w.tick()
    assert.deepEqual(w.calls.map(c=>c.inspect),[false,true])
    assert.deepEqual(w.updates.at(-1),{tracking:'unverified',inspection})
  }
})
test('A switch during a read waits for its outcome, without overlapping requests',async()=>{
  for(const result of ['waiting','unverified','confirmed']){
    const gate=Promise.withResolvers()
    const w=fixture([gate.promise,state('unverified')])
    const pending=w.refresh()
    w.move(true);w.move(false);w.move(true);w.move(false)
    await w.refresh()
    assert.equal(w.calls.length,1)
    gate.resolve(state(result))
    await pending
    await flush()
    assert.equal(w.calls.length,result==='waiting'?2:1)
    assert.equal(w.updates.at(-1).tracking,result==='confirmed'?'confirmed':'unverified')
  }
})
test('No background reads, even when first opened hidden. Timed checks and return are bounded',async()=>{
  const w=fixture(Array.from({length:7},()=>state('waiting')),true)
  await w.refresh()
  assert.equal(w.calls.length,0)
  w.move(false)
  await flush()
  await w.refresh(true)
  for(let i=0;i<10;i++)await w.tick()
  assert.equal(w.calls.length,6)
  for(let i=0;i<4;i++){w.move(true);w.move(false);await flush()}
  assert.equal(w.calls.length,7)
  assert.ok(w.calls.every(c=>!c.inspect))
  assert.equal(w.updates.at(-1).tracking,'waiting')
})
test('Unmount cancels a pending check and ignores any stale success',async()=>{
  const gate=Promise.withResolvers()
  const w=fixture([state('waiting'),gate.promise])
  await w.refresh()
  w.move(true);w.move(false)
  const count=w.updates.length
  w.stop()
  gate.resolve(state('confirmed'))
  w.move(true);w.move(false)
  await w.tick()
  assert.equal(w.calls.length,2)
  assert.equal(w.calls[1].signal.aborted,true)
  assert.equal(w.updates.length,count)
})
test('Blank page classification distinguishes visible prompts from passive content',
  {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
    const {default:puppeteer}=await import('puppeteer-core')
    const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true,headless:true,
      args:['--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND']})
    try{
      const page=await browser.newPage()
      await page.setOfflineMode(true)
      let requests=0
      await page.setRequestInterception(true)
      page.on('request',r=>{requests++;void r.abort()})
      for(const [html,expected] of [
        ['<p>Protected by reCAPTCHA</p><script type="application/json">{}</script>','monitoring'],
        ['<dialog open hidden style="display:none">Verify you are human<button>Test</button></dialog>','monitoring'],
        ['<div role="dialog">Verify you are human<button>Test</button></div>','human'],
        ['<dialog open>Check your email<input autocomplete="one-time-code"></dialog>','email'],
        ['<form>Sign in to MyGreenhouse. Check your email<input type="text"></form>','login'],
        ['<form id="application-form">Enter your email<input type="text"></form>','monitoring'],
        ['<form><input aria-invalid="true"></form>','validation']
      ]){
        await page.setContent(html)
        assert.equal(await page.evaluate(visibleStep),expected)
      }
      assert.equal(requests,0)
    }finally{await browser.close()}
  })

test('a private blank session requires an explicit action each time, including after the tab returns',async()=>{
  const gate=Promise.withResolvers()
  const w=fixture([state('unverified'),gate.promise,{...state('unverified'),browser:'inactive'}])
  await w.refresh('browser-open')
  assert.equal(w.calls.length,0)
  await w.refresh()
  const first=w.refresh('browser-open')
  await w.refresh('browser-open')
  w.move(true);w.move(false)
  gate.resolve({...state('unverified'),browser:'ready'})
  assert.equal(await first,'unverified')
  assert.equal(w.updates.at(-1).browser,'ready')
  await w.tick()
  await w.refresh('browser-read')
  assert.equal(w.updates.at(-1).browser,'inactive')
  assert.deepEqual(w.calls.map(c=>c.inspect),[false,'browser-open','browser-read'])
  w.stop()
})
test('a host reply cannot replace a journal receipt or imply the application is ready',async()=>{
  for(const reply of [{...state('confirmed'),browser:'ready'},{...state('unverified'),browser:'submitted'},
     {...state('unverified'),browser:'ready',inspection:'matched'},state('unverified')]){
    const w=fixture([state('unverified'),reply])
    await w.refresh()
    await w.refresh('browser-read')
    assert.deepEqual(w.updates.at(-1),{error:true})
    assert.equal(w.timers.size,0)
    w.stop()
  }
})

test('the original prompt can only request focus, visibility only reads the journal',async()=>{
  const promptId=crypto.randomUUID()
  const step=stage=>({...state('waiting'),attended:{stage,...(stage==='prompt'?{promptId}:{})}})
  const w=fixture([step('monitoring'),step('prompt'),step('focused'),step('waiting'),state('confirmed')])
  await w.refresh()
  await w.refresh('focus:'+promptId)
  assert.equal(w.calls.length,1)
  await w.tick()
  assert.equal(w.updates.at(-1).attended.promptId,promptId)
  await w.refresh('focus:'+crypto.randomUUID())
  assert.equal(w.calls.length,2)
  await w.refresh('focus:'+promptId)
  await w.refresh('focus:'+promptId)
  assert.equal(w.updates.at(-1).attended.stage,'focused')
  w.move(true);await w.tick()
  assert.equal(w.calls.length,3)
  w.move(false);await flush()
  assert.equal(w.updates.at(-1).attended.stage,'waiting')
  await w.tick()
  assert.equal(w.updates.at(-1).tracking,'confirmed')
  assert.equal(w.timers.size,0)
  assert.deepEqual(w.calls.map(x=>x.inspect),[false,false,'focus:'+promptId,false,false])
})
test('no attention surface on a stale attempt, malformed label or extraneous data',async()=>{
  for(const v of [{...state('unverified'),attended:{stage:'prompt',promptId:crypto.randomUUID()}},
    {...state('waiting'),attended:{stage:'confirmed'}},
    {...state('waiting'),attended:{stage:'monitoring',code:'fiction'}}]){
    const w=fixture([v])
    await w.refresh()
    assert.equal(w.updates.at(-1).error,true)
    assert.equal(w.timers.size,0)
  }
})
test('bounded tracking continues across repeated returns without restarting the window',async()=>{
  const reply={...state('waiting'),attended:{stage:'monitoring'}}
  const w=fixture(Array(181).fill(reply))
  await w.refresh()
  for(let i=0;i<2;i++){w.move(true);w.move(false);await flush()}
  for(let i=0;i<181;i++)await w.tick()
  assert.equal(w.calls.length,181)
  assert.equal(w.timers.size,0)
  assert.ok(w.calls.every(c=>c.inspect===false))
})
