import test from 'node:test'
import assert from 'node:assert/strict'
import {Sandbox} from '@vercel/sandbox'
import {registerHooks} from 'node:module'
const hook=registerHooks({resolve(specifier,context,next){
  if(specifier==='./greenhouse-menus.mjs'&&context.parentURL?.endsWith('/hosted-browser.mjs'))
    return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent("export const boardMatches=url=>url==='https://fiction.invalid/example',reviewedBoard='fiction'")}
  return next(specifier,context)
}})
const {heldBrowser}=await import('./hosted-browser.mjs')
hook.deregister()
const job={url:'https://fiction.invalid/example',title:'Systems Analyst',company:'Evio',reqId:'105'}
const binding='b'.repeat(64)
const check=(mode='read',more={})=>heldBrowser({mode,binding,job,...more})
function harness(t,override={},error=0){
 const calls={reads:0,gets:0,stops:0,creates:0}
 const box={status:'running',tags:{mode:'ascend-blank-v1',binding},persistent:false,timeout:900000,routes:[],
   readFileToBuffer:async({path})=>path==='sealed'?Buffer.from('offline'):Buffer.from(JSON.stringify({at:Date.now(),seq:++calls.reads,state:'ready'})),
   stop:async()=>calls.stops++,...override}
 t.mock.method(Sandbox,'get',async({name,resume})=>{
  calls.gets++
  assert.equal(resume,false)
  if(error)throw {response:{status:error}}
  return {name,...box}
 })
 t.mock.method(Sandbox,'create',async()=>{calls.creates++;throw Error()})
 return calls
}
test('only explicit commands with the four pinned public values reach SDK',async t=>{
 const calls=harness(t)
 for(const more of [{binding:''},{mode:'submit'},...['title','url','company','reqId','answers','email','resume'].map(k=>({job:{...job,[k]:'x'}}))])
  assert.equal(await check('open',more),'unavailable')
 assert.equal(calls.gets,0)
})
for(const [label,delta] of Object.entries({wrongTag:{tags:{}},routes:{routes:[1]},lifetime:{timeout:900001},name:{name:'else'},snapshots:{persistent:true},missingSeal:{readFileToBuffer:async()=>null},stillStarting:{status:'pending'}})){
 test('reject '+label,async t=>{
 const calls=harness(t,delta)
 assert.equal(await check('open'),'unavailable')
 assert.equal(calls.creates,0)
 if(label!=='missingSeal')assert.equal(await check('close'),'unavailable')
 assert.equal(calls.stops,0)
 })
}
for(const code of [404,403,429,503])test('no provision on read or close '+code,async t=>{
 const calls=harness(t,{},code)
 for(const mode of ['read','close'])assert.equal(await check(mode),code===404?'inactive':'unavailable')
 if(code!==404)assert.equal(await check('open'),'unavailable')
 assert.equal(calls.creates,0)
})
for(const [label,make] of Object.entries({
 stale:()=>({at:Date.now()-9000,state:'ready',seq:1}),wrong:()=>({at:Date.now(),state:'confirmed',seq:1}),
 frozen:()=>({at:Date.now(),state:'ready',seq:1}),verification:()=>({at:Date.now(),state:'verification',seq:1})})){
 test('pulse '+label,async t=>{
 const calls=harness(t,{readFileToBuffer:async({path})=>Buffer.from(path==='sealed'?'offline':JSON.stringify(make()))})
 assert.equal(await check(),label==='verification'?'verification':'unavailable')
 assert.equal(calls.creates,0)
 })
}
test('reuse sealed live worker on duplicate open, then close',async t=>{
 const calls=harness(t)
 assert.equal(await check('open'),'ready')
 assert.equal(calls.reads,2)
 assert.equal(await check('close'),'closed')
 assert.equal(calls.stops,1)
 assert.equal(calls.creates,0)
})
test('bound the search through stopped records',async t=>{
 const calls=harness(t,{status:'stopped'})
 assert.equal(await check('open'),'unavailable')
 assert.equal(calls.gets,10)
 assert.equal(calls.creates,0)
})
