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
