import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareWindow} from './blank-window.mjs'
import {formKey} from './release-window.mjs'

const click={type:'click',isTrusted:true,detail:1}
const url='https://job-boards.greenhouse.io/example/jobs/123'
function fixture(){
  const dispatch={id:'example',version:2,by:'applicant',state:'uncertain',url,screenDigest:formKey}
  const version={url,approvedBy:dispatch.by,number:2,reviewedForm:{digest:formKey}}
  const job={url,status:'Approved',dispatch,versions:[{},version]}
  const state={status:200,held:true,receiptPaused:true,prior:true,inspection:'matched',tracking:'unverified',current:()=>true}
  const controller=new AbortController(),calls=[]
  const win=Object.assign(new EventTarget(),{
    document:Object.assign(new EventTarget(),{hidden:false,hasFocus:()=>true}),
    open:(...args)=>{calls.push(args);return null}
  })
  win.top=win
  const prepare=()=>prepareWindow(job,state,controller.signal,value=>value===url)
  return {job,win,state,prepare,controller,calls,dispatch,version}
}
test('Exact trusted blank launch is single-use, isolated and carries no applicant fields',async()=>{
  const f=fixture(),view=await f.prepare()
  let reads=0
  const read=()=>reads++
  for(const bad of [null,{...click,isTrusted:false},{...click,type:'submit'},{...click,detail:2}]){
    assert.equal(view.open(bad,read,f.win),false)
  }
  assert.deepEqual(f.calls,[])
  assert.equal(view.open(click,read,f.win),true)
  assert.equal(view.open(click,read,f.win),false)
  assert.deepEqual(f.calls,[[url,'_blank','noopener,noreferrer']])
  f.win.dispatchEvent(new Event('focus'))
  assert.equal(reads,0)
  f.win.dispatchEvent(new Event('blur'))
  f.win.document.hidden=true
  f.win.document.dispatchEvent(new Event('visibilitychange'))
  f.win.dispatchEvent(new Event('focus'))
  assert.equal(reads,0)
  f.win.document.hidden=false
  f.win.document.dispatchEvent(new Event('visibilitychange'))
  f.win.dispatchEvent(new Event('focus'))
  assert.equal(reads,1)
})
test('Reject stale checks, arbitrary URL, owner changes, hold loss, missing inspection or a receipt',async()=>{
  const f=fixture()
  assert.equal(await prepareWindow(f.job,f.state,f.controller.signal),null)
  for(const change of [
    x=>x.dispatch.state='running',x=>x.dispatch.url+='?other',x=>x.job.url+='?other',
    x=>x.version.number++,x=>x.version.approvedBy='helper',x=>x.version.reviewedForm.digest='other',
    x=>x.state.held=false,x=>x.state.receiptPaused=false,x=>x.state.prior=false,x=>x.state.status=403,
    x=>x.state.tracking='confirmed',x=>x.state.tracking='waiting',x=>x.state.inspection='verification',
    x=>delete x.state.inspection,x=>x.controller.abort(),x=>x.state.current=()=>false]){
    const x=fixture()
    change(x)
    assert.equal(await x.prepare(),null)
  }
})
test('Review loss between match and click precludes opening',async()=>{
  for(const change of [x=>x.state.current=()=>false,x=>x.controller.abort(),x=>x.job.url+='?changed',
    x=>x.dispatch.id='new',x=>x.win.top={},x=>x.win.document.hidden=true,x=>x.win.document.hasFocus=()=>false]){
    const f=fixture(),view=await f.prepare()
    change(f)
    assert.equal(view.open(click,()=>{},f.win),false)
    assert.deepEqual(f.calls,[])
  }
})
test('Expiry and clock reversal close the preview. A closed review ignores a late focus event',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,1,1)})
  const f=fixture(),view=await f.prepare()
  t.mock.timers.tick(120000)
  assert.equal(view.open(click,()=>{},f.win),false)
  const later=await f.prepare()
  t.mock.timers.setTime(Date.UTC(2025,1,1))
  assert.equal(later.open(click,()=>{},f.win),false)
  const active=await f.prepare()
  let reads=0
  assert.equal(active.open(click,()=>reads++,f.win),true)
  f.win.dispatchEvent(new Event('blur'))
  active.close()
  f.win.dispatchEvent(new Event('focus'))
  assert.equal(reads,0)
})

test('Visible return can precede focus or arrive without a departure event',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  for(const hidden of [true,false]){
    const f=fixture(),view=await f.prepare()
    let reads=0
    assert.equal(view.open(click,()=>reads++,f.win),true)
    f.win.document.hasFocus=()=>false
    if(hidden){
      f.win.document.hidden=true
      f.win.document.dispatchEvent(new Event('visibilitychange'))
      t.mock.timers.tick(4000)
      assert.equal(reads,0)
    }
    f.win.document.hidden=false
    f.win.document.dispatchEvent(new Event('visibilitychange'))
    assert.equal(reads,1)
    f.win.dispatchEvent(new Event('focus'))
    t.mock.timers.tick(8000)
    assert.equal(reads,1)
  }
})
test('Missing browser events trigger one bounded visible read and never another open',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  for(const leave of [false,true]){
    const f=fixture(),view=await f.prepare()
    let reads=0
    view.open(click,()=>reads++,f.win)
    if(leave)f.win.dispatchEvent(new Event('blur'))
    t.mock.timers.tick(3999)
    assert.equal(reads,0)
    t.mock.timers.tick(1)
    assert.equal(reads,1)
    f.win.dispatchEvent(new Event('focus'))
    f.win.document.dispatchEvent(new Event('visibilitychange'))
    t.mock.timers.tick(60000)
    assert.equal(reads,1)
    assert.equal(view.open(click,()=>reads++,f.win),false)
    assert.equal(f.calls.length,1)
  }
})
test('Hidden fallback is finite. A late visible return still checks the original record',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.UTC(2026,1,1)})
  const f=fixture(),view=await f.prepare()
  let reads=0
  view.open(click,()=>reads++,f.win)
  f.win.document.hidden=true
  for(let i=0;i<3;i++)t.mock.timers.tick(4000)
  f.win.document.hidden=false
  t.mock.timers.tick(125000)
  assert.equal(reads,0)
  assert.equal(view.fresh(),false)
  f.win.document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(reads,1)
  assert.equal(view.open(click,()=>reads++,f.win),false)
})
test('Manual check, abort, blocked open, page exit or replacement cancel the fallback',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  for(const end of ['manual','abort','throw','exit','replacement']){
    const f=fixture(),view=await f.prepare()
    let reads=0
    if(end==='throw')f.win.open=()=>{throw Error('unavailable')}
    assert.equal(view.open(click,()=>reads++,f.win),end!=='throw')
    if(end==='manual')view.cancelReturn()
    if(end==='abort')f.controller.abort()
    if(end==='exit')f.win.dispatchEvent(new Event('pagehide'))
    if(end==='replacement')view.close()
    t.mock.timers.tick(4000)
    f.win.document.dispatchEvent(new Event('visibilitychange'))
    assert.equal(reads,0)
  }
})
test('A first paint after a long hidden interval handles lost return events once',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  for(const cancel of [true,false]){
    const f=fixture(),view=await f.prepare()
    let reads=0,paint,cleared=false
    f.win.requestAnimationFrame=fn=>{paint=fn;return 0}
    f.win.cancelAnimationFrame=id=>{assert.equal(id,0);cleared=true}
    view.open(click,()=>reads++,f.win)
    f.win.document.hidden=true
    for(let i=0;i<4;i++)t.mock.timers.tick(4000)
    assert.equal(reads,0)
    if(cancel)f.controller.abort()
    f.win.document.hidden=false
    paint()
    f.win.dispatchEvent(new Event('focus'))
    assert.equal(reads,cancel?0:1)
    assert.equal(cleared,true)
  }
})
