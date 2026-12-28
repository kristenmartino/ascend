import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {EventEmitter} from 'node:events'
import {deliveryLink} from './delivery-link.mjs'
import {viewerParent} from './viewer-state.mjs'
import {readCompletion} from './completion-view.mjs'
import {applicantResource,attendedResources} from './verification-browser.mjs'
import {applicantStep} from './greenhouse-two-step.mjs'

const url='https://posting.invalid/fictional',digest='d'.repeat(64)
const hook=registerHooks({resolve(name,ctx,next){
  if(name==='./greenhouse-menus.mjs'&&/\/(delivery-session|completion-server)\.mjs$/.test(ctx.parentURL))
    return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
      "export const boardMatches=x=>x==='"+url+"',reviewedQuestions='"+digest+"'")}
  return next(name,ctx)
}})
const {attendedSender}=await import('./delivery-session.mjs')
const {completeInView}=await import('./completion-server.mjs')
hook.deregister()

const origin='https://sb-fixture.vercel.run'
const ticket=c=>({origin,ticket:c.repeat(64)})
function fixture(){
  const rows=[],calls=[]
  const res={status(){},setHeader(){},write(text){rows.push(JSON.parse(text))},end(){this.writableEnded=true}}
  const packet={twoStep:true,target:{url,provider:'greenhouse',screen:{digest,at:Date.now(),letter:false,answers:Array(6).fill('fictional')}},
    docs:{version:2,url,coverLetter:'',reqId:'105',resume:'Fictional content only'}}
  let uploaded=false
  const guard=Object.assign(async()=>{calls.push('transfer')},{
    preparing:()=>!uploaded,budget:{canSend:()=>uploaded},final:assert.fail,
    beforeFill:async()=>{calls.push('fill');return true},
    beforeUpload:async(live,check)=>{assert(live());assert(await check());calls.push('upload');uploaded=true;return true},
    beforeApplication:async()=>{calls.push('final')}
  })
  const run=(worker,owner=async()=>true)=>completeInView(res,attendedSender(worker,owner),async send=>{
    const result=await send(packet,guard)
    return {status:200,...result}
  })
  return {res,rows,packet,calls,run}
}
const parse=(rows,view=()=>true,retire=()=>{})=>readCompletion(new Response(rows.map(x=>JSON.stringify(x)+'\n').join('')),()=>{},view,retire)
test('same account, one gated stream, renew after upload, detach before journal confirmation',async()=>{
  const {run,calls,rows}=fixture()
  const auth=[]
  await run(async(p,g,update,view)=>{
    assert(view.current())
    assert(await view(ticket('a')))
    await g()
    assert(update('form'))
    assert(await g.beforeFill())
    assert(update('answers'))
    assert(await g.beforeUpload(view.current,async()=>true))
    assert(await view(ticket('b')))
    assert(update('attached'))
    assert(update('checking'))
    assert(await g.beforeApplication())
    view.retire()
    assert(!view.current())
    assert(!await view(ticket('c')))
    return {reason:'confirmed'}
  },async initial=>{auth.push(initial);return true})
  assert.deepEqual(calls,['transfer','fill','upload','final'])
  assert.deepEqual(auth,[true,false,true,false])
  assert.deepEqual(rows.map(r=>r.type),['step','viewer','step','step','viewer','step','step','retired','result'])
  assert(!JSON.stringify(rows).includes('fictional'))
  assert.equal((await parse(rows)).reason,'confirmed')
  for(const changed of [
    x=>x[4].origin='https://sb-other.vercel.run',x=>x[1].origin=origin+'.example.com',
    x=>x[4].ticket=x[1].ticket,x=>x[1].extra='field',x=>x[3].image='/9j/AAAA',
    x=>x.splice(7,1),x=>x.splice(7,0,{type:'retired'}),x=>x.pop()
  ]){
    const copy=structuredClone(rows)
    changed(copy)
    await assert.rejects(parse(copy))
  }
})
test('loss of current proof, owner, transfer authorization or stream cannot reach entry',async()=>{
  for(const mode of ['stale','owner','transfer','close','move','duplicate']){
    const {packet,run,res,rows,calls}=fixture()
    if(mode==='stale')packet.target.screen.at=1
    let n=0
    await run(async(p,g,step,view)=>{
      if(mode==='owner'||mode==='stale')return {reason:'confirmed'}
      await view(ticket('a'))
      if(mode==='close')res.destroyed=true
      if(mode==='move')await view({...ticket('b'),origin:'https://sb-other.vercel.run'})
      if(mode==='duplicate')await view(ticket('a'))
      await g()
      await g.beforeFill()
    },async initial=>{if(initial)n++;return mode!=='owner'&&(mode!=='transfer'||n===1)})
    assert.deepEqual(calls,[],mode)
    assert(!rows.some(r=>r.reason==='confirmed'))
  }
})
test('prompt only on the same active document and no authority from a waiter result',async()=>{
  for(const type of ['login','email','validation','monitoring','human','lost','replaced','still-visible']){
    let current=true,same=true,visible=['lost','replaced','still-visible'].includes(type)?'human':type,calls=0
    const page={url:()=>url,evaluate:async()=>visible}
    const g={url,original:{evaluate:async()=>same},attended:{current:()=>current,async waitForApplicant(){
      calls++
      current=type!=='lost'
      same=type!=='replaced'
      if(type!=='still-visible')visible='monitoring'
      return true
    }}}
    const before=visible
    assert.equal(await applicantStep(page,g),type==='human'?'monitoring':before)
    assert.equal(calls,before==='human'?1:0)
  }
})
test('independent inspection requires completed uncached assets and frame',()=>{
  for(const mode of ['pending','cached','failed','missing','ok','lost']){
    const main={},page=Object.assign(new EventEmitter(),{mainFrame:()=>main})
    const ui=attendedResources(page,()=>mode!=='lost')
    const get={url:()=>'https://www.google.com/recaptcha/enterprise.js',method:()=>'GET',frame:()=>main,
      hasPostData:()=>false,redirectChain:()=>[],resourceType:()=>'script',isNavigationRequest:()=>false,
      response:()=>({status:()=>200,fromCache:()=>mode==='cached',fromServiceWorker:()=>false})}
    assert.equal(ui.accept(get),mode!=='lost')
    page.emit(mode==='failed'?'requestfailed':'requestfinished',get)
    assert(!ui.settled())
    if(mode==='missing')continue
    const frame={...get,frame:()=>({parentFrame:()=>main}),url:()=>'https://www.google.com/recaptcha/enterprise/anchor',
      isNavigationRequest:()=>true,resourceType:()=>'document'}
    ui.accept(frame)
    if(mode!=='pending')page.emit('requestfinished',frame)
    assert.equal(ui.settled(),mode==='ok')
  }
})
test('no main page, stale manual window, cross-site or redirected child write',()=>{
  const main={},child={parentFrame:()=>main,url:()=>'https://www.google.com/recaptcha/enterprise/bframe'}
  const req={url:()=>'https://www.google.com/recaptcha/enterprise/fictional',method:()=>'POST',frame:()=>child,
    redirectChain:()=>[],resourceType:()=>'xhr',isNavigationRequest:()=>false}
  assert(!applicantResource(req,child,()=>true))
  assert(!applicantResource(req,main,()=>false))
  assert(applicantResource(req,main,()=>true))
  assert(!applicantResource(req,{},()=>true))
  assert(!applicantResource({...req,redirectChain:()=>[1]},main,()=>true))
  assert(!applicantResource({...req,url:()=>'https://www.recaptcha.net/recaptcha/fictional'},main,()=>true))
  assert(!applicantResource({...req,url:()=>'https://other.invalid/'},main,()=>true))
})
test('tickets stay outside component state, hide and loss revoke, retirement preserves final read',()=>{
  for(const mode of ['hide','loss','retire','expiry','child','reload']){
    const doc=new EventTarget(),host=new EventTarget()
    let alive=true,src,now=0,tick,view,deliveries=0
    Object.assign(host,{top:host,location:{origin:viewerParent},performance:{now:()=>now},clearInterval(){},setInterval(fn){tick=fn}})
    const link=deliveryLink(()=>alive,value=>{view=value},host,doc)
    link.step({number:1})
    assert(link.ticket(origin,'a'.repeat(64)))
    assert(!JSON.stringify(view).includes('a'.repeat(64)))
    src=view.viewer.src
    const child={postMessage(row,to){assert.equal(to,origin);deliveries++}}
    const frame={src,isConnected:true,contentWindow:child,removeAttribute(){src=null}}
    view.viewer.loaded(frame)
    assert.equal(deliveries,1)
    if(mode==='hide'){doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'))}
    if(mode==='loss'){alive=false;tick()}
    if(mode==='reload')view.viewer.loaded(frame)
    if(mode==='retire')link.retire()
    if(mode==='expiry'){now=9000;tick()}
    if(mode==='child')host.dispatchEvent(Object.assign(new Event('message'),{source:child,origin,data:{type:'ascend-viewer-stopped'}}))
    assert.equal(src,null)
    assert.equal(link.signal.aborted,mode!=='retire')
    link.close()
  }
})
test('only the registered original child can use its own background connection while present',()=>{
  const main={},page=Object.assign(new EventEmitter(),{mainFrame:()=>main})
  const url='https://www.google.com/recaptcha/enterprise/anchor'
  const child={url:()=>url,parentFrame:()=>main}
  const frame={url:()=>url,frame:()=>child,method:()=>'GET',hasPostData:()=>false,redirectChain:()=>[],
    resourceType:()=>'document',isNavigationRequest:()=>true,response:()=>({status:()=>200,fromCache:()=>false,fromServiceWorker:()=>false})}
  const request={...frame,url:()=>'https://www.google.com/recaptcha/enterprise/fictional',
    method:()=>'POST',resourceType:()=>'xhr',isNavigationRequest:()=>false,postData:assert.fail}
  let active=true
  const entry=attendedResources(page,()=>active)
  assert(!entry.child(request))
  assert(entry.accept(frame))
  page.emit('requestfinished',frame)
  assert(!entry.child({...request,frame:()=>main}))
  assert(!entry.child({...request,frame:()=>({...child})}))
  assert(!entry.child({...request,url:()=>'https://www.google.com/other'}))
  assert(!entry.child({...request,url:()=>'https://www.recaptcha.net/recaptcha/enterprise/fictional'}))
  assert(entry.child(request))
  assert(!entry.settled())
  page.emit('requestfinished',request)
  assert(entry.settled())
  active=false
  assert(!entry.child(request))
  assert(!entry.healthy())
})
test('the original request deadline limits human waiting without a second click',async()=>{
  let remaining
  const page={url:()=>url,evaluate:async()=>'human'}
  const g={url,requestDeadline:performance.now()+70,original:{evaluate:async()=>true},
    attended:{current:()=>true,waitForApplicant:ms=>{remaining=ms;return new Promise(()=>{})}}}
  assert.equal(await applicantStep(page,g),'human')
  assert(remaining<=70&&remaining>0)
  remaining=null
  g.requestDeadline=performance.now()-1
  assert.equal(await applicantStep(page,g),'human')
  assert.equal(remaining,null)
})
