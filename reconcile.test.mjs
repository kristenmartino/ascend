import test from 'node:test'
import assert from 'node:assert/strict'
import {attempt,evidence,outcome,preferences,protectedChange,reviewAccess} from './reconcile.mjs'
import {records,localRecords} from './career-store.mjs'
import {defaults} from './standing.mjs'
import {fictional} from './history/fictional.mjs'
import {invalidateHistory} from './history-check.mjs'
import {blankJob,workspace,saveJob} from './workflow.mjs'
import {previewDraft} from './draft-review.mjs'
import {bindReview} from './approved-answers.mjs'
import {reserve} from './delivery.mjs'

const actor='reviewer@example.invalid',email='alex@example.invalid'
const config={base:'https://fiction.invalid',key:'test'}
const auth={user:{id:'owner',email:actor},access_token:'fictional'}
function sample(){
  const url='https://job-boards.greenhouse.io/fiction/jobs/123456789'
  const data=fictional(saveJob(workspace(),{...blankJob(),url,reqId:'123456789',title:'Analyst',company:'Fiction',
    descriptionKind:'full',description:'Investigate reports. '.repeat(40),
    resume:'Alex Example\n202.555.0100 | '+email+'\n'+'Analyzed inventory reports. '.repeat(15)},actor,'approve'))
  const job=data.jobs[0]
  job.status='Preparing'
  job.versions[0].approvedAt='2026-01-01T09:00:00Z'
  job.dispatch={id:'example',state:'manual',url,by:actor,email,version:1,reason:'questions',
    at:'2026-01-01T10:00:00Z',finishedAt:'2026-01-01T10:00:01Z',letter:false}
  const entry={result:'not-received',source:'Written employer confirmation',date:'2026-01-02',
    reference:'CASE-123',req:job.reqId,url,matched:true}
  return {data,job,entry}
}
function store(){
  const db=new Map()
  const events=[]
  const state={member:true,current:true,mismatch:false,disappear:false}
  const request=async(path,{method,headers,body,cache,redirect})=>{
    assert.equal(headers.Authorization,'Bearer fictional')
    assert.equal(cache,'no-store')
    assert.equal(redirect,'error')
    const {pathname,searchParams:p}=new URL(path)
    events.push(method+' '+pathname)
    if(pathname==='/rest/v1/members')return Response.json(state.member?[{id:'owner'}]:[])
    const input=body&&JSON.parse(body)
    const key=input?.record_key||p.get('record_key').slice(3)
    assert.match(key,/^v:review2:(standing|attempt:[0-9a-f]{64})$/)
    if(method!=='POST')assert.equal(p.get('owner_id'),'eq.owner')
    if(method==='POST'){
      if(db.has(key))return Response.json([],{status:409})
      assert.deepEqual(Object.keys(input).sort(),['payload','record_key'])
      db.set(key,{...input,owner_id:'owner',revision:1})
    }
    if(method==='PATCH'){
      if(p.get('revision')!=='eq.'+db.get(key)?.revision)return Response.json([])
      db.set(key,{...db.get(key),...input})
    }
    const row=db.get(key)
    const result=Response.json(row?[{...row,owner_id:state.mismatch?'other':'owner'}]:[])
    if(state.disappear&&method!=='GET')db.clear()
    return result
  }
  return {db,state,events,access:(job,change)=>reviewAccess(config,auth,()=>state.current,job,change,request)}
}

test('private suggestions edit, reset, stale revision and uncertain response',async()=>{
  const {access,state}=store()
  const values={...defaults,workUS:'Yes',preferredName:'Alex'}
  assert.equal((await access(null)).data,null)
  assert.deepEqual((await access(null,{revision:0,values})).data.values,values)
  await assert.rejects(access(null,{revision:0,values:defaults}))
  assert.deepEqual((await access(null,{revision:1,values:defaults})).data.values,defaults)
  for(const patch of [{privacy:'Yes'},{sms:'always'},{owner:'other'},{preferredName:'A\nB'},{travel:42}])
    assert.throws(()=>preferences({type:'standing-v1',values:{...defaults,...patch}}))
  state.disappear=true
  await assert.rejects(access(null,{revision:2,values}))
})
test('private records stay out of exports, imports and general changes',async()=>{
  const key='v:review2:standing'
  await records(config,auth,undefined,async path=>{
    assert(new URL(path).searchParams.getAll('record_key').includes('not.like.v:review2:*'))
    return Response.json([])
  })
  await assert.rejects(records(config,auth,[{key,data:{}}],()=>assert.fail()))
  assert.deepEqual(localRecords({getItem:()=>JSON.stringify([{key}])}),[])
  await assert.rejects(records(config,auth,undefined,()=>Response.json([{owner_id:'owner',record_key:key,payload:'{}',revision:1}])))
})
test('only the matching original actor, destination and requisition can record an observation',async()=>{
  const {job,entry}=sample(),{access,state}=store()
  job.versions[0].resume='Old header'
  assert(attempt(job,actor))
  assert.throws(()=>attempt(job,'other'))
  for(const changed of [{reqId:'1'},{url:job.url+'0'},{dispatch:{...job.dispatch,by:'other'}}])
    await assert.rejects(access({...job,...changed}))
  await access(job,{revision:0,entry})
  await assert.rejects(access({...job,dispatch:{...job.dispatch,email:actor}}))
  state.mismatch=true
  await assert.rejects(access(job))
  state.mismatch=false;state.member=false
  await assert.rejects(access(job))
  state.member=true;state.current=false
  await assert.rejects(access(job))
})
test('silence, unmatched identities and invalid time cannot establish a negative',()=>{
  const {job,entry}=sample()
  for(const patch of [{source:'Employer receipt'},{source:'Mailbox search'},{matched:false},{req:'9'},{url:job.url+'2'},
    {date:'2025-11-14'},{date:'2026-02-30'},{date:'2099-01-01'},{reference:'no receipt'},{reference:'no mail for 5 days'},{reference:'https://example.org/123'},{reference:''},{result:'maybe'}])
    assert.throws(()=>evidence(job,{...entry,at:Date.now(),...patch}))
})
test('one fresh check can consume a negative once, conflict and stale writes stay held',async()=>{
  const {job,entry}=sample(),{access}=store()
  const saved=await access(job,{revision:0,entry})
  assert.equal(outcome(saved.data),'not-received')
  await assert.rejects(access(job,{revision:1,use:saved.data.entries[0].at}))
  await new Promise(resolve=>setTimeout(resolve,5))
  const intent={revision:1,use:Date.now()}
  const results=await Promise.allSettled([access(job,intent),access(job,intent)])
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(outcome((await access(job)).data),'used')
  await assert.rejects(access(job,{...intent,revision:2}))
  const second=await access(job,{revision:2,entry:{...entry,result:'conflict',source:'',date:'',reference:''}})
  assert.equal(outcome(second.data),'conflict')
  assert.equal(second.data.entries.length,2)
  await assert.rejects(access(job,{revision:3,entry}))
})
test('receipt is private until explicit external recording, the original version is preserved',async()=>{
  const {data,job,entry}=sample(),{access}=store()
  const record=await access(job,{revision:0,entry:{...entry,result:'received',source:'Employer receipt'}})
  assert.equal(outcome(record.data),'received')
  await assert.rejects(access(job,{revision:1,entry}))
  await assert.rejects(access(job,{revision:1,use:Date.now()}))
  assert.equal(job.status,'Preparing')
  const next=saveJob(data,{...job,appliedOn:'2026-01-01'},actor,'recordExternal','','Example Applicant')
  assert.throws(()=>protectedChange(data,next,actor))
  assert.equal(protectedChange(data,next,actor,{original:job,revision:1}).approving,false)
  assert.deepEqual(next.jobs[0].versions,job.versions)
  assert.equal(next.jobs[0].dispatch.id,job.dispatch.id)
  assert(!JSON.stringify(next).includes(entry.reference))
})
test('shared save requires a new exact review, single decision and fresh private and shared checks',()=>{
  const {data,job}=sample()
  const check={screen:true,letter:false,digest:'a'.repeat(64),at:Date.now(),questions:[{key:'field',label:'Describe experience',kind:'textarea',choices:[]}],answers:['Example'],confirmed:true}
  const review=previewDraft(data,job,job,check,actor)
  assert(review.row,review.issue)
  const proof={original:job,revision:1,review,check,draft:review.draft,at:check.at-1}
  const next=bindReview(saveJob(data,review.draft,actor,'approve'),job.id,review)
  assert.throws(()=>protectedChange(data,next,actor))
  assert.throws(()=>protectedChange(data,next,actor,{...proof,at:check.at}))
  assert.throws(()=>protectedChange(data,next,'other',proof))
  assert.equal(protectedChange(data,next,actor,proof).approving,true)
  assert.equal(next.jobs[0].dispatch,job.dispatch)
  assert.equal(next.jobs[0].versions[0],job.versions[0])
  assert.throws(()=>reserve(next,{id:job.id,intent:'apply-now',version:2,screen:check},actor))
  const edited=fictional(saveJob(next,{...next.jobs[0],answers:'Changed'},actor))
  const newApproval=saveJob(edited,edited.jobs[0],actor,'approve')
  assert.throws(()=>protectedChange(edited,newApproval,actor,{...proof,original:edited.jobs[0]}))
  data.jobs.push({...job,id:'other',status:'Applied',submittedAt:'2026-01-02'})
  assert.throws(()=>protectedChange(data,next,actor,proof))
  data.jobs.pop()
  invalidateHistory(data)
  assert.throws(()=>protectedChange(data,next,actor,proof))
})
