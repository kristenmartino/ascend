import test from 'node:test'
import assert from 'node:assert/strict'
import {formKey,boardKey,matchingBoard,matchingReview} from './release-window.mjs'
import {windowRequest,releaseStore} from './release-service.mjs'
import {reviewedBoard,reviewedQuestions} from './greenhouse-menus.mjs'
import {requestBudget} from './delivery-budget.mjs'
import {submissionHold,submissionsPaused} from './submission-pause.mjs'
import {receiptSyncHold,canRecover} from './recovery-policy.mjs'
const input={intent:'apply-now',approval:'approve-and-apply',scope:'single',revision:64,
 id:'fictional',version:2,destination:'https://job-boards.greenhouse.io/fiction/jobs/12345',email:'example@example.invalid',
 screen:{digest:formKey,letter:false,answers:Array(6).fill('sample'),at:Date.now()},reviewDigest:'a'.repeat(64)}

test('review shape alone never opens a destination or creates authority',async()=>{
  assert.equal(formKey,reviewedQuestions)
  assert.equal(boardKey,reviewedBoard)
  assert.equal(matchingReview(input),true)
  assert.equal(await matchingBoard(input.destination),false)
  for(const phase of ['check','send',undefined,'sync-receipt']){
    assert.equal(windowRequest(input,phase),false)
    await assert.rejects(releaseStore({held:true},input,phase,input.email,{mode:'delivery',expires:Date.now()+600000},requestBudget()))
  }
  for(const change of [{version:1},{version:3},{intent:'sync-receipt'},{approval:'batch'},
    ...[{answers:[]},{letter:true},{digest:'c'.repeat(64)}].map(diff=>({screen:{...input.screen,...diff}}))])
    assert.equal(matchingReview({...input,...change}),false)
})
test('ordinary holds remain absolute and the separate window preserves shutdown time',()=>{
  assert.ok(submissionHold&&receiptSyncHold)
  for(const state of [true,false,undefined]){
    assert.equal(submissionsPaused({automatedSubmissionsPaused:state}),true)
    assert.equal(canRecover({automatedSubmissionsPaused:state}),false)
  }
  let now=0
  const normal=requestBudget(()=>now),single=requestBudget(()=>now,true)
  now=46000
  assert.equal(normal.canSend(),false)
  assert.equal(single.canSend(),true)
  now=76000
  assert.equal(single.canSend(),false)
})

import {boundaryReview,reviewedPacket} from './boundary-review.mjs'
import {bindHistory,historyItems,requireClear} from './history-check.mjs'
test('a stopped owner can preview the same packet without clearing or rewriting the original attempt',()=>{
  const actor=input.email,run={id:'old',state:'uncertain',reason:'uncertain',version:2,by:actor,email:actor,
    screenDigest:formKey,answerCount:6,url:input.destination}
  const v={number:2,approvedBy:actor,reviewedForm:{jobId:input.id,version:2,digest:formKey,letter:false,answers:input.screen.answers}}
  const job={id:input.id,reqId:'105',status:'Approved',company:'Sample',title:'Analyst',url:input.destination,
    versions:[{number:1},v],dispatch:run,attemptIds:[run.id]}
  const data={automatedSubmissionsPaused:true,jobs:[job]}
  const original=structuredClone(job)
  assert.equal(boundaryReview(job,actor),true)
  assert.throws(()=>reviewedPacket(data,job,actor))
  bindHistory(data,{owner:'actor',session:'fixture',revision:66,items:historyItems('actor',[],0),complete:true,current:()=>true})
  const {view,packet}=reviewedPacket(data,job,actor)
  assert.equal(packet.dispatch,undefined)
  assert.equal(view.jobs[0],packet)
  assert.deepEqual(job,original)
  assert.throws(()=>requireClear(data,job))
  assert.throws(()=>reviewedPacket(data,{...job},actor))
  assert.equal(boundaryReview(job,'other'),false)
  for(const change of [{attemptIds:['old','other']},{priorFlag:true},{externalSubmission:true},
    {versions:[v]},{versions:[{dispatch:run},v]},{submittedAt:'now'},...[
      {initiatedBy:actor},{state:'confirmed'},{id:'other'},{email:'other'},{screenDigest:'wrong'}
    ].map(diff=>({dispatch:{...run,...diff}}))])assert.equal(boundaryReview({...job,...change},actor),false)
  assert.equal(windowRequest({...input,revision:66},'send'),false)
})

test('a manual verification stop preserves both prior attempts and never authorizes a send',()=>{
  const actor=input.email
  const dispatch={id:'last',state:'manual',reason:'unverified',version:2,by:actor,email:actor,
    screenDigest:formKey,answerCount:6,url:input.destination,letter:false,finishedAt:'2026-12-24T12:00:00Z'}
  const v={number:2,approvedBy:actor,reviewedForm:{jobId:input.id,version:2,digest:formKey,letter:false,answers:input.screen.answers}}
  const job={id:input.id,reqId:'105',status:'Approved',company:'Sample',title:'Analyst',url:input.destination,
    versions:[{number:1},v],dispatch,attemptIds:['first','last']}
  const data={automatedSubmissionsPaused:true,jobs:[job]}
  assert.equal(boundaryReview(job,actor),true)
  assert.equal(boundaryReview(job,'other'),false)
  bindHistory(data,{owner:'actor',session:'fixture',revision:68,items:historyItems('actor',[],0),complete:true,current:()=>true})
  assert.equal(reviewedPacket(data,job,actor).packet.dispatch,undefined)
  assert.deepEqual(job.attemptIds,['first','last'])
  assert.throws(()=>requireClear(data,job))
  for(const ids of [['first'],['last','first'],['last','last'],['','last'],['first','second','last']])
    assert.equal(boundaryReview({...job,attemptIds:ids},actor),false)
  for(const change of [{state:'confirmed'},{reason:'uncertain'},{letter:true},{initiatedBy:actor},{finishedAt:''}])
    assert.equal(boundaryReview({...job,dispatch:{...dispatch,...change}},actor),false)
  assert.equal(windowRequest({...input,revision:68},'send'),false)
})

test('the third stopped run remains unresolved and never authorizes the application from the client',()=>{
  const actor=input.email
  const dispatch={id:'third',state:'uncertain',reason:'uncertain',version:2,by:actor,email:actor,
    screenDigest:formKey,answerCount:6,url:input.destination,letter:false,finishedAt:'2026-12-24T13:00:00Z'}
  const v={number:2,approvedBy:actor,reviewedForm:{jobId:input.id,version:2,digest:formKey,letter:false,answers:input.screen.answers}}
  const job={id:input.id,reqId:'105',status:'Approved',company:'Sample',title:'Analyst',url:input.destination,
    versions:[{number:1},v],dispatch,attemptIds:['first','second','third']}
  const data={automatedSubmissionsPaused:true,jobs:[job]},copy=structuredClone(job)
  assert.equal(boundaryReview(job,actor),true)
  assert.equal(boundaryReview(job,'other'),false)
  bindHistory(data,{owner:'actor',session:'fixture',revision:70,items:historyItems('actor',[],0),complete:true,current:()=>true})
  assert.equal(reviewedPacket(data,job,actor).packet.dispatch,undefined)
  assert.deepEqual(job,copy)
  assert.throws(()=>requireClear(data,job))
  for(const ids of [['a','a','third'],['a','third','b'],['a','','third'],['a','b','c','third']])
    assert.equal(boundaryReview({...job,attemptIds:ids},actor),false)
  for(const change of [{state:'confirmed'},{reason:'unverified'},{letter:true},{initiatedBy:actor},{finishedAt:''}])
    assert.equal(boundaryReview({...job,dispatch:{...dispatch,...change}},actor),false)
  assert.equal(windowRequest({...input,revision:70},'send'),false)
})

test('the fourth stopped run remains unresolved and never authorizes the application from the client',()=>{
  const actor=input.email
  const dispatch={id:'fourth',state:'uncertain',reason:'uncertain',version:2,by:actor,email:actor,
    screenDigest:formKey,answerCount:6,url:input.destination,letter:false,finishedAt:'2026-12-24T13:00:00Z'}
  const v={number:2,approvedBy:actor,reviewedForm:{jobId:input.id,version:2,digest:formKey,letter:false,answers:input.screen.answers}}
  const job={id:input.id,reqId:'105',status:'Approved',company:'Sample',title:'Analyst',url:input.destination,
    versions:[{number:1},v],dispatch,attemptIds:['first','second','third','fourth']}
  const data={automatedSubmissionsPaused:true,jobs:[job]},copy=structuredClone(job)
  assert.equal(boundaryReview(job,actor,73),true)
  assert.equal(boundaryReview(job,'other',73),false)
  bindHistory(data,{owner:'actor',session:'fixture',revision:73,items:historyItems('actor',[],0),complete:true,current:()=>true})
  assert.equal(reviewedPacket(data,job,actor,73).packet.dispatch,undefined)
  assert.deepEqual(job,copy)
  assert.throws(()=>requireClear(data,job))
  for(const ids of [['fourth'],['a','b','fourth'],['a','','b','fourth'],['a','b','b','fourth'],['a','b','c','d','fourth'],['a','b','c','third']])
    assert.equal(boundaryReview({...job,attemptIds:ids},actor,73),false)
  for(const change of [{state:'confirmed'},{reason:'unverified'},{letter:true},{initiatedBy:actor},{finishedAt:''}])
    assert.equal(boundaryReview({...job,dispatch:{...dispatch,...change}},actor,73),false)
  assert.equal(windowRequest({...input,revision:73},'send'),false)
})

import {accountHistory} from './history/session.mjs'
import {historyRemaining,expiredHistory,rememberReview,requireReview} from './history-check.mjs'
import {reviewedAction} from './boundary-review.mjs'

async function rehearsal(revision=73){
  const actor=input.email,auth={user:{id:'applicant',email:actor},access_token:'fictional'}
  const screen={...input.screen,answers:[...input.screen.answers],at:Date.now()}
  const request={...input,screen}
  delete request.scope
  delete request.reviewDigest
  delete request.revision
  const saved={reqId:'105',company:'Sample',title:'Analyst',url:input.destination,
    resume:'ALEX TAYLOR\nCity, FL | 202.555.0100 | '+actor+'\n\nEXPERIENCE\n'+'Checked sample data and prepared reports. '.repeat(8)}
  const v={...saved,number:2,approvedBy:actor,approvedAt:'2026-12-24T12:00:00Z',
    reviewedForm:{jobId:input.id,version:2,digest:formKey,letter:false,answers:[...screen.answers]}}
  const dispatch={id:'fourth',state:'uncertain',reason:'uncertain',version:2,by:actor,email:actor,
    screenDigest:formKey,answerCount:6,url:input.destination,letter:false,finishedAt:'2026-12-24T13:00:00Z'}
  const job={...saved,id:input.id,status:'Approved',versions:[{number:1},v],dispatch,attemptIds:['first','second','third','fourth']}
  if(revision!==73){job.attemptIds.push('fifth','sixth','seventh','eighth');dispatch.id='eighth'}
  const snapshot={revision,actor,preview:false,data:{automatedSubmissionsPaused:true,jobs:[job]}}
  const state={snapshot,latest:structuredClone(snapshot),history:[],user:{...auth.user},calls:[],received:[],live:true,member:true}
  const prior=accountHistory('https://example.invalid','fictional',async(url,options)=>{
    const path=new URL(url).pathname
    state.calls.push(path)
    assert.equal(options.cache,'no-store')
    assert.equal(options.redirect,'error')
    if(path==='/auth/v1/user')return Response.json(state.user)
    if(path==='/rest/v1/members')return Response.json(state.member?[{id:auth.user.id}]:[])
    assert.equal(path,'/rest/v1/career_records')
    const n=state.history.length
    return Response.json(state.history,{headers:{'Content-Range':state.partial?'0-0/2':n?'0-0/1':'*/0'}})
  })
  prior.signIn()
  await prior.attach(snapshot,auth,()=>true)
  state.input=rememberReview(snapshot.data,request)
  state.calls=[]
  state.clear=prior.clear
  state.run=(phase,expected)=>reviewedAction({snapshot,input:state.input,phase,expected,live:()=>state.live,
    renew:value=>prior.recheck(snapshot,auth,()=>true,async()=>{
      state.calls.push('workspace')
      return structuredClone(state.latest)
    },value),
    request:async(body,begin)=>{
      await state.during?.()
      begin()
      state.received.push(phase)
      if(state.lost)throw Error('Lost response')
      return {ready:phase==='check'}
    }})
  return state
}

test('an expired comparison is renewed privately for both actions without refreshing the original view',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const s=await rehearsal()
  t.mock.timers.tick(119999)
  requireReview(s.snapshot.data,s.input,73)
  t.mock.timers.tick(1)
  assert.throws(()=>requireReview(s.snapshot.data,s.input,73))
  assert.equal(expiredHistory(s.snapshot.data),true)
  const checked=await s.run('check')
  assert.equal(checked.result?.ready,true,JSON.stringify(checked))
  t.mock.timers.tick(120001)
  const sent=await s.run('send',checked.digest)
  assert.ok(sent.digest&&sent.digest===checked.digest)
  const reads=['/auth/v1/user','workspace','/rest/v1/career_records','/rest/v1/members']
  assert.deepEqual(s.calls,[...reads,...reads])
  assert.deepEqual(s.received,['check','send'])
  assert.equal(historyRemaining(s.snapshot.data),0)
  assert.throws(()=>requireReview(s.snapshot.data,s.input,73))
  assert.deepEqual(s.snapshot,s.latest)
})

test('every action vetoes changed evidence before the request, even with a valid previous permission check',async()=>{
  for(const change of [
    s=>s.user.id='other',s=>s.user.email='other@example.org',s=>s.member=false,
    s=>s.latest.revision++,s=>s.latest.actor='other',s=>s.latest.data.automatedSubmissionsPaused=false,
    s=>s.latest.data.jobs[0].versions[1].resume+=' change',s=>s.latest.data.jobs[0].attemptIds.push('later'),
    s=>s.latest.data.jobs[0].versions[1].reviewedForm.answers[0]='change',s=>s.partial=true,
    s=>s.history.push({owner_id:'applicant',record_key:'h:saved',revision:1,
      payload:JSON.stringify({company:'Other',title:'Position',portal:'Applied',applied:'2026-01-01'})}),
    s=>s.input.screen.answers[1]='changed',s=>s.input=structuredClone(s.input),
    s=>s.during=()=>s.clear(),s=>s.during=()=>s.live=false,s=>s.during=()=>s.input.screen.answers.pop()
  ]){
    const s=await rehearsal()
    const checked=await s.run('check')
    assert.equal(checked.result.ready,true)
    change(s)
    assert.ok((await s.run('send',checked.digest)).stoppedBeforeRequest,String(change))
    assert.deepEqual(s.received,['check'])
  }
})
test('a new packet needs fresh permission and a lost response stays ambiguous without a second send',async()=>{
  const s=await rehearsal()
  const {digest}=await s.run('check')
  assert.equal((await s.run('send','bad')).stoppedBeforeRequest,'review')
  s.lost=true
  await assert.rejects(s.run('send',digest),/Lost response/)
  assert.deepEqual(s.received,['check','send'])
})

test('an expired ordinary review stays expired after a backwards clock change',t=>{
  const start=Date.now()
  t.mock.timers.enable({apis:['Date'],now:start})
  const bind=()=>bindHistory({jobs:[]},{owner:'a',session:'b',revision:73,rows:[],count:0,complete:true,current:()=>true})
  const original=bind(),row=rememberReview(original,{})
  t.mock.timers.tick(120000)
  assert.ok(expiredHistory(original))
  t.mock.timers.setTime(start+1000)
  assert.equal(historyRemaining(original),0)
  assert.throws(()=>requireReview(bind(),row,73))
})
test('closing review while permission is checked stops before the application route',async()=>{
  const s=await rehearsal()
  s.during=()=>s.live=false
  assert.equal((await s.run('check')).stoppedBeforeRequest,'review')
  assert.deepEqual(s.received,[])
})

test('eight stopped attempts allow review against a fresh revision without clearing the lock',()=>{
  const actor=input.email
  const dispatch={id:'eight',state:'uncertain',reason:'uncertain',version:2,by:actor,email:actor,
    screenDigest:formKey,answerCount:6,url:input.destination,letter:false,finishedAt:'2026-12-24T12:00:00Z'}
  const v={number:2,approvedBy:actor,reviewedForm:{jobId:input.id,version:2,digest:formKey,letter:false,answers:input.screen.answers}}
  const job={id:input.id,reqId:'105',status:'Approved',company:'Sample',title:'Analyst',url:input.destination,
    versions:[{number:1},v],dispatch,attemptIds:['one','two','three','four','five','six','seven','eight']}
  const saved=structuredClone(job)
  for(const revision of [85,86,301]){
    const data={automatedSubmissionsPaused:true,jobs:[job]}
    bindHistory(data,{owner:'actor',session:'fixture',revision,items:historyItems('actor',[],0),complete:true,current:()=>true})
    assert.equal(boundaryReview(job,actor,revision),true)
    assert.equal(reviewedPacket(data,job,actor,revision).packet.dispatch,undefined)
    assert.throws(()=>requireClear(data,job))
    for(const n of [7,9]){
      const ids=n===7?job.attemptIds.slice(0,7):[...job.attemptIds,'nine']
      assert.equal(boundaryReview({...job,attemptIds:ids,dispatch:{...dispatch,id:ids.at(-1)}},actor,revision),false)
    }
    assert.equal(boundaryReview(job,'helper',revision),false)
    for(const change of [{attemptIds:job.attemptIds.slice(1)},{attemptIds:['one','one','two','three','five','six','seven','eight']},
      {attemptIds:[...job.attemptIds,'nine']},{attemptIds:[...job.attemptIds.slice(0,7),'wrong']},
      {externalSubmission:true},{priorFlag:true},{dispatch:{...dispatch,initiatedBy:'helper'}},
      {dispatch:{...dispatch,state:'confirmed'}},{dispatch:{...dispatch,letter:true}}]){
      assert.equal(boundaryReview({...job,...change},actor,revision),false)
    }
    assert.deepEqual(job,saved)
  }
  for(const revision of [73,74,78,79,80,81,82,83,84,85.3,'85',2147483646])assert.equal(boundaryReview(job,actor,revision),false)
})

test('eight prior stops require a fresh, identical workspace at both actions',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  for(const changed of [false,true]){
    const s=await rehearsal(86)
    t.mock.timers.tick(120001)
    const check=await s.run('check')
    assert.equal(check.result?.ready,true)
    t.mock.timers.tick(120001)
    if(changed)s.latest.revision++
    await s.run('send',check.digest)
    assert.deepEqual(s.received,changed?['check']:['check','send'])
    assert.equal(s.snapshot.data.jobs[0].attemptIds.length,8)
  }
})
