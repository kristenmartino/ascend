import {test} from 'node:test'
import assert from 'node:assert/strict'
import {installHeldSender,installDeliverySender} from './sender-session.mjs'
import {senderCallbacks} from './sender-callbacks.mjs'

const url='https://posting.invalid/view'
function fixture(){
  let at='about:blank',listener,received=0,blocked=0
  const main={}
  const page={isClosed:()=>false,url:()=>at,mainFrame:()=>main,
    setBypassServiceWorker(){},setRequestInterception(){},
    on(type,callback){assert.equal(type,'request');assert.equal(listener,undefined);listener=callback}}
  const respond=async()=>{received++}
  const first={isNavigationRequest:()=>true,url:()=>url,method:()=>'GET',
    frame:()=>main,redirectChain:()=>[],hasPostData:()=>false,abort:async()=>{blocked++}}
  const response={request:()=>first,status:()=>200}
  const options={page,url,respond}
  return {page,options,first,response,counts:()=>[received,blocked],
    emit:req=>listener(req),arrive:()=>{at=url}}
}
test('held entry watches a single initial GET and cannot become a delivery page',async()=>{
  const f=fixture()
  const gate=await installHeldSender(f.options)
  assert.equal(gate.current(),false)
  await f.emit(f.first)
  f.arrive()
  assert.equal(gate.loaded(f.response),true)
  assert.equal(gate.current(),true)
  for(const change of [{method:()=>'POST'},{hasPostData:()=>true},{redirectChain:()=>[1]}])
    await f.emit({...f.first,isNavigationRequest:()=>false,...change})
  assert.deepEqual(f.counts(),[1,3])
  await assert.rejects(installDeliverySender({...f.options,guard:policy().guard}))
  await f.emit(f.first)
  assert.deepEqual(f.counts(),[1,4])
  assert.equal(gate.current(),false)
  assert.equal(gate.loaded(f.response),false)
})
test('no duplicate handler, late attach, client capability, redirect or substituted response',async()=>{
  const late=fixture()
  late.arrive()
  await assert.rejects(installHeldSender(late.options))
  await assert.rejects(installHeldSender({...fixture().options,guard:policy().guard}))
  for(const mode of ['redirect','foreign','replaced','status','post','empty']){
    const f=fixture()
    const gate=await installHeldSender(f.options)
    await assert.rejects(installHeldSender(f.options))
    await assert.rejects(installDeliverySender({...f.options,guard:policy().guard}))
    if(mode==='redirect')f.first.redirectChain=()=>[1]
    if(mode==='foreign')f.first.url=()=>url+'/wrong'
    if(mode==='post')f.first.method=()=>'POST'
    if(mode!=='empty')await f.emit(f.first)
    f.arrive()
    if(mode==='replaced')f.response.request=()=>({...f.first})
    if(mode==='status')f.response.status=()=>403
    assert.equal(gate.loaded(f.response),false)
    assert.equal(gate.current(),false)
  }
})
function policy(){
  let authorized=false,connected=true
  const calls=[]
  const guard=Object.assign(async()=>{calls.push('check')},{
    final:async()=>{throw Error()},budget:{canSend:()=>authorized},preparing:()=>!authorized,
    async beforeFill(){calls.push('fill');return true},
    async beforeUpload(live,verify){
      calls.push('upload')
      if(!live()||!await verify())return false
      authorized=true
      return true
    },
    async beforeApplication(){calls.push('final')}
  })
  return {guard,calls,connect:()=>senderCallbacks(guard,()=>connected),lose:()=>{connected=false}}
}
test('service keeps the original ordered callbacks through fill, upload and final permission',async()=>{
  const f=policy(),{guard}=f.connect()
  await guard()
  assert.equal(await guard.beforeFill(),true)
  assert.equal(await guard.beforeUpload(()=>true,async()=>true),true)
  assert.equal(await guard.beforeApplication(),true)
  await assert.rejects(guard.beforeApplication)
  assert.deepEqual(f.calls,['check','fill','upload','final'])
})
test('replacement, replay, overlapping and revoked checks cannot progress or recover',async()=>{
  for(const mode of ['replace','replay','parallel','loss','wrong','skipped','budget']){
    const f=policy(),{guard}=f.connect()
    if(mode==='replace')f.guard.beforeFill=async()=>true
    if(mode==='budget')f.guard.budget.canSend=()=>true
    if(mode==='parallel'){
      const both=await Promise.allSettled([guard.beforeFill(),guard.beforeFill()])
      assert.ok(both.every(x=>x.status==='rejected'))
    }else if(mode==='replace'||mode==='budget')await assert.rejects(guard.beforeFill)
    else if(mode==='skipped')await assert.rejects(guard.beforeApplication)
    else{
      await guard.beforeFill()
      if(mode==='replay')await assert.rejects(guard.beforeFill)
      else await assert.rejects(guard.beforeUpload(()=>true,async()=>{
        if(mode==='loss')f.lose()
        return mode!=='wrong'
      }))
    }
    await assert.rejects(guard.beforeApplication)
    assert.ok(!f.calls.includes('final'))
  }
})
