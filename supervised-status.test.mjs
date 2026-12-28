import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {statusOnly,readChannel} from './supervised-status.mjs'
import {reviewedQuestions as digest} from './greenhouse-menus.mjs'
import {keys} from './history-check.mjs'
import {reviewCommitment,packet} from './delivery.mjs'

const actor='jules@example.invalid',member=randomUUID()
const url='https://job-boards.greenhouse.io/fiction/jobs/12345'
const input={revision:72,id:'example',version:2}
const inspectInput={...input,action:'inspect'}
const meta={company:'Fiction',title:'Systems Analyst',reqId:'123',url}
const answers=['+1','Example','Reviewed answer one','Reviewed answer two','Profile','Yes']
const approved={...meta,resume:'Jules Example\n'+actor+' 202-555-0102\n\n'+'Reviewed a report. '.repeat(15),
  coverLetter:'',answers:answers.join('\n'),approvedBy:actor,approvedAt:'2025-08-01T00:00:00.000Z',number:2,
  reviewedForm:{jobId:input.id,version:2,digest,letter:false,answers}}
const at='2025-08-02T00:00:00.000Z',finishedAt='2025-08-02T00:00:04.000Z'
async function fixture(reason='uncertain'){
  const run={id:randomUUID(),version:2,url,by:actor,email:actor,state:'running',screenDigest:digest,answerCount:6,at}
  const dispatch=reason==='uncertain'?{...run,reason,state:'uncertain',finishedAt,letter:false}:{...run}
  const job={...structuredClone(approved),id:input.id,versions:[{},structuredClone(approved)],dispatch,
    attemptIds:[randomUUID(),randomUUID(),randomUUID(),run.id],description:'Fictional analyst',status:'Approved'}
  const docs=packet(job,actor),screenAt=Date.parse(at)-60000
  const reviewDigest=await reviewCommitment(job,docs,{answers,digest,letter:false,at:screenAt},url)
  const destination=createHash('sha256').update(url).digest('hex')
  const contact={first:docs.first,last:docs.last,email:actor,phone:docs.phone}
  const start={kind:'start',recorded_at:at,run_id:run.id,event_id:randomUUID(),seq:9,destination,
    payload:{id:job.id,run,version:structuredClone(approved),identity:keys(job),description:job.description,
      reviewedAnswers:[...answers],reviewDigest,letter:false,screenAt,contact}}
  const outcome={reason,letter:false}
  if(reason==='confirmed'){
    outcome.responses=answers.map((answer,i)=>({question:'Question '+i,answer}))
    outcome.contact=['First name','Last name','Email','Phone'].map((question,i)=>({question,answer:Object.values(contact)[i]}))
  }
  const head=reason==='waiting'?structuredClone(start):{kind:'result',recorded_at:finishedAt,run_id:run.id,event_id:randomUUID(),seq:10,destination,
    payload:{outcome,at:finishedAt,workerAt:finishedAt,dispatchMs:Date.parse(at)+100}}
  const row={revision:72,data:{automatedSubmissionsPaused:true,jobs:[job]}}
  const calls=[]
  const store={held:true,account:async()=>actor,owner:()=>member,candidate:id=>id===member,read:async()=>structuredClone(row),
    log:{recovery:()=>true,start:id=>{calls.push('start');assert.equal(id,run.id);return start},
      head:target=>{calls.push('head');assert.equal(target,url);return head}}}
  const inspect=async data=>{assert.deepEqual(data,meta);calls.push('inspect');return 'matched'}
  return {store,job,start,head,row,calls,read:(body=input,probe=inspect)=>statusOnly({attemptId:run.id,...body},store,x=>x===actor,probe)}
}

test('A held attempt reads automatically without contacting a board or writing',async()=>{
  const f=await fixture()
  const copy=structuredClone(f.row)
  const result={status:200,prior:true,held:true,receiptPaused:true,tracking:'unverified'}
  assert.deepEqual(await f.read(),result)
  assert.deepEqual(f.calls,['start','head'])
  assert.deepEqual(await f.read(inspectInput),{...result,inspection:'matched'})
  assert.deepEqual(f.calls,['start','head','start','head','inspect','start','head'])
  assert.deepEqual(f.row,copy)
})
test('The original active attempt can be observed and only a stamped matched result confirms',async()=>{
  const waiting=await fixture('waiting')
  assert.equal((await waiting.read()).tracking,'waiting')
  assert.equal((await waiting.read(inspectInput)).status,423)
  const ok=await fixture('confirmed')
  assert.equal((await ok.read()).tracking,'confirmed')
  assert.equal((await ok.read(inspectInput)).status,423)
  for(const change of [p=>delete p.dispatchMs,p=>delete p.workerAt,p=>p.outcome.responses.pop(),
    p=>p.outcome.contact.pop(),p=>p.outcome.responses[0].answer='different',p=>p.outcome.reason='received']){
    const f=await fixture('confirmed')
    change(f.head.payload)
    assert.equal((await f.read()).tracking,'unverified')
  }
})
test('No member, version, packet or attempt substitutions and no client-controlled destination',async()=>{
  for(const change of [
    f=>f.store.held=false,f=>f.store.account=()=> 'helper@example.invalid',f=>f.store.candidate=()=>false,
    f=>f.store.log.recovery=()=>false,f=>f.row.revision++,f=>f.row.data.automatedSubmissionsPaused=false,
    f=>f.row.data.jobs.push(f.job),f=>f.job.dispatch.initiatedBy=actor,f=>f.job.versions[1].approvedBy='other',
    f=>f.job.resume+=' changed',f=>f.job.attemptIds.reverse(),f=>f.start.payload.contact.email='other',
    f=>f.start.payload.reviewDigest='other',f=>f.start.payload.reviewedAnswers[0]='changed',
    f=>f.head.seq++,f=>f.head.run_id=randomUUID(),f=>f.head.destination='other',f=>f.head.payload.at=at]){
    const f=await fixture()
    change(f)
    assert.ok([403,423].includes((await f.read(inspectInput)).status))
    assert.equal(f.calls.includes('inspect'),false)
  }
  const f=await fixture()
  for(const extra of [{url},{version:1},{action:'send'},{action:'inspect',id:'else'},{revision:70}]){
    assert.equal((await f.read({...input,...extra})).status,423)
  }
  assert.deepEqual(f.calls,[])
})
test('Recheck access, record and read-only result after inspection',async()=>{
  for(const change of [f=>f.store.account=()=>null,f=>f.row.revision++,f=>f.job.url+='x',f=>f.head.run_id=randomUUID(),
    f=>f.head.event_id=randomUUID(),f=>f.start.event_id=randomUUID(),f=>f.head.kind='decision']){
    const f=await fixture()
    const result=await f.read(inspectInput,async()=>{change(f);return 'matched'})
    assert.deepEqual(Object.keys(result),['status'])
    assert.ok([403,423].includes(result.status))
  }
  const f=await fixture()
  assert.equal((await f.read(inspectInput,async()=>({raw:'excluded'}))).status,423)
})
test('The connection permits exactly two journal reads',()=>{
  const called=[]
  const channel=readChannel(()=>({expires:1000,call:op=>called.push(op)}))
  for(const name of ['project_delivery','decide_delivery','delivery_start','authorize_delivery','reserve_single'])
    assert.throws(()=>channel.call(name))
  channel.call('recovery_start')
  channel.call('recovery_head')
  assert.deepEqual(called,['recovery_start','recovery_head'])
})
test('Old tab, substituted attempt or extra provider data stops before lookup',async()=>{
  const f=await fixture()
  for(const delta of [{attemptId:undefined},{attemptId:'invalid'},{attemptId:randomUUID()},
    {attemptId:f.job.attemptIds[0]},{verified:true},{returnUrl:'https://example.invalid'},{action:'resume'}]){
    assert.equal((await f.read({...input,...delta})).status,423)
  }
  assert.deepEqual(f.calls,[])
})
test('A public prompt reports its type alone and never changes the outcome',async()=>{
  for(const kind of ['human','email','login','verification']){
    const f=await fixture()
    const result=await f.read(inspectInput,async()=>kind)
    assert.deepEqual(result,{status:200,prior:true,held:true,receiptPaused:true,tracking:'unverified',inspection:kind})
    assert.equal(f.job.dispatch.state,'uncertain')
  }
})

async function browserFixture(reason='uncertain'){
  const f=await fixture(reason),requests=[]
  const host={project:'https://fixture.invalid',board:createHash('sha256').update(url).digest('hex'),
    run:async request=>{
      requests.push(structuredClone(request))
      return request.mode==='close'?'closed':'ready'
    }}
  const command=(action,extra={})=>statusOnly({...input,attemptId:f.job.dispatch.id,action,...extra},
    f.store,x=>x===actor,()=>assert.fail('wrong browser'),host)
  return {...f,host,requests,command}
}

test('explicit blank operations use only the public job and a stable opaque server binding',async()=>{
  const f=await browserFixture()
  for(const mode of ['open','read','close']){
    const state=await f.command('browser-'+mode)
    assert.deepEqual(state,{status:200,held:true,prior:true,receiptPaused:true,tracking:'unverified',
      browser:mode==='close'?'closed':'ready'})
    const last=f.requests.at(-1)
    assert.deepEqual(last,{mode,binding:f.requests[0].binding,job:meta})
    assert.match(last.binding,/^[0-9a-f]{64}$/)
    assert.ok(!JSON.stringify(last).includes(actor))
  }
  f.host.project='https://second.invalid'
  await f.command('browser-read')
  assert.notEqual(f.requests[0].binding,f.requests.at(-1).binding)
  f.row.revision++
  await f.command('browser-read',{revision:f.row.revision})
  assert.notEqual(f.requests[3].binding,f.requests[4].binding)
  assert.equal(f.calls.length,20)
})
test('no host calls for unbound, waiting, resolved, unrelated, delegated or altered records',async()=>{
  for(const reason of ['waiting','confirmed']){
    const f=await browserFixture(reason)
    assert.equal((await f.command('browser-open')).status,423)
    assert.deepEqual(f.requests,[])
  }
  for(const change of [f=>f.store.account=()=>null,f=>f.store.candidate=()=>false,f=>f.host.project='',
    f=>f.host.board='unreviewed',f=>f.job.dispatch.initiatedBy=actor,f=>f.job.versions.at(-1).resume+=' edit',
    f=>f.row.data.automatedSubmissionsPaused=false,f=>f.head.kind='decision',f=>f.head.payload.outcome.reason='confirmed']){
    const f=await browserFixture()
    change(f)
    assert.ok([403,423].includes((await f.command('browser-open')).status))
    assert.deepEqual(f.requests,[])
  }
  const f=await browserFixture()
  for(const action of ['browser-launch','browser-submit','browser-resume','browser-focus','open','toString',['browser-open']])
    assert.equal((await f.command(action)).status,423)
  for(const extra of [{binding:'mine'},{url},{job:meta},{actor},{revision:95},{attemptId:randomUUID()},{sessionId:'local'}])
    assert.equal((await f.command('browser-open',extra)).status,423)
  assert.deepEqual(f.requests,[])
})
test('an opener cleans up on identity, journal or revision loss, using only the original binding',async()=>{
  for(const change of [f=>f.store.account=()=>null,f=>f.store.owner=()=>randomUUID(),
    f=>f.row.revision++,f=>f.job.description+=' change',f=>f.head.event_id=randomUUID(),
    f=>f.head.run_id=randomUUID(),f=>f.row.data.automatedSubmissionsPaused=false,
    ()=>{throw Error('no host response')}]){
    const f=await browserFixture()
    const run=f.host.run
    f.host.run=async request=>{
      const state=await run(request)
      if(request.mode==='open')change(f)
      return state
    }
    assert.ok([403,423].includes((await f.command('browser-open')).status))
    assert.deepEqual(f.requests.map(x=>x.mode),['open','close'])
    assert.deepEqual(f.requests[1],{...f.requests[0],mode:'close'})
  }
})
test('a browser label cannot assert a receipt, disclose data or start another operation',async()=>{
  for(const label of ['confirmed','waiting','unverified','http://example.invalid',{ready:true},false]){
    const f=await browserFixture()
    const run=f.host.run
    f.host.run=async request=>{await run(request);return label}
    assert.deepEqual(await f.command('browser-read'),{status:423})
    assert.deepEqual(f.requests.map(x=>x.mode),['read'])
  }
})

import {attendedBinding,attendedWindow} from './attended-window.mjs'
async function attached(reason='waiting'){
  const f=await fixture(reason)
  const project='fixture',controls={focus:0,reads:0,current:true,time:1}
  const base={...input,attemptId:f.job.dispatch.id}
  const details={...base,project,owner:member,start:f.start.event_id,digest:f.start.payload.reviewDigest}
  const binding=attendedBinding(details)
  const w=attendedWindow({binding,current:async()=>controls.current,
    expires:900001,now:()=>controls.time,focus:async()=>{controls.focus++;return true}})
  const host={project,board:createHash('sha256').update(url).digest('hex'),attended:cmd=>{
    controls.reads++
    assert.deepEqual(Object.keys(cmd).sort(),cmd.promptId?['binding','promptId']:['binding'])
    return w.read(cmd)
  }}
  const read=(delta={})=>statusOnly({...base,...delta},f.store,x=>x===actor,undefined,host)
  const focus=(promptId,delta={})=>read({action:'attended-focus',promptId,...delta})
  return {...f,w,host,controls,binding,details,read,focus}
}
test('a visible step on an existing run can be focused once, only the journal can confirm',async()=>{
  const f=await attached()
  const original=structuredClone(f.row)
  assert.equal(f.w.observe({type:'passive'}),true)
  assert.deepEqual((await f.read()).attended,{stage:'monitoring'})
  f.w.observe({type:'prompt'})
  const {promptId}= (await f.read()).attended
  assert.equal((await f.focus(randomUUID())).attended,undefined)
  const results=await Promise.all([f.focus(promptId),f.focus(promptId)])
  assert.equal(results.filter(x=>x.attended?.stage==='focused').length,1)
  assert.equal(f.controls.focus,1)
  assert.ok(results.every(x=>x.tracking==='waiting'))
  f.w.observe({type:'resumed'})
  f.w.observe({type:'waiting'})
  assert.deepEqual((await f.read()).attended,{stage:'waiting'})
  f.w.observe({type:'prompt'})
  const next=(await f.read()).attended.promptId
  assert.notEqual(next,promptId)
  assert.equal((await f.focus(promptId)).attended,undefined)
  assert.equal((await f.focus(next)).attended.stage,'focused')
  f.w.observe({type:'resumed'})
  f.w.observe({type:'confirmed'})
  const pending=await f.read()
  assert.equal(pending.tracking,'waiting')
  assert.equal(pending.attended,undefined)
  assert.deepEqual(f.row,original)
  const ok=await fixture('confirmed')
  Object.assign(f.head,ok.head,{run_id:f.start.run_id})
  assert.equal((await f.read()).tracking,'confirmed')
  assert.equal(f.controls.focus,2)
})
test('uncertain, completed and unconfigured records cannot attach or focus',async()=>{
  for(const reason of ['uncertain','confirmed']){
    const f=await attached(reason)
    assert.equal((await f.read()).attended,undefined)
    assert.equal((await f.focus(randomUUID())).status,423)
    assert.equal(f.controls.reads,0)
  }
  const f=await attached()
  delete f.host.attended
  assert.equal((await f.focus(randomUUID())).status,423)
  assert.equal((await f.read()).tracking,'waiting')
  assert.equal(f.controls.focus,0)
})
test('reject supplied binding, input, claims, empty and invalid prompts before host access',async()=>{
  const f=await attached()
  for(const extra of [{binding:f.binding},{code:'fiction'},{promptId:''},{promptId:[]},{url},{resume:true},{confirmed:true}]){
    assert.equal((await f.focus(randomUUID(),extra)).status,423)
  }
  for(const action of ['start','resumed','submit','focus','confirmed','attended-open']){
    assert.equal((await f.read({action})).status,423)
  }
  assert.equal(f.controls.reads,0)
  for(const attended of [{stage:'confirmed'},{stage:'prompt',promptId:'bad'},{stage:'focused',url}]){
    f.host.attended=async()=>attended
    assert.deepEqual(await f.read(),{status:423})
  }
})
test('session loss or expiry retires a pending handoff and prevents revival',async()=>{
  for(const field of ['current','time']){
    const f=await attached()
    f.w.observe({type:'prompt'})
    const {promptId}=(await f.read()).attended
    f.controls[field]=field==='time'?900001:false
    assert.equal((await f.focus(promptId)).attended,undefined)
    f.controls.current=true;f.controls.time=1
    assert.equal((await f.focus(promptId)).attended,undefined)
    assert.equal(f.controls.focus,0)
  }
})
test('the existing host and exact current record both have to match',async()=>{
  for(const key of ['project','owner','id','revision','attemptId','start','digest']){
    const f=await attached()
    const binding=attendedBinding({...f.details,[key]:key==='revision'?73:'different'})
    assert.equal(await f.w.read({binding}),null)
  }
  for(const mutate of [
    f=>f.row.revision++,f=>f.store.account=async()=>'other@example.invalid',
    f=>f.job.versions.at(-1).reviewedForm.answers[2]='changed',f=>f.row.data.jobs.push(f.job),
    f=>f.store.held=false,f=>f.row.data.automatedSubmissionsPaused=false,
    f=>f.host.board='b'.repeat(64),f=>f.head.event_id=randomUUID()
  ]){
    const f=await attached()
    f.w.observe({type:'prompt'})
    const {promptId}=(await f.read()).attended
    mutate(f)
    assert.ok([403,423].includes((await f.focus(promptId)).status))
    assert.equal(f.controls.focus,0)
  }
})
test('reject an in-flight change and prefer a terminal journal result over pending controls',async()=>{
  const f=await attached()
  f.host.attended=async()=>{f.row.revision++;return {stage:'monitoring'}}
  assert.equal((await f.read()).status,423)
  const g=await attached()
  const ok=await fixture('confirmed')
  g.host.attended=async()=>{Object.assign(g.head,ok.head,{run_id:g.start.run_id});return {stage:'prompt',promptId:randomUUID()}}
  const state=await g.read()
  assert.equal(state.tracking,'confirmed')
  assert.equal(state.attended,undefined)
})
test('declined and pending focus cannot report a successful handoff',async()=>{
  const binding='d'.repeat(64)
  const pending=Promise.withResolvers()
  const window=attendedWindow({binding,current:async()=>true,expires:1000,now:()=>1,
    focus:()=>pending.promise})
  window.observe({type:'prompt'})
  const original=await window.read({binding})
  const action=window.read({binding,promptId:original.promptId})
  assert.deepEqual(await window.read({binding}),original)
  pending.resolve(false)
  assert.equal(await action,null)
  assert.equal(await window.read({binding}),null)
  assert.equal(window.observe({type:'prompt'}),false)
})
test('the original page may clear a prompt during focus without losing a healthy session',async()=>{
  const binding='e'.repeat(64)
  const window=attendedWindow({binding,current:async()=>true,expires:1000,now:()=>1,
    focus:async()=>{window.observe({type:'resumed'});return false}})
  window.observe({type:'prompt'})
  const {promptId}=await window.read({binding})
  assert.deepEqual(await window.read({binding,promptId}),{stage:'monitoring'})
  assert.deepEqual(await window.read({binding}),{stage:'monitoring'})
})

const topFrame='c'.repeat(64),secondFrame='d'.repeat(64)
const topView={state:'ready',atTop:true,atBottom:false,width:960,height:600,image:'/9j/AAAA',frame:topFrame}
async function readingFixture(reason='uncertain'){
  const f=await browserFixture(reason)
  f.host.sessionBinding=()=>'a'.repeat(64)
  const views=[]
  f.host.view=async input=>{
    views.push(structuredClone(input))
    if(input.mode==='close')return {state:'closed'}
    if(input.mode==='scroll'&&input.direction==='down')return {...topView,atTop:false,atBottom:true,frame:secondFrame}
    return {...topView}
  }
  return {...f,views}
}

test('sealed question view uses only the public role and a separate session-scoped opaque binding',async()=>{
  const f=await readingFixture(),row=structuredClone(f.row)
  const original=await f.read()
  assert.equal(original.tracking,'unverified')
  assert.deepEqual(f.views,[])
  for(const [mode,extra] of [['open',{}],['read',{}],['scroll',{frame:topFrame,direction:'down'}],
    ['scroll',{frame:secondFrame,direction:'up'}],['close',{}]]){
    const result=await f.command('view-'+mode,extra)
    assert.equal(result.status,200)
    assert.equal(result.tracking,'unverified')
    assert.equal(result.view.state,mode==='close'?'closed':'ready')
    assert.deepEqual(f.views.at(-1),{mode,binding:f.views[0].binding,job:meta,...extra})
    assert.match(f.views[0].binding,/^[0-9a-f]{64}$/)
  }
  assert.deepEqual(f.row,row)
  assert.deepEqual(f.requests,[])
  await f.command('browser-read')
  assert.notEqual(f.views[0].binding,f.requests[0].binding)
  f.host.sessionBinding=()=>'b'.repeat(64)
  await f.command('view-read')
  assert.notEqual(f.views[0].binding,f.views.at(-1).binding)
  assert.equal(f.calls.every(x=>x==='start'||x==='head'),true)
})

test('no access for helper, expired session, changed or resolved attempt or edited approval',async()=>{
  for(const reason of ['waiting','confirmed','manual']){
    const f=await readingFixture(reason)
    assert.equal((await f.command('view-open')).status,423)
    assert.equal(f.views.length,0)
  }
  for(const change of [f=>f.host.sessionBinding=()=>null,f=>f.host.disconnected=()=>true,
    f=>f.store.owner=()=>null,f=>f.store.candidate=()=>false,f=>f.store.held=false,
    f=>f.host.board='different',f=>f.job.dispatch.initiatedBy=actor,f=>f.job.versions.at(-1).resume+=' edit',
    f=>f.job.versions.at(-1).reviewedForm.answers[4]='edit',f=>f.job.dispatch.answerCount=5,
    f=>f.head.run_id=randomUUID(),f=>f.row.revision++,f=>f.row.data.automatedSubmissionsPaused=false]){
    const f=await readingFixture()
    change(f)
    for(const action of ['view-open','view-read','view-close'])assert.ok([403,423].includes((await f.command(action)).status))
    assert.deepEqual(f.views,[])
  }
})

test('no arbitrary navigation, input, stale scroll, validation override or host fields',async()=>{
  const f=await readingFixture()
  for(const bad of [{frame:topFrame},{direction:'down'},{frame:'wrong',direction:'up'},
    {frame:topFrame,direction:'next'},{frame:topFrame,direction:'up',x:1}]){
    assert.equal((await f.command('view-scroll',bad)).status,423)
  }
  for(const extra of [{job:meta},{url},{selector:'a'},{x:1,y:1},{binding:topFrame},{digest},{answers},{attemptId:randomUUID()}])
    assert.equal((await f.command('view-open',extra)).status,423)
  for(const action of ['view-fill','view-click','view-send','view-resume','view-confirm'])assert.equal((await f.command(action)).status,423)
  assert.deepEqual(f.views,[])
  f.host.view=async()=>topView
  assert.equal((await f.command('view-scroll',{direction:'down',frame:topFrame})).status,423)
  assert.equal((await f.command('view-close')).status,423)
  for(const reply of [{...topView,html:'hidden'},{...topView,answers},{...topView,width:1},{...topView,image:'http://invalid'},
    {...topView,image:'/9j/'+'A'.repeat(300000)},{state:'confirmed'},{state:'verification',image:topView.image}]){
    f.host.view=async()=>reply
    assert.equal((await f.command('view-read')).status,423)
  }
  for(const state of ['changed','verification','unavailable','inactive']){
    f.host.view=async()=>({state})
    const r=await f.command('view-read')
    assert.deepEqual(r.view,{state})
    assert.equal(r.tracking,'unverified')
  }
})

test('access, session, revision, journal or connection loss while opening discards the frame and closes only the original',async()=>{
  for(const change of [f=>f.store.candidate=()=>false,f=>f.host.sessionBinding=()=>'e'.repeat(64),
    f=>f.host.disconnected=()=>true,f=>f.row.revision++,f=>f.head.event_id=randomUUID(),
    f=>f.job.dispatch.state='running',f=>f.job.versions.at(-1).reviewedForm.answers[3]='edit',
    ()=>{throw Error('host failure')}]){
    const f=await readingFixture(),run=f.host.view
    f.host.view=async request=>{
      const view=await run(request)
      if(request.mode==='open')change(f)
      return view
    }
    const result=await f.command('view-open')
    assert.ok([403,423].includes(result.status))
    assert.equal(result.view,undefined)
    assert.deepEqual(f.views.map(x=>x.mode),['open','close'])
    assert.deepEqual(f.views[1],{...f.views[0],mode:'close'})
  }
})

test('read committed start, dispatch, result and insertion on one clock, independent of worker skew',async()=>{
  const f=await fixture('confirmed')
  f.start.recorded_at='2025-08-01T19:59:59.999746-04:00'
  f.head.payload.dispatchMs=Date.parse(at)-1
  f.head.recorded_at='2025-08-02T00:00:04.000023+00:00'
  assert.equal((await f.read()).tracking,'confirmed')
  for(const change of [
    g=>delete g.start.recorded_at,g=>delete g.head.recorded_at,
    g=>g.start.recorded_at='bad',g=>g.head.recorded_at=null,
    g=>g.head.payload.dispatchMs=Date.parse(at)-1,
    g=>g.head.payload.dispatchMs=Date.parse(finishedAt)+1,
    g=>g.head.recorded_at=new Date(Date.parse(finishedAt)-1).toISOString(),
    g=>g.head.payload.workerAt='invalid',g=>g.head.payload.outcome.responses[2].answer='changed'
  ]){
    const g=await fixture('confirmed')
    change(g)
    assert.equal((await g.read()).tracking,'unverified')
  }
})

test('A later decision cannot open a blank verification check for an earlier result',async()=>{
  const f=await fixture()
  f.head.kind='decision'
  assert.equal((await f.read()).tracking,'unverified')
  assert.equal((await f.read(inspectInput)).status,423)
  assert.equal(f.calls.includes('inspect'),false)
})

test('only the signed-in applicant can read the original live page, independently of saved views',async()=>{
  const f=await readingFixture(),saved=structuredClone(f.row)
  const live=[]
  f.host.live=async cmd=>{
    live.push(structuredClone(cmd))
    if(cmd.mode==='close')return {state:'closed'}
    return cmd.mode==='scroll'?{...topView,atTop:false,frame:secondFrame}:topView
  }
  await f.read()
  await f.command('view-read')
  assert.equal(live.length,0)
  for(const [mode,extra] of [['open',{}],['read',{}],['scroll',{direction:'down',frame:topFrame}],['close',{}]]){
    const r=await f.command('live-'+mode,extra)
    assert.deepEqual(Object.keys(r).sort(),['held','live','prior','receiptPaused','status','tracking'])
    assert.equal(r.tracking,'unverified')
    assert.equal(r.live.state,mode==='close'?'closed':'ready')
    assert.deepEqual(live.at(-1),{mode,job:meta,binding:live[0].binding,...extra})
    assert.match(live[0].binding,/^[a-f0-9]{64}$/)
  }
  assert.notEqual(live[0].binding,f.views[0].binding)
  f.host.sessionBinding=()=>'b'.repeat(64)
  await f.command('live-read')
  assert.notEqual(live[0].binding,live.at(-1).binding)
  f.row.revision++
  await f.command('live-read',{revision:f.row.revision})
  assert.notEqual(live.at(-2).binding,live.at(-1).binding)
  f.row.revision--
  assert.deepEqual(f.row,saved)
  assert.deepEqual(f.requests,[])
  assert.equal(f.calls.every(s=>s==='start'||s==='head'),true)
})

test('live inspection never accepts input, resumes a pending attempt or sends prompt contents',async()=>{
  for(const reason of ['waiting','confirmed','manual']){
    const f=await readingFixture(reason)
    f.host.live=f.host.view
    assert.equal((await f.command('live-open')).status,423)
    assert.deepEqual(f.views,[])
  }
  for(const change of [f=>f.store.candidate=()=>false,f=>f.store.account=()=>null,f=>f.job.dispatch.initiatedBy=actor,
    f=>f.row.data.automatedSubmissionsPaused=false,f=>f.host.sessionBinding=()=>null,f=>f.host.board='changed',
    f=>f.row.revision++,f=>f.job.versions.at(-1).reviewedForm.answers[2]='edit',f=>f.head.event_id=null]){
    const f=await readingFixture()
    f.host.live=f.host.view
    change(f)
    assert.ok([403,423].includes((await f.command('live-open')).status))
    assert.deepEqual(f.views,[])
  }
  const f=await readingFixture()
  f.host.live=f.host.view
  for(const action of ['live-fill','live-click','live-submit','live-type','live-focus','live-verify','live-resume'])
    assert.equal((await f.command(action)).status,423)
  for(const extra of [{url},{actor},{promptId:topFrame},{binding:topFrame},{answers},{job:meta},{frame:topFrame}])
    assert.equal((await f.command('live-open',extra)).status,423)
  for(const extra of [{direction:'down'},{frame:topFrame,direction:'right'},{frame:topFrame,direction:'up',x:1}])
    assert.equal((await f.command('live-scroll',extra)).status,423)
  assert.deepEqual(f.views,[])
  for(const state of ['human','email','login','verification','changed','unavailable','inactive']){
    f.host.live=async()=>({state})
    assert.deepEqual((await f.command('live-read')).live,{state})
    f.host.live=async()=>({...topView,state})
    assert.equal((await f.command('live-read')).status,423)
  }
  f.host.live=async()=>topView
  assert.equal((await f.command('live-scroll',{frame:topFrame,direction:'down'})).status,423)
})

test('loss during live open discards the image and closes only the original binding',async()=>{
  for(const change of [f=>f.host.sessionBinding=()=>secondFrame,f=>f.store.account=()=>null,
    f=>f.head.event_id=randomUUID(),f=>f.row.revision++,f=>f.host.disconnected=()=>true]){
    const f=await readingFixture()
    f.host.live=async cmd=>{
      const reply=await f.host.view(cmd)
      if(cmd.mode==='open')change(f)
      return reply
    }
    const r=await f.command('live-open')
    assert.deepEqual(Object.keys(r),['status'])
    assert.ok([403,423].includes(r.status))
    assert.deepEqual(f.views.map(x=>x.mode),['open','close'])
    assert.deepEqual(f.views.at(-1),{...f.views[0],mode:'close'})
  }
})

test('a refresh or scroll result cannot outlive its session, exact result or held review',async()=>{
  for(const action of ['live-read','live-scroll']){
    for(const lose of [f=>f.head.event_id=randomUUID(),f=>f.host.sessionBinding=()=>topFrame,
        f=>f.store.owner=()=>randomUUID(),f=>f.row.data.automatedSubmissionsPaused=false,
        f=>f.job.versions[0].resume+=' edited',f=>f.host.disconnected=()=>true]){
      const f=await readingFixture()
      f.host.live=async cmd=>{
        const frame=await f.host.view(cmd)
        lose(f)
        return frame
      }
      const r=await f.command(action,action==='live-read'?{}:{frame:topFrame,direction:'down'})
      assert.deepEqual(Object.keys(r),['status'])
      assert.ok([403,423].includes(r.status))
      assert.equal(f.views.length,1)
    }
  }
})

import {viewerMessage,viewerReply} from './viewer-state.mjs'
const endpoint='https://sb-fake-only.vercel.run'
const grant={state:'ready',origin:endpoint,ticket:'e'.repeat(64)}
async function temporary(reason='uncertain'){
  const f=await readingFixture(reason),commands=[]
  f.host.viewer=async request=>{
    commands.push(request)
    return request.mode==='close'?{state:'closed'}:grant
  }
  return {...f,commands}
}
test('temporary viewer grants scope only to a verified applicant sign-in on an exact locked review',async()=>{
  const f=await temporary(),before=structuredClone(f.row)
  assert.equal((await f.read()).viewer,undefined)
  assert.deepEqual(f.commands,[])
  for(const mode of ['open','renew','close']){
    const state=await f.command('viewer-'+mode)
    assert.deepEqual(state,{status:200,prior:true,held:true,receiptPaused:true,tracking:'unverified',
      viewer:mode==='close'?{state:'closed'}:grant})
    assert.match(f.commands[0].binding,/^[a-f0-9]{64}$/)
    assert.deepEqual(f.commands.at(-1),{mode,binding:f.commands[0].binding,job:meta})
  }
  await f.command('view-open')
  assert.notEqual(f.views[0].binding,f.commands[0].binding)
  f.host.sessionBinding=()=>secondFrame
  await f.command('viewer-renew')
  assert.notEqual(f.commands.at(-1).binding,f.commands[0].binding)
  assert.deepEqual(before,f.row)
  assert.ok(f.calls.every(c=>['start','head'].includes(c)))
  assert.deepEqual(f.requests,[])
})
test('stale and unauthorized viewer requests cannot reach the temporary host',async()=>{
  for(const reason of ['waiting','confirmed','manual']){
    const f=await temporary(reason)
    assert.equal((await f.command('viewer-open')).status,423)
    assert.deepEqual(f.commands,[])
  }
  for(const lose of [f=>f.store.candidate=()=>false,f=>f.host.sessionBinding=()=>null,f=>f.store.account=()=>null,
    f=>f.job.dispatch.initiatedBy=actor,f=>f.host.disconnected=()=>true,f=>f.host.board='other',
    f=>f.row.revision++,f=>f.row.data.automatedSubmissionsPaused=false,f=>f.job.versions.at(-1).resume+=' edited',
    f=>f.head.event_id=null,f=>f.job.versions.at(-1).reviewedForm.answers[1]='changed']){
    const f=await temporary()
    lose(f)
    for(const action of ['viewer-open','viewer-renew'])assert.ok([403,423].includes((await f.command(action)).status))
    assert.deepEqual(f.commands,[])
  }
  const f=await temporary()
  for(const action of ['viewer-click','viewer-verify','viewer-send','viewer-scroll','viewer-point','viewer-input'])
    assert.equal((await f.command(action)).status,423)
  for(const extra of [{url},{origin:endpoint},{ticket:grant.ticket},{binding:topFrame},{frame:topFrame},{job:meta},{x:1},{code:'fiction'}])
    assert.equal((await f.command('viewer-renew',extra)).status,423)
  assert.deepEqual(f.commands,[])
})
test('open and renewal discard a ticket and shut down the original viewer on loss',async()=>{
  for(const mode of ['open','renew']){
    for(const change of [f=>f.host.sessionBinding=()=>secondFrame,f=>f.store.account=()=>null,
      f=>f.head.event_id=randomUUID(),f=>f.row.revision++,f=>f.host.disconnected=()=>true,
      f=>f.row.data.automatedSubmissionsPaused=false,f=>f.job.versions.at(-1).resume+=' edited']){
      const f=await temporary(),invoke=f.host.viewer
      f.host.viewer=async arg=>{
        const value=await invoke(arg)
        if(arg.mode===mode)change(f)
        return value
      }
      const result=await f.command('viewer-'+mode)
      assert.deepEqual(Object.keys(result),['status'])
      assert.ok([403,423].includes(result.status))
      assert.deepEqual(f.commands,[{mode,binding:f.commands[0].binding,job:meta},{...f.commands[0],mode:'close'}])
    }
  }
})
test('only the issued origin and child window can acknowledge a ticket',async()=>{
  const frame={},event={data:{type:'ascend-viewer-active'},source:frame,origin:endpoint}
  assert.equal(viewerMessage(event,frame,endpoint),'active')
  assert.equal(viewerMessage({...event,data:{type:'ascend-viewer-stopped'}},frame,endpoint),'stopped')
  for(const delta of [{source:{}},{origin:'null'},{origin:'https://sb-other.vercel.run'},
    {data:{...event.data,token:'sample'}},{data:{type:'submit'}},{data:null}]){
    assert.equal(viewerMessage({...event,...delta},frame,endpoint),null)
  }
  for(const origin of [endpoint+'/',endpoint+'?ticket=x',endpoint+'.invalid',endpoint+':443',
    'http://sb-test.vercel.run','https://sb-a.b.vercel.run','https://user@sb-test.vercel.run','null']){
    assert.equal(viewerReply({...grant,origin},'open'),false)
    assert.equal(viewerMessage({...event,origin},frame,origin),null)
  }
  assert.equal(viewerReply(grant,'close'),false)
  for(const result of [{...grant,frame:topFrame},{...grant,ticket:'A'.repeat(64)},{...grant,state:'email'},
    {state:'confirmed'},{state:'login',image:'fiction'},null]){
    const f=await temporary()
    f.host.viewer=async()=>result
    assert.deepEqual(await f.command('viewer-open'),{status:423})
  }
})
test('check the retained viewer only on an explicit command, no document ID or packet on the wire',async()=>{
  const f=await temporary(),snapshot=structuredClone(f.row),proofs=[]
  f.host.proof=async req=>{
    proofs.push(req)
    return {state:'attached',documentId:secondFrame,origin:endpoint}
  }
  await f.read()
  await f.command('viewer-open')
  await f.command('viewer-renew')
  assert.equal(proofs.length,0)
  for(const extra of [{doc:'fake'},{documentId:topFrame},{version:1},{guard:true},{submit:true},{origin:endpoint},{answers:[]}]){
    assert.equal((await f.command('viewer-check',extra)).status,423)
  }
  const result=await f.command('viewer-check')
  assert.deepEqual(result,{status:200,prior:true,held:true,receiptPaused:true,tracking:'unverified',
    viewer:{state:'held',origin:endpoint}})
  assert.deepEqual(proofs,[{binding:f.commands[0].binding,job:meta}])
  assert.deepEqual(f.commands.map(x=>x.mode),['open','renew'])
  assert.deepEqual(f.row,snapshot)
  assert.ok(f.calls.every(c=>['start','head'].includes(c)))
  assert.deepEqual(f.requests,[])
})
test('a missing, changed, expired or foreign connection cannot become a successful check',async()=>{
  for(const reason of ['waiting','manual','confirmed']){
    const f=await temporary(reason)
    let called=false
    f.host.proof=async()=>{called=true}
    assert.equal((await f.command('viewer-check')).status,423)
    assert.equal(called,false)
  }
  const f=await temporary()
  const value={state:'attached',documentId:secondFrame,origin:endpoint}
  assert.equal((await f.command('viewer-check')).status,423)
  for(const delta of [{state:'held'},{ticket:grant.ticket},{origin:endpoint+'.invalid'},{documentId:'x'},{mode:'open'}]){
    f.host.proof=async()=>({...value,...delta})
    assert.equal((await f.command('viewer-check')).status,423)
  }
  f.host.proof=async()=>({state:'unavailable'})
  assert.deepEqual((await f.command('viewer-check')).viewer,{state:'unavailable'})
  assert.deepEqual(f.commands,[])
  for(const change of [x=>x.host.sessionBinding=()=>secondFrame,x=>x.store.account=()=>null,
    x=>x.head.event_id=randomUUID(),x=>x.row.revision++,x=>x.host.disconnected=()=>true,
    x=>x.row.data.automatedSubmissionsPaused=false,x=>x.job.versions.at(-1).resume+=' edit']){
    const x=await temporary()
    x.host.proof=async()=>{change(x);return value}
    const result=await x.command('viewer-check')
    assert.deepEqual(Object.keys(result),['status'])
    assert.ok([403,423].includes(result.status))
    assert.deepEqual(x.commands,[])
  }
})
