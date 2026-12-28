import {historyItems} from './history-check.mjs'
// Fictional sessions and in-memory RPC responses only. No browser or external calls.
import assert from 'node:assert/strict'
import test from 'node:test'
import {deliverSingle,reconcile,workspaceStore,deliver} from './application-service.mjs'
import {singleApproval} from './delivery.mjs'
import {journal} from './attempt-journal.mjs'
import {requestBudget} from './delivery-budget.mjs'
import {blankJob,workspace,saveJob,weekCount,today} from './workflow.mjs'
import {submissionHold,workspacePaused} from './submission-pause.mjs'

const actor='reviewer@example.invalid',owner=crypto.randomUUID()
const role={...blankJob(),url:'https://job-boards.greenhouse.io/fiction/jobs/12345',company:'Fiction Tools',
  title:'Analyst',location:'US remote',descriptionKind:'full',description:'Review inventory reports. '.repeat(24),
  resume:'JULES RIVER\n202.555.0166 | '+actor+'\n'+'Checked monthly inventory. '.repeat(14)}
const contact=[{question:'First name',answer:'Jules'},{question:'Last name',answer:'River'},{question:'Email',answer:actor}]
function credential(role){
  const claims={role,sub:owner,exp:Math.floor(Date.now()/1000)+600}
  return 'fiction.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.fixture'
}
async function fixture(fault=''){
  const data=saveJob(workspace({jobs:[],automatedSubmissionsPaused:false}),role,actor,'approve')
  const job=data.jobs[0],id=job.id,digest='a'.repeat(64),answers=['Reconciled sample ledgers.']
  const screen={digest,answers,at:Date.now(),letter:false}
  job.versions.at(-1).reviewedForm={jobId:id,version:1,digest,letter:false,answers:[...answers]}
  const input=await singleApproval(job,{intent:'apply-now',approval:'approve-and-apply',id,
    version:1,revision:7,email:actor,destination:role.url,screen})
  const state={row:{revision:7,data},events:[],posts:0,checks:0,authorizations:0,projections:0,results:0,now:0,fault}
  const budget=requestBudget(()=>state.now)
  const rpc=async(url,options)=>{
    const op=url.split('/').at(-1),arg=JSON.parse(options.body)
    const {events,row,fault}=state
    assert.equal(arg.member_id,owner)
    const ok=value=>Response.json(value?[value]:[])
    if(op==='delivery_pin')return ok({pin:crypto.randomUUID()})
    if(op.endsWith('_head'))return ok(events.findLast(e=>e.destination===arg.target))
    if(op.endsWith('_start'))return ok(events.find(e=>e.run_id===arg.attempt&&e.kind==='start'))
    if(op==='reserve_delivery'){
      if(row.revision!==arg.expected||events.length)return ok()
      state.row={revision:row.revision+1,data:arg.proposed}
      events.push(arg.entry)
      if(fault==='lost start')throw Error('lost start')
      return ok(arg.entry)
    }
    if(op==='authorize_delivery'){
      if(events.length!==1||events[0].event_id!==arg.evidence||events[0].run_id!==arg.attempt||state.authorizations)return ok()
      state.authorizations++
      if(fault==='lost permission')throw Error('lost')
      return ok({authorized:fault!=='revoked pin',dispatch_ms:Date.now()})
    }
    if(op==='delivery_result'||op==='decide_delivery'){
      if(op==='delivery_result')state.results++
      if(fault==='outage')throw Error('offline')
      if(events.length+1!==arg.entry.seq||events[0].run_id!==arg.entry.run_id)return ok()
      events.push(arg.entry)
      if(fault==='lost result')throw Error('ack lost')
      return ok(arg.entry)
    }
    if(op==='project_reserved'||op==='project_delivery'){
      state.projections++
      if(fault==='conflict'||row.revision!==arg.expected)return ok()
      if(fault==='read error')throw Error('unavailable')
      state.row={revision:row.revision+1,data:arg.proposed}
      return ok({revision:state.row.revision})
    }
    throw Error('unexpected operation')
  }
  function session(role='ascend_delivery'){
    const log=journal('https://storage.invalid','fixture',credential(role),rpc,()=>4000,()=>owner)
    return {log,candidate:id=>id===owner,account:async()=>actor,
      async history(){
        if(state.fault==='history'&&state.events.length)throw Error('unavailable')
        return historyItems(owner,[],0)
      },
      read:async()=>structuredClone(state.row),
      reserveStart:(revision,data,event,pin)=>log.reserve(owner,revision,data,event,pin),
      write:(revision,data,evidence)=>log.project(owner,revision,data,evidence)}
  }
  const question=fault.startsWith('widget')?
    {key:'question_1',label:'Choose a project',kind:'combo',choices:[answers[0],'Sample B']}:
    {key:'question_1',label:'Describe a project',kind:'text',choices:[]}
  const inspect=async()=>{state.checks++;return {screen:true,questions:[question],at:Date.now(),letter:false,
    literalMultipart:fault==='widget missing'?undefined:fault!=='widget hidden',digest:state.fault==='changed'?'b'.repeat(64):digest}}
  async function browser({target},guard){
    await guard()
    const receipt={reason:'confirmed',letter:false,contact,
      responses:[{question:question.label,answer:target.screen.answers[0]}]}
    if(state.fault==='missing authorization')return receipt
    if(state.fault==='pause')state.row.data.automatedSubmissionsPaused=true
    if(state.fault==='mutate')state.row.data.jobs[0].versions[0].reviewedForm.answers[0]='Edited'
    await guard.final()
    if(state.fault==='late')state.now=46000
    if(!guard.budget.canSend())throw Error('no permission')
    state.posts++
    if(state.fault==='double click')await guard.final()
    if(state.fault==='interrupted')throw Error('lost')
    if(state.fault==='wrong answer')receipt.responses[0].answer='Changed'
    if(state.fault==='wrong contact')receipt.contact=[]
    return receipt
  }
  if(['widget hidden','widget missing'].includes(fault))browser.verifiesLiteralMultipart=true
  const run=(changes={},member=owner)=>deliverSingle(session(),{...input,...changes},actor,browser,budget,member,inspect)
  const sync=(extra={})=>reconcile(session(),{id,intent:'sync-receipt',runId:state.events[0].run_id,...extra},actor)
  const resolve=(decision,extra={})=>reconcile(session('ascend_recovery'),{id,intent:'resolve-attempt',runId:state.events[0].run_id,
    revision:state.row.revision,version:1,decision,...extra},actor,Date.now()+150000)
  return {state,input,run,sync,resolve,session}
}
test('held factory and legacy entry cannot submit or access the network',async()=>{
  assert.equal(submissionHold,true)
  assert.equal(workspacePaused(workspace()),true)
  let calls=0
  const store=workspaceStore('https://storage.invalid','fixture','Bearer fixture',()=>{calls++})
  assert.equal(await store.reserveStart(1,{automatedSubmissionsPaused:false}),null)
  assert.equal((await deliver(store,{},actor,()=>{calls++})).status,409)
  assert.equal(calls,0)
})
test('only one concurrent request reserves, records reviewed answers and credits exactly once',async()=>{
  const {state,run,sync}=await fixture()
  assert.deepEqual((await Promise.all([run(),run()])).map(x=>x.status).sort(),[200,409])
  assert.equal(state.posts,1)
  assert.equal(state.authorizations,1)
  assert.equal(state.events.length,2)
  assert.equal((await sync()).reason,'confirmed')
  assert.equal((await run()).status,409)
  assert.equal(state.posts,1)
  assert.equal(weekCount(state.row.data.jobs),1)
  const v=state.row.data.jobs[0].versions[0]
  assert.deepEqual(v.contact,contact)
  assert.equal(v.responses[0].answer,v.reviewedForm.answers[0])
  assert.equal(v.submittedAt,state.events[1].payload.at)
})
test('receipt survives three failed projections and reload without replaying employer delivery',async()=>{
  for(const fault of ['conflict','read error']){
    const {state,run,sync}=await fixture(fault)
    assert.deepEqual(await run(),{status:202,reason:'pending'})
    assert.equal(state.projections,3)
    assert.equal(state.row.data.jobs[0].status,'Approved')
    state.fault=''
    state.row.revision++
    state.row.data.goal.max=77
    assert.equal((await sync({reason:'confirmed'})).status,400)
    assert.equal((await sync()).reason,'confirmed')
    assert.equal(state.row.data.goal.max,77)
    assert.equal(state.posts,1)
    assert.equal(weekCount(state.row.data.jobs),1)
    assert.equal((await sync()).reason,'confirmed')
    assert.equal(state.projections,4)
  }
})
test('answer, letter, actor, digest, request and workspace gates run before reservation',async()=>{
  const {run,input,state}=await fixture()
  for(const edit of [{email:'different@example.invalid'},{scope:'batch'},{retryRunId:'prior'},
    {reason:'confirmed'},{screen:{...input.screen,letter:true}},{screen:{...input.screen,answers:['Other']}},
    {version:2},{revision:6},{destination:role.url+'9'},{reviewDigest:'e'.repeat(64)}]){
    assert((await run(edit)).status>=400)
  }
  assert.equal((await run({},crypto.randomUUID())).status,403)
  state.row.data.automatedSubmissionsPaused=true
  assert.equal((await run()).status,423)
  assert.equal(state.events.length+state.posts+state.checks,0)
})
test('inspection changes, pause, history failure, revoked pin, budget or late edit prevent POST',async()=>{
  for(const fault of ['changed','pause','history','revoked pin','late','mutate','missing authorization','lost permission']){
    const {state,run}=await fixture(fault)
    const result=await run()
    assert.notEqual(result.reason,'confirmed',fault)
    assert.equal(state.posts,0,fault)
    assert.equal(weekCount(state.row.data.jobs),0)
  }
})
test('no lost-ack replay, missing result never presented as confirmed or pending',async()=>{
  for(const fault of ['lost start','outage','lost result']){
    const {state,run,sync}=await fixture(fault)
    if(fault==='lost result'){
      assert.equal((await run()).reason,'confirmed')
      assert.equal(state.results,1)
    }else{
      await assert.rejects(run(),/storage unavailable/i)
      assert.equal((await sync()).status,409)
      assert.equal(state.results,fault==='outage'?3:0)
    }
    assert.equal((await run()).status,409)
    assert.equal(state.posts,fault==='lost start'?0:1)
  }
})
test('ambiguous or mismatched receipts stay locked after editing, replay or role recreation',async()=>{
  for(const fault of ['interrupted','wrong answer','wrong contact','double click']){
    const {state,run}=await fixture(fault)
    const original=structuredClone(state.row.data.jobs[0])
    assert.equal((await run()).reason,'uncertain')
    assert.equal(weekCount(state.row.data.jobs),0)
    assert.equal(state.row.data.jobs[0].attemptIds[0],state.events[0].run_id)
    state.row.data.jobs[0]=original
    assert.equal((await run({revision:state.row.revision})).status,409)
    assert.equal(state.posts,1)
  }
})
test('manual decisions retain the original attempt, require evidence, and never authorize a retry',async()=>{
  for(const decision of ['received','undelivered','unresolved']){
    const {state,run,resolve}=await fixture('interrupted')
    await run()
    state.row.data.automatedSubmissionsPaused=true
    state.row.revision++
    const extra=decision==='unresolved'?{}:{evidence:'portal'}
    if(decision!=='unresolved')assert.equal((await resolve(decision)).status,400)
    if(decision==='received')extra.appliedOn=today(new Date(state.events[0].payload.run.at))
    assert.equal((await resolve(decision,extra)).reason,decision)
    assert.deepEqual(state.events.map(e=>e.kind),['start','result','decision'])
    assert.equal(weekCount(state.row.data.jobs),decision==='received'?1:0)
    assert.equal((await run({revision:state.row.revision})).status,423)
    assert.equal(state.posts,1)
  }
})

test('a menu label alone or a denied literal form cannot reach reservation',async()=>{
  for(const fault of ['widget untrusted','widget hidden','widget missing']){
    const {run,state}=await fixture(fault)
    assert.equal((await run()).status,422)
    assert.equal(state.checks,1)
    assert.equal(state.events.length+state.posts,0)
  }
})

test('decision cannot append without an explicit paused workspace, even after the waiting period',async()=>{
  const {run,state,resolve}=await fixture('interrupted')
  await run()
  for(const paused of [false,undefined,null,'true',1]){
    state.row.data.automatedSubmissionsPaused=paused
    assert.equal((await resolve('unresolved')).status,423)
    assert.equal(state.events.length,2)
  }
  state.row.data.automatedSubmissionsPaused=true
  assert.equal((await resolve('unresolved')).reason,'unresolved')
  assert.equal((await resolve('unresolved')).reason,'unresolved')
  assert.equal(state.events.length,3)
  assert.equal((await resolve('undelivered',{evidence:'employer'})).reason,'undelivered')
  assert.equal(state.events.length,4)
  assert.equal(state.posts,1)
})
test('six reviewed answers on an unverified Greenhouse layout stop before reservation',async()=>{
  const {input,state}=await fixture()
  const data=state.row.data,job=data.jobs[0]
  const answers=['United States +1','Fiction City, FL','Example one','Example two','Sample','Yes']
  const questions=['dial','city','textarea','textarea','text','combo'].map((kind,i)=>({
    key:'field_'+i,label:'Fictional field '+i,kind,choices:i===0?[answers[0]]:i===5?['Yes','No']:[]
  }))
  job.versions[0].reviewedForm.answers=answers.slice()
  const approved=await singleApproval(job,{...input,screen:{...input.screen,answers}})
  const log={pin:async()=>crypto.randomUUID(),head:async()=>null}
  let reservations=0,inspections=0,sends=0
  const store={log,account:async()=>actor,candidate:id=>id===owner,history:async()=>historyItems(owner,[],0),
    read:async()=>structuredClone(state.row),reserveStart:async()=>{reservations++}}
  const sender=async()=>{sends++}
  sender.verifiesLiteralMultipart=true
  for(const literalMultipart of [false,undefined]){
    const inspect=async()=>{inspections++;return {screen:true,letter:false,at:Date.now(),questions,
      literalMultipart,digest:input.screen.digest}}
    const result=await deliverSingle(store,approved,actor,sender,requestBudget(),owner,inspect)
    assert.equal(result.status,422)
    assert.match(result.error,/employer site/)
  }
  assert.equal(inspections,2)
  assert.equal(reservations+sends,0)
  assert.deepEqual(job.versions[0].reviewedForm.answers,answers)
})

// Keep the real destination out of the fixture. Only this fresh service import
// pins the synthetic URL. The default service must still reject that URL.
async function fictionalService(){
  const {registerHooks}=await import('node:module')
  const {createHash}=await import('node:crypto')
  const hash=createHash('sha256').update(role.url).digest('hex')
  const entry=new URL('./application-service.mjs?fictional',import.meta.url).href
  const menus=new URL('./greenhouse-menus.mjs',import.meta.url).href
  const hook=registerHooks({
    resolve(id,context,next){
      if(context.parentURL===entry&&id==='./greenhouse-menus.mjs'){
        const code="import {menuLayout as layout} from '"+menus+"';export const menuLayout=(t,r)=>layout(t,r,'"+hash+"')"
        return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(code)}
      }
      return next(id,context)
    }
  })
  try{return (await import(entry)).deliverSingle}finally{hook.deregister()}
}
test('two-step transport requires a pinned inspection, two checks and an affirmative receipt',async t=>{
  const {reviewedQuestions:digest}=await import('./greenhouse-menus.mjs')
  const deliverFixture=await fictionalService()
  const before=['other board','old approval','wrong reviewer','menu only','unverified menus','verification dependency','no capable sender','client flag']
  const between=['pause','history','version','account','start','expired','duplicate gate','skip gate']
  for(const fault of [...before,...between,'no evidence','missing phone','lost response','confirmed']){
    await t.test(fault,async()=>{
      const {input,state,session}=await fixture(),store=session()
      const job=state.row.data.jobs[0]
      const answers=['United States +1','Fiction City, FL','Process','SQL','Sample','Yes']
      const questions=['dial','city','textarea','textarea','text','combo'].map((kind,i)=>({
        key:'field_'+i,label:'Fictional field '+i,kind,choices:i===0?[answers[0]]:i===5?['Yes','No']:[]
      }))
      Object.assign(job.versions[0].reviewedForm,{digest,answers:[...answers]})
      if(fault==='wrong reviewer')job.versions[0].approvedBy='helper@example.invalid'
      const approved=await singleApproval(job,{...input,screen:{...input.screen,digest,answers}})
      if(fault==='old approval')delete job.versions[0].reviewedForm
      if(fault==='client flag')approved.twoStepReady=true
      const inspect=async()=>({screen:true,letter:false,at:Date.now(),questions,digest,literalMultipart:false,
        verificationRequired:fault==='verification dependency',menusCheckedOffline:fault!=='unverified menus',twoStepReady:fault!=='menu only'})
      let uploads=0,posts=0
      const send=async({twoStep,docs},guard)=>{
        if(!twoStep)throw Error('Expected a guarded upload')
        await guard.final()
        if(!guard.budget.canSend())throw Error('Upload held')
        uploads++
        if(fault==='pause')state.row.data.automatedSubmissionsPaused=true
        if(fault==='history')state.fault='history'
        if(fault==='version')state.row.data.jobs[0].versions[0].reviewedForm.answers[1]='Other, FL'
        if(fault==='account')store.account=async()=>'different@example.invalid'
        if(fault==='start')store.log.start=async()=>null
        if(fault==='expired')state.now=46000
        if(fault!=='skip gate'){
          await guard.beforeApplication()
          if(fault==='duplicate gate')await guard.beforeApplication()
          if(!guard.budget.canSend())throw Error('Application held')
          posts++
        }
        if(fault==='lost response')throw Error('Unconfirmed')
        return {reason:'confirmed',receiptVerified:fault!=='no evidence',letter:false,
          contact:fault==='missing phone'?contact:[...contact,{question:'Phone',answer:docs.phone}],
          responses:questions.map((q,i)=>({question:q.label,answer:answers[i]}))}
      }
      send.verifiesGreenhouseTwoStep=fault!=='no capable sender'
      const service=fault==='other board'?deliverSingle:deliverFixture
      const run=()=>service(store,approved,actor,send,requestBudget(()=>state.now),owner,inspect)
      const result=await run()
      if(before.includes(fault)){
        assert.equal(result.status,fault==='client flag'?400:fault==='old approval'?409:422)
        assert.equal(state.events.length+uploads+posts,0)
        return
      }
      assert.equal(uploads,1)
      assert.equal(posts,between.includes(fault)?0:1)
      assert.equal(state.events[1].payload.outcome.reason,fault==='confirmed'?'confirmed':'uncertain')
      assert.equal(weekCount(state.row.data.jobs),Number(fault==='confirmed'))
      assert.notEqual((await run()).status,200)
      assert.equal(state.authorizations,1)
      assert.equal(uploads,1)
    })
  }
})
