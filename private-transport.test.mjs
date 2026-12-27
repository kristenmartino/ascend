import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Sandbox} from '@vercel/sandbox'
import {readAttended,workerIdentity} from './private-attended.mjs'
import {privateBrowser} from './private-browser.mjs'

const binding='b'.repeat(64), sessionBinding='c'.repeat(64)
const identity=workerIdentity(binding,sessionBinding)
const base={...identity,status:'running',persistent:false,timeout:900000,routes:[]}

test('reject unsupported input before allocating a browser',async t=>{
  const get=t.mock.method(Sandbox,'get',async()=>{throw Error()})
  const create=t.mock.method(Sandbox,'create',async()=>{throw Error()})
  for(const extra of [{url:'example.invalid'},{promptId:'bad'},{sessionBinding:''}])
    assert.equal(await readAttended({binding,sessionBinding,...extra}),null)
  for(const extra of [{url:'example.invalid'},{x:960},{y:-1},{frame:'invalid'},{x:0.5}]){
    const result=await privateBrowser({binding,mode:'click',frame:binding,x:20,y:30,...extra})
    assert.equal(result.state,'unavailable')
  }
  assert.equal(get.mock.callCount()+create.mock.callCount(),0)
})

test('wrong sign-in, expired, public or stale windows fail closed',async t=>{
  let vm=base, reads=0, patch={}
  const now=Date.now()
  const get=t.mock.method(Sandbox,'get',async()=>({...vm,readFileToBuffer:async()=>{
    reads++
    return Buffer.from(JSON.stringify({seq:reads,key:identity.tags.key,at:now,expires:now+60000,
      view:{stage:'monitoring'},...patch}))
  }}))
  const request={binding,sessionBinding}
  assert.equal(await readAttended({...request,sessionBinding:binding}),null)
  for(const change of [{status:'stopped'},{tags:{}},{persistent:true},{routes:['external']},{timeout:900001}]){
    vm={...base,...change}
    assert.equal(await readAttended(request),null)
  }
  assert.equal(reads,0)
  vm=base
  for(patch of [{at:now-6000},{expires:now},{key:binding},{seq:0},{view:{stage:'confirmed'}},
    {view:{stage:'prompt',promptId:crypto.randomUUID(),image:'untrusted'}}])
    assert.equal(await readAttended(request),null)
  assert.equal(reads,6)
  assert(get.mock.calls.every(call=>call.arguments[0].resume===false))
})

test('practice sessions never take over an attended host or restart a stopped one on read',async t=>{
  let stopped=false
  const get=t.mock.method(Sandbox,'get',async({name})=>stopped?
    {...base,name,tags:{mode:'ascend-preview-v1',binding},status:'stopped'}:base)
  const create=t.mock.method(Sandbox,'create',async()=>{throw Error()})
  assert.equal((await privateBrowser({binding,mode:'read'})).state,'unavailable')
  stopped=true
  assert.equal((await privateBrowser({binding,mode:'read'})).state,'inactive')
  assert.equal(create.mock.callCount(),0)
  assert(get.mock.calls.every(call=>call.arguments[0].resume===false))
})
