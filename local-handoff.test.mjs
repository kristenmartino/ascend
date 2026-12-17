import test from 'node:test'
import assert from 'node:assert/strict'
import {localHandoff} from './local-handoff.mjs'

const url='https://www.dice.com/job-detail/00000000-0000-4000-8000-000000000001'
const job={status:'Preparing',url:url+'?token=private#private',company:'Private firm',title:'Private title',
  description:'Private instructions',resume:'private@example.invalid',answers:'private',notes:'private',reqId:'private'}
test('manual review exposes only a canonical posting and read-only instructions',()=>{
  const {prompt,step}=localHandoff(job)
  assert.ok(prompt.endsWith(url))
  assert.doesNotMatch(prompt,/private/i)
  assert.match(step,/calls, texts and email/)
  assert.match(prompt,/Do not navigate, click, type, upload, send, submit/)
  assert.match(prompt,/Stop for sign-in, verification, agreements/)
  assert.match(prompt,/Never copy values/)
})
test('review blocks unsupported destinations, duplicates, expiry, held and submitted attempts',()=>{
  for(const patch of [{url:url.replace('dice.com','dice.com.example.invalid')},{historyDuplicate:true},
    {postingInfo:{validThrough:'2020-01-01'}},{status:'Applied'},{status:'Closed'},{submittedAt:'2020-01-01'},
    {appliedOn:'2020-01-01'},{versions:[{submittedAt:'2020-01-01'}]},{status:'Approved'},
    ...['running','uncertain','confirmed','cleared','recorded','unknown'].map(state=>({dispatch:{state}})),
    ...['prior','closed','changed','unverified'].map(reason=>({dispatch:{state:'manual',reason}}))])
    assert.equal(localHandoff({...job,...patch}),null)
})
test('approved role stays tied to its version and manual login or consent does not enable filling',()=>{
  const approved={...job,status:'Approved',versions:[{...job,approvedAt:'2026-01-01',approvedBy:'private'}]}
  for(const reason of ['login','consent','verification','assessment']){
    const task=localHandoff({...approved,dispatch:{state:'manual',reason}})
    assert.equal(task.prompt,localHandoff(job).prompt)
  }
  for(const k of ['company','title','reqId','url','resume','coverLetter','answers'])
    assert.equal(localHandoff({...approved,[k]:'edited'}),null)
})
test('manual checklists are specific to the provider',()=>{
  for(const [hostPath,expected] of [['jobs.jobvite.com/demo/job/example',/SMS/],
    ['jobs.nexteraenergy.com/job/example/123',/requisition/],['work.mercor.com/jobs/list_demo/analyst',/interview/],
    ['terac.com/opportunities/example',/assessment/],['job-boards.greenhouse.io/demo/jobs/123',/permissions/]])
    assert.match(localHandoff({...job,url:'https://'+hostPath}).step,expected)
})
test('new intake routes offer manual guidance without copying tracking data',()=>{
  for(const hostPath of ['builtin.com/job/sample/111','www.linkedin.com/jobs/view/111','jobs.ashbyhq.com/example/00000000-0000-4000-8000-000000000001']){
    const task=localHandoff({...job,url:'https://'+hostPath+'?tracking=private'})
    assert(task)
    assert(!task.prompt.includes('private'))
    assert.match(task.prompt,/Do not navigate/)
  }
})
