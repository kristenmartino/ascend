import assert from 'node:assert/strict'
import test from 'node:test'
import {registerHooks} from 'node:module'
import {Sandbox} from '@vercel/sandbox'

const hook=registerHooks({resolve(specifier,context,next){
  if(specifier==='./greenhouse-menus.mjs'&&context.parentURL?.endsWith('/readonly-browser.mjs'))
    return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
      "export const boardMatches=url=>url==='https://fiction.invalid/example',reviewedBoard='fixture',reviewedQuestions='fixture'")}
  return next(specifier,context)
}})
const {readOnlyBrowser}=await import('./readonly-browser.mjs')
hook.deregister()

const job={url:'https://fiction.invalid/example',title:'Systems Analyst',company:'Evio',reqId:'105'}
const binding='1'.repeat(64),frame='a'.repeat(64),next='b'.repeat(64)
const image=Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(135),Buffer.from([255,217])]).toString('base64')

for(const [name,delay,age,expected] of [
  ['slow sequential reads',3500,300,'ready'],
  ['expired heartbeat',500,6100,'unavailable'],
  ['deadline after scroll',8500,300,'unavailable']
]){
  test('read-only scroll with '+name+' never repeats or creates a browser',async t=>{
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
    const box={name:'ascend-read-'+binding.slice(0,40)+'-0',status:'running',
      tags:{mode:'ascend-readonly-v1',binding},persistent:false,timeout:900000,routes:[],
      async readFileToBuffer({path},{signal}){
        advance(signal)
        if(path==='sealed')return Buffer.from('offline')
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
    const result=await readOnlyBrowser({job,binding,mode:'scroll',frame,direction:'down'})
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
