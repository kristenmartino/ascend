import {fictional,snapshotCopy} from './history/fictional.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile} from './sample-data.mjs'
import {prepareDay,candidates,dailyCount,reviewRow,sendInOrder,checkSelection} from './daily.mjs'
import {workspace,saveJob,today,weekCount} from './workflow.mjs'
import {reserve} from './delivery.mjs'
import {deliver} from './application-service.mjs'
const actor='editor@example.org', email='alex@example.org'
const profile={...sampleProfile,contact:'ALEX TAYLOR\nOrlando, FL | 202-555-0100 | '+email+'\nexample.org'}
const makeJob=i=>({id:'job'+i,company:'Example '+i,title:'BI Developer',sourceScore:98-i,
  status:'Saved',priority:'P1',url:'https://job-boards.greenhouse.io/example'+i+'/jobs/'+(12345+i),
  descriptionKind:'full',description:'Build Power BI dashboards and data models. Reconcile returns with SQL and communicate discrepancies to leaders. '.repeat(6)})
const raw=workspace({jobs:[1,2,3].map(makeJob)})
const ids=raw.jobs.map(j=>j.id)
const prepared=await prepareDay(fictional(raw),ids,profile,actor)
const screened={screen:true,questions:[],at:Date.now(),digest:'b'.repeat(64),answers:[]}
const rows=prepared.jobs.map(j=>reviewRow(prepared,j,email,screened))
const snap={actor,data:prepared,revision:10}
function harness(outcomes=['confirmed','questions','uncertain'],initial=snap){
  let row=structuredClone(initial)
  row.data.automatedSubmissionsPaused=false
  const calls=[]
  const store={read:async()=>snapshotCopy(row),write:async(revision,data)=>{
    if(revision!==row.revision)return false
    row={data,actor,revision:revision+1};return true
  }}
  const send=(input,revision)=>deliver(store,{...input,revision},actor,async({docs,target},guard)=>{
    assert.equal(docs.email,email)
    assert.equal(row.data.jobs.find(j=>j.id===input.id).status,'Approved')
    await guard()
    calls.push(target.url)
    const reason=outcomes[calls.length-1]
    if(reason instanceof Error)throw reason
    return {reason}
  })
  return {store,send,calls}
}
test('weekly pace reflects submissions, remaining weekdays and optional weekends',()=>{
  assert.equal(dailyCount(raw,'2026-12-15'),9)
  assert.equal(dailyCount(raw,'2026-12-19'),0)
  assert.equal(dailyCount({...raw,goal:{min:3,max:6},jobs:[{status:'Applied',appliedOn:'2026-12-14'}]},'2026-12-17'),1)
  assert.equal(dailyCount(raw,'2026-12-18'),20)
})
test('ranked picks omit expired, submitted, duplicate and unresolved roles',()=>{
  const data=workspace({jobs:[...raw.jobs,{...makeJob(4),status:'Applied'},{...makeJob(5),postingInfo:{validThrough:'2000-01-01'}},
    {...makeJob(6),dispatch:{state:'uncertain'}},{...makeJob(7),url:raw.jobs[0].url},{...makeJob(8),historyDuplicate:true}]})
  assert.deepEqual(candidates(data).map(r=>r.job.id),ids)
})
test('one preparation makes evidence-based drafts and never sends or stores the profile',async()=>{
  assert.equal(prepared.dailyBatch.created,3)
  assert.equal(prepared.dailyBatch.date,today())
  assert.ok(prepared.jobs.every(j=>j.status==='Preparing'&&j.resume.includes('ALEX TAYLOR')&&!j.coverLetter&&j.tailoring.sections.join()==='Résumé'&&
     j.versions.length===1&&!j.versions[0].approvedAt&&!j.dispatch))
  assert.equal(prepared.profile,undefined)
  assert(!raw.jobs[0].resume)
  const again=await prepareDay(prepared,ids,null,actor)
  assert.equal(again.dailyBatch.created,0)
  assert.deepEqual(again.jobs,prepared.jobs)
  assert(rows.every(r=>r.input?.approval==='approve-and-apply'))
  await assert.rejects(prepareDay(raw,['job1','job1'],profile,actor))
})
test('full posting retrieval matches the employer and flags fallback summaries',async()=>{
  const data=workspace({jobs:raw.jobs.map(j=>({...j,description:'Source summary · '+j.description.slice(0,120),descriptionKind:'summary'}))})
  const next=await prepareDay(fictional(data),ids,profile,actor,{readPosting:async url=>{
    if(url===raw.jobs[2].url)throw Error('no source')
    return {...raw.jobs[0],url,checkedAt:'2026-12-15'}
  }})
  assert.deepEqual(next.jobs.map(j=>j.descriptionKind),['full','summary','summary'])
  assert.equal(next.dailyBatch.notes.filter(n=>n.text.includes('complete posting')).length,2)
  assert(!reviewRow(next,next.jobs[1],email,screened).input)
  const controller=new AbortController()
  controller.abort()
  await assert.rejects(prepareDay(data,ids,profile,actor,{signal:controller.signal}))
})
test('an explicit combined request approves and reserves the same saved version',()=>{
  assert.throws(()=>reserve(prepared,{...rows[0].input,approval:undefined},actor))
  assert.throws(()=>reserve(prepared,{...rows[0].input,version:2},actor))
  assert.throws(()=>reserve(prepared,{...rows[0].input,destination:'https://other.invalid'},actor))
  const run=reserve(prepared,rows[0].input,actor)
  assert.equal(run.data.jobs[0].versions[0].approvedBy,actor)
  assert.equal(run.data.jobs[0].dispatch.state,'running')
  assert.equal(run.data.jobs[1].status,'Preparing')
  assert.equal(prepared.jobs[0].status,'Preparing')
})
test('an edited draft, address change or duplicate selection invalidates consent',()=>{
  const job=prepared.jobs[0]
  const changed=saveJob(prepared,{...job,resume:job.resume+'\nExtra'},actor)
  assert.throws(()=>checkSelection(changed,rows))
  assert.throws(()=>checkSelection(prepared,[rows[0],rows[0]]))
  assert.throws(()=>checkSelection(prepared,[{...rows[0],input:{...rows[0].input,email:'other@example.org'}}]))
  for(const patch of [{url:'https://example.org/'},{priorFlag:'Review'},{dispatch:{state:'manual'}},{descriptionKind:'summary'}]){
    assert(!reviewRow(prepared,{...job,...patch},email,screened).input)
  }
})
test('only confirmed receipts count, other roles remain available for reconciliation',async()=>{
  const {calls,send,store}=harness()
  const final=await sendInOrder(snap,rows,send,store.read)
  assert.equal(new Set(calls).size,3)
  assert.equal(weekCount(final.data.jobs),1)
  assert.deepEqual(final.data.jobs.map(j=>j.dispatch.state),['confirmed','manual','uncertain'])
  assert(final.data.jobs.every(j=>!reviewRow(final.data,j,email).input))
  await assert.rejects(sendInOrder(final,rows,send,store.read))
  assert.equal(calls.length,3)
})
test('stop after current saves the result and leaves the next item unapproved',async()=>{
  const {calls,send,store}=harness()
  const final=await sendInOrder(snap,rows,send,store.read,{stop:()=>calls.length>0})
  assert.equal(calls.length,1)
  assert.equal(final.data.jobs[1].status,'Preparing')
  assert.equal(final.data.jobs[1].versions[0].approvedBy,undefined)
})
test('concurrent updates, network failures and revision races stop later requests',async()=>{
  const {calls,send,store}=harness()
  await assert.rejects(sendInOrder(snap,rows,send,async()=>{const row=await store.read();return {...row,revision:row.revision+1}}),/workspace changed/)
  assert.equal(calls.length,1)
  let count=0
  await assert.rejects(sendInOrder(snap,rows,async()=>{count++;throw Error('offline')},store.read))
  assert.equal(count,1)
  await assert.rejects(sendInOrder(snap,rows,send,store.read))
  assert.equal(calls.length,1)
})
test('a single existing approval is deliverable without generating another version',async()=>{
  const approved=saveJob(prepared,prepared.jobs[0],actor,'approve')
  const row=reviewRow(fictional(approved),approved.jobs[0],email,screened)
  const result=reserve(approved,row.input,actor)
  assert.equal(result.data.jobs[0].versions.length,1)
  assert.equal(result.run.version,1)
})
test('document checks flag unsupported characters, placeholders and excessive length before sending',()=>{
  for(const [text,issue] of [['✈',/PDF/],['[insert title]',/placeholder/],['x'.repeat(30001),/Shorten/]]){
    const job=prepared.jobs[0]
    const edited=saveJob(prepared,{...job,resume:job.resume+'\n'+text},actor)
    const row=reviewRow(fictional(edited),edited.jobs[0],email,screened)
    assert.match(row.issue,issue)
    assert.equal(row.input,null)
  }
})
test('a changed approval or destination during browser activity prevents the final click',async()=>{
  for(const field of ['approvedBy','url']){
    const {store}=harness()
    let clicks=0
    const response=await deliver(store,{...rows[0].input,revision:10},actor,async(_,guard)=>{
      const current=await store.read()
      current.data.jobs[0].versions.at(-1)[field]='changed'
      await store.write(current.revision,current.data)
      await guard()
      clicks++
      return {reason:'confirmed'}
    })
    assert.equal(response.status,409)
    assert.equal(clicks,0)
    assert.equal(weekCount((await store.read()).data.jobs),0)
  }
})

test('mixed review sends only selected versions, holds a timeout and allows a fresh question review',async()=>{
  const jobs=[1,2,3,4,5,6].map(makeJob)
  jobs[5].url='https://careers.example.invalid/opening'
  const data=await prepareDay(fictional(workspace({jobs})),jobs.map(j=>j.id),profile,actor)
  const initial={...snap,data}
  const question={...screened,questions:[{kind:'text',label:'Current company'}],answers:['']}
  const checks=[screened,screened,screened,question,{reason:'login'},null]
  const review=data.jobs.map((j,i)=>reviewRow(data,j,email,checks[i]))
  const {calls,send,store}=harness(['confirmed',new Error('timeout'),'changed'],initial)
  assert.match(review[3].issue,/answer.*missing/)
  assert.match(review[4].issue,/signed-in/)
  assert.match(review[5].issue,/cannot submit/)
  assert.deepEqual(review.filter(r=>r.input).map(r=>r.job.id),ids)
  await assert.rejects(sendInOrder(initial,review,send,store.read))
  assert.equal(calls.length,0)
  const final=await sendInOrder(initial,review.filter(r=>r.input),send,store.read)
  assert.deepEqual(calls,review.slice(0,3).map(r=>r.target.url))
  assert.deepEqual(final.data.jobs.map(j=>j.dispatch?.state),['confirmed','uncertain','manual',undefined,undefined,undefined])
  assert.equal(weekCount(final.data.jobs),1)
  assert.equal((await send(review[1].input,final.revision)).status,422)
  assert.equal(calls.length,3)
  const [,held,changed,missing]=final.data.jobs
  assert.match(reviewRow(final.data,held,email,screened).issue,/Do not resend/)
  assert.match(reviewRow(final.data,changed,email).issue,/requisition/)
  const answered={...question,answers:['Example']}
  assert(!reviewRow(final.data,missing,email,answered).input)
  assert(reviewRow(final.data,missing,email,{...answered,confirmed:true}).input)
  assert.equal(calls.length,3)
})

test('failed direct checks identify the next step without exposing raw errors',()=>{
  for(const [reason,expected] of [['expired',/expired/],['unavailable',/could not be read/],
    ['stale',/Refresh/],['verification',/verification/],['consent',/decide/],['prior',/history/],['closed',/deadline/]]){
    const row=reviewRow(prepared,prepared.jobs[0],email,{reason,message:'private detail'})
    assert(!row.input)
    assert.match(row.issue,expected)
    assert.doesNotMatch(row.issue,/private detail/)
  }
})

test('a workspace pause stops the batch and leaves all remaining selections unsent',async()=>{
  const {store,calls,send}=harness(['confirmed','confirmed','confirmed'])
  const step=async(input,revision)=>{
    const result=await send(input,revision)
    const row=await store.read()
    await store.write(row.revision,{...row.data,automatedSubmissionsPaused:true})
    return result
  }
  await assert.rejects(sendInOrder(snap,rows,step,store.read),/workspace changed|paused/i)
  const current=await store.read()
  assert.equal(calls.length,1)
  assert.equal(current.data.jobs[1].dispatch,undefined)
  const response=await send(rows[1].input,current.revision)
  assert.equal(response.status,423)
  assert.equal(calls.length,1)
})
