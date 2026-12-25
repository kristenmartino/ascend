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
