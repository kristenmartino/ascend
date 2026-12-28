import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {registerHooks} from 'node:module'
import {Sandbox} from '@vercel/sandbox'
import {retainedForm} from './viewer-runner.mjs'

const key=()=>randomBytes(32).toString('hex')
const url='https://fiction.invalid/role'
const job={company:'Evio',title:'Systems Analyst',reqId:'105',url}
const denied={state:'unavailable'}

function fixture(){
  let granted=true,step='monitoring',valid=true,disposed=0,checks=0
  const handle={evaluate:async()=>valid,dispose:async()=>{disposed++}}
  const page={url:()=>url,isClosed:()=>false,evaluateHandle:async()=>handle,evaluate:async()=>step}
  const lease=()=>granted
  const link=retainedForm({page,url,original:handle,viewer:()=>lease,check:async()=>{checks++;return step==='human'}})
  return {link,revoke:()=>{granted=false},change:()=>{valid=false},set:s=>{step=s},counts:()=>[disposed,checks]}
}

test('same sender for one retained document only, no permission or private input',async()=>{
  const f=fixture()
  const [id,race]=await Promise.all([f.link.held(),f.link.held()])
  assert.match(id,/^[a-f0-9]{64}$/)
  assert.equal(race,null)
  assert.deepEqual(f.counts(),[1,3])
  assert.equal(await f.link.held(),id)
  f.change()
  assert.equal(await f.link.held(),null)
  assert.notEqual(await fixture().link.held(),id)
})

test('original viewer required throughout preflight, verification cannot count as a hold',async()=>{
  const f=fixture()
  for(const step of ['email','login','human','validation']){
    f.set(step)
    assert.equal(await f.link.held(),null)
  }
  f.set('monitoring')
  const pending=f.link.held()
  f.revoke()
  assert.equal(await pending,null)
  const next=fixture()
  next.link.retire()
  assert.equal(await next.link.held(),null)
})

test('sender asks only an existing owned viewer for a fresh single-request response',async t=>{
  const hook=registerHooks({resolve(s,ctx,next){
    if(s==='./greenhouse-menus.mjs'&&ctx.parentURL?.endsWith('/viewer-delivery.mjs'))
      return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
        "export const boardMatches=s=>s==='https://fiction.invalid/role'")}
    return next(s,ctx)
  }})
  let viewerProof
  try{({viewerProof}=await import('./viewer-delivery.mjs'))}finally{hook.deregister()}
  const binding=key(),documentId=key()
  let extra={},delta={},offset=0,nonce,checks=0
  const create=t.mock.method(Sandbox,'create',async()=>{throw Error()})
  const get=t.mock.method(Sandbox,'get',async({name})=>({
    name,status:'running',persistent:false,timeout:900000,routes:[{port:8080}],
    tags:{binding,mode:'ascend-viewer-v1'},domain:()=>'https://sb-example.vercel.run',
    readFileToBuffer:async({path})=>Buffer.from(JSON.stringify(path==='status.json'?
      {state:'ready',sender:'pre-navigation',at:Date.now()+offset}:{documentId,at:Date.now(),nonce,...delta})),
    writeFiles:async rows=>{
      const req=JSON.parse(rows[0].content)
      assert.equal(rows.length,1)
      assert.equal(rows[0].path,'sender-check.json')
      assert.deepEqual(Object.keys(req).sort(),['at','nonce'])
      assert.notEqual(req.nonce,nonce)
      nonce=req.nonce
      checks++
    },...extra
  }))
  const run=(args={})=>viewerProof({binding,job,...args})
  for(const bad of [{job:{...job,reqId:'1'}},{binding:'invalid'},{send:true},{documentId},{packet:{}}])
    assert.deepEqual(await run(bad),denied)
  assert.equal(get.mock.callCount(),0)
  for(extra of [{readFileToBuffer:async()=>Buffer.from(JSON.stringify({state:'ready',at:Date.now()}))},{name:'other'},{tags:{mode:'ascend-viewer-v1',binding:key()}},{status:'stopped'},
    {routes:[]},{timeout:900001},{persistent:true},{domain:()=>'https://sb-test.vercel.run.example.org'}])
    assert.deepEqual(await run(),denied)
  extra={};offset=-5100
  assert.deepEqual(await run(),denied)
  assert.equal(checks,0)
  offset=0
  for(delta of [{documentId:null},{privateData:'unexpected'},{at:Date.now()-5000}])
    assert.deepEqual(await run(),denied)
  delta={}
  assert.deepEqual(await run(),{state:'attached',documentId,origin:'https://sb-example.vercel.run'})
  assert.equal(checks,4)
  assert.equal(create.mock.callCount(),0)
  assert(get.mock.calls.every(c=>c.arguments[0].resume===false))
})

test('authorized entry is separate, holds the original handle and never revives a lost connection',async()=>{
  const original={}
  const page={url:()=>url,isClosed:()=>false,evaluate:async(fn,handle)=>handle===original}
  const context={page,url,original,current:()=>connected}
  let connected=true,entered=0
  assert.throws(()=>retainedForm({...context,viewer:()=>true,check:()=>true}))
  const held=fixture().link
  assert.equal(held.use,undefined)
  const link=retainedForm(context)
  assert.equal(link.held,undefined)
  const callback=async view=>{
    entered++
    assert.equal(view.page,page)
    assert.equal(view.original,original)
    assert.equal(view.current(),true)
    connected=false
    assert.equal(view.current(),false)
    connected=true
    assert.equal(view.current(),false)
    return 'stopped'
  }
  const attempt=link.use(callback)
  await assert.rejects(link.use(callback))
  assert.equal(await attempt,'stopped')
  await assert.rejects(link.use(callback))
  await assert.rejects(retainedForm({...context,original:{}}).use(callback))
  await assert.rejects(retainedForm({...context,url:url+'x'}).use(callback))
  assert.equal(entered,1)
})

test('continuation requires pre-navigation interception on this page and consumes one exact guard',async()=>{
  // This fixture replaces only the board and question constants. No network.
  const hook=registerHooks({resolve(s,ctx,next){
    if(s==='./greenhouse-menus.mjs'&&ctx.parentURL?.endsWith('/greenhouse-two-step.mjs'))
      return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
        "export const boardMatches=s=>s==='https://fiction.invalid/role',reviewedQuestions='c'.repeat(64),menuLayout=()=>false")}
    return next(s,ctx)
  }})
  let sender
  try{sender=await import('./greenhouse-two-step.mjs')}finally{hook.deregister()}
  for(const mode of ['success','another page','other guard','changed answer','late','lost','clone','callback']){
    const events={},frame={}
    const page={setBypassServiceWorker(){},setRequestInterception(){},isClosed:()=>false,url:()=>'about:blank',
      mainFrame:()=>frame,on:(name,fn)=>{events[name]=fn},createCDPSession:()=>({on(){},send(){}})}
    const guard=Object.assign(async()=>{}, {beforeFill(){},beforeUpload(){},beforeApplication(){},
      final(){},budget:{canSend:()=>false},preparing:()=>true})
    const target={url,provider:'greenhouse',screen:{digest:'c'.repeat(64),at:Date.now(),
      answers:['United States +1','Example, FL','Test','Review','Profile','Yes'],letter:false}}
    const gate=await sender.attachTwoStep(page,target,guard)
    let connected=mode!=='lost'
    const use=(g,p,t,f)=>sender.takeViewerGate(g,p,t,f,()=>connected,{evaluate(){}})
    if(mode==='late')gate.opened=true
    else await events.request({url:()=>url,frame:()=>frame,method:()=>'GET',redirectChain:()=>[],
      isNavigationRequest:()=>true,resourceType:()=>'document',hasPostData:()=>false,continue(){page.url=()=>url},abort(){assert.fail()}})
    if(mode==='callback')guard.beforeApplication=async()=>true
    if(mode==='changed answer')target.screen.answers[5]='No'
    const ok=use(mode==='clone'?{...gate}:gate,mode==='another page'?{...page}:page,
      structuredClone(target),mode==='other guard'?{...guard}:guard)
    assert.equal(ok,mode==='success',mode)
    if(mode!=='clone')assert.equal(use(gate,page,target,guard),false)
    if(ok){
      gate.active=()=>true
      assert.equal(gate.allowed(),true)
      connected=false
      assert.equal(gate.allowed(),false)
      connected=true
      assert.equal(gate.allowed(),false)
    }
  }
})
