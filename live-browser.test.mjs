import assert from 'node:assert/strict'
import test from 'node:test'
import {registerHooks} from 'node:module'
import {Sandbox} from '@vercel/sandbox'

const hook=registerHooks({resolve(specifier,context,next){
  if(specifier==='./greenhouse-menus.mjs'&&context.parentURL?.endsWith('/live-browser.mjs'))
    return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
      "export const boardMatches=url=>url==='https://fiction.invalid/example',reviewedBoard='fixture',reviewedQuestions='fixture'")}
  return next(specifier,context)
}})
const {liveBrowser}=await import('./live-browser.mjs')
hook.deregister()

const job={url:'https://fiction.invalid/example',title:'Systems Analyst',company:'Evio',reqId:'105'}
const binding='1'.repeat(64),frame='a'.repeat(64),next='b'.repeat(64)
const image=Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(135),Buffer.from([255,217])]).toString('base64')

for(const [name,delay,age,expected] of [
  ['slow sequential reads',3500,300,'ready'],
  ['expired heartbeat',500,6100,'unavailable'],
  ['deadline after scroll',8500,300,'unavailable']
]){
  test('persistent viewport scroll with '+name+' never repeats or creates a browser',async t=>{
    // Advance only the fake provider clock. Freshness is still evaluated
    // against the time on each returned sample.
    const deadlines=new WeakMap()
    let elapsed=0,commands=0,reads=0
    t.mock.method(AbortSignal,'timeout',ms=>{
      const {signal}=new AbortController()
      deadlines.set(signal,elapsed+ms)
      return signal
    })
    function advance(signal){
      elapsed+=delay
      if(!deadlines.has(signal)||elapsed>deadlines.get(signal))throw Error('Reader deadline')
    }
    const box={name:'ascend-live-'+binding.slice(0,40)+'-0',status:'running',
      tags:{mode:'ascend-live-v1',binding},persistent:false,timeout:900000,routes:[],
      async readFileToBuffer({path},{signal}){
        advance(signal)
        if(path==='connected')return Buffer.from('ready')
        return Buffer.from(JSON.stringify({seq:++reads,state:'ready',frame:commands?next:frame,
          image,width:960,height:600,at:Date.now()-age,atTop:!commands,atBottom:!!commands}))
      },
      async runCommand({signal}){
        advance(signal)
        commands++
        return {exitCode:0}
      }}
    const get=t.mock.method(Sandbox,'get',async({signal})=>{advance(signal);return box})
    const create=t.mock.method(Sandbox,'create',async()=>{throw Error('Unexpected allocation')})
    const result=await liveBrowser({job,binding,mode:'scroll',frame,direction:'down'})
    assert.equal(result.state,expected)
    assert.equal(commands,age>5000?0:1)
    assert.equal(get.mock.callCount(),1)
    assert.equal(get.mock.calls[0].arguments[0].resume,false)
    assert.equal(create.mock.callCount(),0)
    if(expected==='ready'){
      assert.equal(result.frame,next)
      assert.equal(result.atBottom,true)
      assert.equal(reads,4)
    }else assert.deepEqual(result,{state:'unavailable'})
  })
}

test('persistent page refuses unbound input, stopped sessions and misleading evidence',async t=>{
  let extra={},state='ready',pos={atTop:false,atBottom:false},seq=0
  const get=t.mock.method(Sandbox,'get',async({name})=>({name,status:'running',persistent:false,timeout:900000,routes:[],tags:{mode:'ascend-live-v1',binding},...extra,
    readFileToBuffer:async({path})=>path==='connected'?Buffer.from('ready'):Buffer.from(JSON.stringify(
        {state,seq:++seq,at:Date.now(),image,frame,width:960,height:600,...pos})),
    stop:async()=>{}}))
  const create=t.mock.method(Sandbox,'create',async()=>{throw Error()})
  const read=(options={})=>liveBrowser({binding,mode:'read',job,...options})
  for(const invalid of [{binding:''},{x:0},{frame},{url:job.url},{job:{...job,reqId:'106'}},{mode:'click'},{mode:'scroll',direction:'other',frame}])
    assert.deepEqual(await read(invalid),{state:'unavailable'})
  assert.equal(get.mock.callCount(),0)
  for(extra of [{routes:['public']},{persistent:true},{status:'stopping'},{timeout:900001},{tags:{mode:'ascend-live-v1',binding:frame}}])
    assert.deepEqual(await read(),{state:'unavailable'})
  extra={}
  assert.equal((await read()).state,'ready')
  assert.equal((await read({mode:'scroll',direction:'down',frame:next})).state,'unavailable')
  for(state of ['human','email','login','verification','changed'])assert.deepEqual(await read(),{state})
  state='confirmed'
  assert.deepEqual(await read(),{state:'unavailable'})
  assert.equal(create.mock.callCount(),0)
  assert(get.mock.calls.every(c=>c.arguments[0].resume===false))
})
