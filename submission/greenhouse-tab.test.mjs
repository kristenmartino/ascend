import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as turn} from 'node:timers/promises'
import {configured,greenhouseId,observeGreenhouse} from './greenhouse-tab.mjs'
import {boardKey} from '../release-window.mjs'
import {watchAttempt} from '../verification-return.mjs'

const click={type:'click',detail:1,isTrusted:true}
function fixture(check=async()=>true){
  const controller=new AbortController(),messages=[],states=[]
  let send,lost,closed=0,current=true,reads=0
  const view=observeGreenhouse({
    active:()=>current,read:async()=>check(++reads),
    signal:controller.signal,show:stage=>states.push(stage),
    connect:({name})=>{
      assert.equal(name,'ascend-greenhouse-observe-v1')
      return {name,onMessage:{addListener:f=>send=f,removeListener(){}},
        onDisconnect:{addListener:f=>lost=f,removeListener(){}},
        postMessage:msg=>messages.push(msg),disconnect:()=>closed++}
    }
  })
  return {...view,states,messages,abort:()=>controller.abort(),end:()=>{current=false},
    closed:()=>closed,reads:()=>reads,disconnect:()=>lost(),
    answer:(override={})=>send({type:'selected',nonce:messages[0].nonce,boardKey,
      documentId:crypto.randomUUID(),until:Date.now()+80000,...override})}
}

test('Only the reviewed Greenhouse companion is pinned',()=>{
  assert.equal(greenhouseId,'lkcajnojifngofammifhkonejnnhakoc')
  assert.equal(configured(),true)
})
test('Selection shares only a nonce. Only one explicit click may request focus',async()=>{
  const f=fixture()
  await turn()
  assert.equal(f.messages.length,1)
  const {nonce}=f.messages[0]
  assert.match(nonce,/^[a-f0-9]{64}$/)
  assert.deepEqual(f.messages,[{type:'check',nonce}])
  await f.focus(click)
  f.answer()
  assert.equal(f.states.at(-1),'selected')
  for(const event of [{...click,type:'focus'},{...click,isTrusted:false},{...click,detail:2},null])
    await f.focus(event)
  assert.equal(f.reads(),1)
  assert.equal(f.messages.length,1)
  await Promise.all([f.focus(click),f.focus(click)])
  assert.equal(f.reads(),2)
  assert.deepEqual(f.messages,[{type:'check',nonce},{type:'focus',nonce}])
  assert.equal(f.states.at(-1),'requested')
  await f.focus(click)
  f.close()
  assert.equal(f.closed(),1)
  assert.equal(f.messages.length,2)
})
test('No connection for a closed journal, account change or stale component',async()=>{
  for(const read of [()=>false,()=>{throw Error('unavailable')},()=>({tracking:'waiting'})]){
    const f=fixture(read)
    await turn()
    assert.equal(f.messages.length,0)
    assert.equal(f.states.at(-1),'unavailable')
  }
  for(const stop of ['abort','end','close']){
    const f=fixture()
    f[stop]()
    await turn()
    assert.deepEqual(f.messages,[])
  }
})
test('Only the expected document response is accepted',async()=>{
  for(const change of [{boardKey:'other'},{nonce:'f'.repeat(64)},{type:'verified'},{success:true},
    {documentId:''},{documentId:'0'.repeat(32)},{documentId:3},{until:Date.now()-1},
    {until:Date.now()+180000},{until:null},{url:'https://example.invalid'}]){
    const f=fixture()
    await turn()
    f.answer(change)
    await f.focus(click)
    assert.equal(f.states.at(-1),'unavailable')
    assert.equal(f.messages.length,1)
    assert.equal(f.closed(),1)
  }
})
test('Loss during revalidation or duplicate pairing prevents focus',async()=>{
  for(const stop of ['abort','end','close','disconnect','answer']){
    const gate=Promise.withResolvers()
    const f=fixture(i=>i===1||gate.promise)
    await turn()
    f.answer()
    const pending=f.focus(click)
    f[stop]()
    gate.resolve(true)
    await pending
    assert.equal(f.messages.length,1)
    assert.equal(f.closed(),1)
  }
})
test('Expiry shuts selection before a later click',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.UTC(2026,0,1)})
  const f=fixture()
  await turn()
  f.answer()
  t.mock.timers.tick(80000)
  await f.focus(click)
  assert.equal(f.states.at(-1),'expired')
  assert.equal(f.messages.length,1)
  assert.equal(f.closed(),1)
})
test('A different journal result at click time always prevents a tab change',async()=>{
  for(const tracking of ['unverified','confirmed','unknown']){
    const view=Object.assign(new EventTarget(),{hidden:false})
    let reads=0
    const observer=watchAttempt({view,show:()=>{},read:async inspect=>{
      assert.equal(inspect,false)
      return {status:200,receiptPaused:true,held:true,prior:true,tracking:++reads===1?'waiting':tracking}
    }})
    const f=fixture(async()=>await observer.refresh()==='waiting')
    await turn()
    f.answer()
    await f.focus(click)
    assert.equal(f.messages.length,1)
    assert.equal(f.states.at(-1),'unavailable')
    assert.equal(reads,2)
    observer.stop()
  }
})
