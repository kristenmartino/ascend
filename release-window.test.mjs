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
