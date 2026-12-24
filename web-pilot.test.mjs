import {test} from 'node:test'
import assert from 'node:assert/strict'
import {accountHistory} from './history/session.mjs'
import {priorIssue,historyRemaining} from './history-check.mjs'
import {submissionHold,workspacePaused} from './submission-pause.mjs'
import {onHold} from './attempt-hold.mjs'
import {canRecover,resolution,receiptSyncHold} from './recovery-policy.mjs'
import {manualFinish,changedReview} from './review-transport.mjs'
import {today,saveJob,weekCount} from './workflow.mjs'
import {reviewRow} from './daily.mjs'

const owner=crypto.randomUUID()
const member={user:{id:owner},access_token:'fictional'}
const job={id:'sample',title:'Analyst',company:'Fiction',status:'Approved',url:'https://job-boards.greenhouse.io/fiction/jobs/444',versions:[{number:1},{number:2}]}
const snapshot=()=>({data:{jobs:[structuredClone(job)]},revision:9})
const attempt={id:crypto.randomUUID(),state:'uncertain',at:'2020-01-01',url:job.url,version:2}
const mock=(memberList=[{id:owner}],count='*/0')=>async(url,options)=>{
  assert.equal(options.cache,'no-store')
  assert.equal(options.redirect,'error')
  assert.equal(options.headers.Authorization,'Bearer fictional')
  const u=new URL(url)
  assert.equal(u.origin,'https://demo.invalid')
  if(u.pathname==='/rest/v1/members')return Response.json(memberList)
  assert.equal(u.searchParams.get('owner_id'),'eq.'+owner)
  assert.equal(u.searchParams.get('record_key'),'like.h:*')
  return Response.json([],{headers:{'content-range':count}})
}
test('authoritative empty history requires both exact count and membership, stays outside serialized data',async()=>{
  for(const [read,valid] of [[mock(),true],[mock([]),false],[mock([{id:'other'}]),false],[mock(undefined,'*/2'),false]]){
    const session=accountHistory('https://demo.invalid','fixture',read)
    session.signIn()
    const view=snapshot(),before=JSON.stringify(view)
    await session.attach(view,member,()=>true)
    assert.equal(!priorIssue(view.data,job),valid)
    assert.equal(JSON.stringify(view),before)
    session.clear()
    assert.equal(historyRemaining(view.data),0)
  }
})
test('late history evidence after sign out or account switch cannot authorize a new view',async()=>{
  const session=accountHistory('https://demo.invalid','fixture',mock())
  session.signIn()
  const first=snapshot(),second=snapshot()
  const pending=session.attach(first,member,()=>true)
  session.signIn()
  await assert.rejects(pending,/unavailable/)
  await session.attach(second,member,()=>true)
  assert.equal(historyRemaining(first.data),0)
  assert(historyRemaining(second.data)>0)
  session.clear()
  assert.equal(historyRemaining(second.data),0)
})
test('neither a legacy clear nor a historical timeout permits manual credit or a new approval',()=>{
  for(const state of ['running','uncertain','cleared'])for(const past of [false,true]){
    const {data}=snapshot(),j=data.jobs[0]
    if(past)j.versions[0].dispatch={...attempt,version:1,state}
    else j.dispatch={...attempt,state}
    const before=structuredClone(data)
    assert(onHold(j))
    assert.equal(reviewRow(data,j,'a@example.invalid').input,null)
    for(const action of ['save','submit','recordExternal','approve']){
      assert.throws(()=>saveJob(data,{...j,appliedOn:today(),dispatch:undefined},'Reviewer',action,'','Applicant'),/Apply tab/)
    }
    assert.equal(weekCount(data.jobs),0)
    assert.deepEqual(data,before)
  }
})
test('explicit resolution always names the original job, version and attempt. Checking adds no claim',()=>{
  const current={...job,dispatch:attempt}
  assert.deepEqual(resolution(current,9,'check'),{id:job.id,runId:attempt.id,intent:'sync-receipt'})
  for(const decision of ['received','undelivered','unresolved']){
    const answer=resolution(current,9,decision,'portal',today())
    assert.equal(answer.version,2)
    assert.equal(answer.revision,9)
    assert.equal(answer.runId,attempt.id)
    assert.equal(answer.evidence,decision==='unresolved'?undefined:'portal')
    assert.equal(answer.appliedOn,decision==='received'?today():undefined)
    assert(!('approval' in answer))
  }
  for(const d of ['received','undelivered','cleared','retry'])assert.throws(()=>resolution(current,9,d,'missing email'))
  assert.throws(()=>resolution({...current,versions:[{number:3}]},9,'check'))
  assert(submissionHold&&receiptSyncHold&&workspacePaused({}))
  for(const paused of [true,false,undefined])assert(!canRecover({automatedSubmissionsPaused:paused}))
})
test('manual transport warning is independent of the exact six reviewed values',()=>{
  const target={provider:'greenhouse'},answers=['+1','Example','A','B','C','No']
  const form={digest:'a'.repeat(64),letter:false,answers}
  const approved={...job,versions:[{number:2,reviewedForm:form}]}
  for(const literalMultipart of [false,undefined,true]){
    const check={...form,screen:true,literalMultipart}
    assert.equal(manualFinish(target,check),literalMultipart!==true)
    assert.equal(changedReview(approved,check),false)
    assert(changedReview(approved,{...check,answers:answers.with(5,'Yes')}))
    assert(changedReview(approved,{...check,letter:true}))
  }
})
