import {memoryLog} from './mock-journal.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {saveJob,workspace,blankJob,weekCount,isSubmitted,today} from './workflow.mjs'
import {packet,reserve,destination,finish,lockedRun} from './delivery.mjs'
import {deliver,reconcile} from './application-service.mjs'
import {makePdf} from './application-pdf.mjs'
import {PDFDocument} from 'pdf-lib'

const role={...blankJob(),company:'Example',title:'Analyst',url:'https://job-boards.greenhouse.io/example/jobs/123',
 resume:'ALEX TAYLOR\nCity, FL | 202.555.0100 | before@example.org\nexample.org\n\nANALYST\n\nEXPERIENCE\n'+
 Array.from({length:18},(_,i)=>'• Delivered dashboard '+i+' to the team and reconciled differences.').join('\n'),
 coverLetter:'Dear team,\n\nI would be glad to speak with you.\n\nBest,\nAlex Taylor\nbefore@example.org'}
const data=saveJob(workspace(),role,'Approver','approve'),job=data.jobs[0]
const actor='signed-in@example.org'
const input={screen:{digest:'a'.repeat(64),at:Date.now(),answers:[]},id:job.id,revision:10,version:1,email:'applicant@example.org',intent:'apply-now',destination:role.url}
function memory(){
  let row={revision:10,data:structuredClone(data)}
  return {log:memoryLog(),async read(){return structuredClone(row)},async write(rev,data){
    if(rev!==row.revision)return false
    row={revision:rev+1,data:structuredClone(data)}
    return true
  }}
}
test('approval and PDF preview alone send nothing and preserve originals',async()=>{
  const docs=packet(job,input.email)
  assert.equal(job.status,'Approved')
  assert.equal(weekCount(data.jobs),0)
  assert.equal(job.dispatch,undefined)
  for(const k of ['resume','coverLetter']){
    assert.ok(docs[k].includes(input.email))
    assert.equal(job[k],role[k])
    const pdf=await PDFDocument.load(await makePdf(docs,k))
    assert.ok(pdf.getPageCount()>=1)
  }
})
test('rejects stale versions, missing email, changed text, incomplete contact and unapproved destinations',()=>{
  for(const bad of [{intent:'approve'},{destination:'https://wrong.example'},{version:2},{email:'invalid'},{email:'a@example.org\nother'}]){
    assert.throws(()=>reserve(data,{...input,...bad},actor))
  }
  for(const bad of [{status:'Preparing'},{resume:'Edited'},{appliedOn:'2026-01-01'},{url:'https://example.org'}, {company:'Changed'}]){
    assert.throws(()=>reserve({...data,jobs:[{...job,...bad}]},input,actor))
  }
  assert.throws(()=>packet(saveJob(workspace(),{...role,resume:'Missing phone'},actor,'approve').jobs[0],input.email))
  assert.equal(destination({company:'Unrelated',title:'Analyst',url:'https://example.org'}),null)
  assert.equal(destination({...job,url:'https://job-boards.greenhouse.io.unrelated.example/test/jobs/123'}),null)
})
test('a simultaneous second request and a later replay never send twice',async()=>{
  const store=memory()
  let calls=0
  const send=async({docs},guard)=>{
    calls++
    assert.equal(docs.email,input.email)
    await guard()
    return {reason:'confirmed',letter:true}
  }
  const deliverOnce=()=>deliver(store,input,actor,send)
  const responses=await Promise.all([deliverOnce(),deliverOnce()])
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409])
  assert.equal((await deliverOnce()).status,409)
  assert.equal(calls,1)
  const saved=(await store.read()).data
  assert.equal(saved.jobs[0].status,'Applied')
  assert.equal(saved.jobs[0].versions[0].dispatch.letter,true)
  assert.equal(saved.jobs[0].versions[0].dispatch.email,input.email)
  assert.equal(saved.jobs[0].submittedBy,actor)
  assert.equal(saved.applicationEmail,input.email)
  assert.equal(weekCount(saved.jobs),1)
})
test('an ambiguous outcome blocks automatic retries and is not counted',async()=>{
  const store=memory()
  await deliver(store,input,actor,async()=>{throw Error('connection dropped')})
  const row=await store.read(),current=row.data.jobs[0]
  assert.equal(isSubmitted(current),false)
  assert.ok(lockedRun(current))
  assert.throws(()=>saveJob(row.data,{...current,resume:'Edited'},actor))
  assert.throws(()=>reserve(row.data,input,actor))
  assert.equal(weekCount(row.data.jobs),0)
})
test('questions do not mark a role applied, and another editor’s changes survive',async()=>{
  const store=memory()
  let times=0
  const send=async(_,guard)=>{
    times++
    const row=await store.read()
    assert.ok(lockedRun(row.data.jobs[0]))
    await store.write(row.revision,{...row.data,goal:{min:1,max:5}})
    await guard()
    return {reason:'questions'}
  }
  await deliver(store,input,actor,send)
  const next=(await store.read()).data
  assert.equal(next.goal.max,5)
  assert.equal(next.jobs[0].dispatch.state,'manual')
  assert.equal(next.jobs[0].status,'Approved')
  assert.equal(weekCount(next.jobs),0)
  assert.equal(times,1)
})
test('a changed reservation cannot be reconciled against another version',()=>{
  const {data:holding,run}=reserve(data,input,actor)
  assert.throws(()=>finish(holding,{...run,id:'different'},{reason:'confirmed'}))
  assert.throws(()=>finish(data,run,{reason:'confirmed'}))
})
test('both verified public job IDs resolve to the same employer form, with no fallback for a different job',()=>{
  const reqId='a98a9c57-ab79-4b95-951c-65653ba308eb'
  const example={company:'Brooksource',title:'Power BI Developer',reqId,url:'https://www.dice.com/job-detail/'+reqId}
  const target=destination(example)
  assert.equal(target.provider,'brooksource')
  assert.deepEqual(destination({...example,reqId:'a1Wcv000001EyYPEA0'}),target)
  assert.equal(destination({...example,reqId:'unrelated'}),null)
  assert.equal(destination({...example,url:example.url.replace('a98a9','a98b9'),reqId:'a1Wcv000001EyYPEA0'}),null)
})
test('only a confirmed delivery freezes verified fields and answers with the version',async()=>{
  const {archiveRows,findSubmissions}=await import('./archive.mjs')
  const {joinCareer}=await import('./career.mjs')
  const answers=[{question:'Your motivation?',answer:'I study data quality.'}]
  const contact=[{question:'Email',answer:input.email}]
  const req={...input,screen:{...input.screen,at:Date.now(),answers:[answers[0].answer]}}
  const {data:pending,run}=reserve(data,req,actor)
  const result={reason:'confirmed',responses:answers,contact,letter:false}
  const view=d=>archiveRows(joinCareer([],d.jobs,d.weights,'2026-12-15'))
  assert.equal(view(pending).length,0)
  for(const reason of ['uncertain','questions']){
    const failed=finish(pending,run,{...result,reason})
    assert.equal(failed.jobs[0].versions[0].responses,undefined)
    assert.equal(view(failed).length,0)
  }
  const done=finish(pending,run,result)
  answers[0].answer='New draft'
  done.answerBook=[{question:'Your motivation?',answer:'Changed'}]
  const archived=view(done)
  assert.equal(archived.length,1)
  assert.equal(archived[0].availability,'Captured')
  assert.equal(archived[0].docs.length,1)
  assert(archived[0].docs[0][1].includes(input.email))
  assert.equal(findSubmissions(archived,'EXAMPLE Motivation quality').length,1)
  assert.equal(findSubmissions(archived,'Changed').length,0)
  assert.equal(findSubmissions(archived,'New draft').length,0)
  assert.equal(view(finish(pending,run,{reason:'confirmed'}))[0].availability,'Unavailable')
  const manual=saveJob(data,{...job,appliedOn:'2020-01-01'},actor,'submit','My actual response')
  assert.equal(view(manual)[0].availability,'Recorded')
  assert.equal(view(manual)[0].reported,'My actual response')
})

test('durable confirmation survives conflicts, exceptions, lost acknowledgements and a restart',async()=>{
  for(const fault of ['conflict','read','write','lost','journal']){
    const store=memory(),{read,write,log}=store
    let sends=0,remaining=3
    const responses=[{question:'Preferred project?',answer:' A  &  B '}]
    const contact=[{question:'Email',answer:input.email}]
    const receipt={reason:'confirmed',responses,contact}
    const result=await deliver(store,{...input,screen:{...input.screen,answers:[responses[0].answer]}},actor,async(_,guard)=>{
      await guard()
      sends++
      const row=await read()
      await write(row.revision,{...row.data,applicationEmail:'new@example.org',goal:{min:5,max:10}})
      if(fault==='read')store.read=async()=>{if(remaining-->0)throw Error();return read()}
      if(fault==='journal'){
        const insert=log.insert
        log.insert=async e=>{await insert(e);throw Error()}
      }
      store.write=async(...args)=>{
        if(remaining-->0){
          if(fault==='conflict')return false
          if(fault==='write')throw Error()
          if(fault==='lost'){await write(...args);throw Error()}
        }
        return write(...args)
      }
      return receipt
    })
    assert.equal(result.status,['lost','journal'].includes(fault)?200:202)
    const restarted={read,write,log}
    const runId=(await read()).data.jobs[0].dispatch.id
    const sync=()=>reconcile(restarted,{id:job.id,runId,outcome:{reason:'uncertain'}})
    await Promise.all([sync(),sync()])
    assert.equal((await sync()).status,200)
    const saved=(await read()).data,v=saved.jobs[0].versions[0]
    assert.equal(weekCount(saved.jobs),1)
    assert.equal(saved.goal.min,5)
    assert.equal(v.submittedAt,log.events[1].payload.at)
    assert.equal(v.submittedBy,actor)
    assert.deepEqual(v.responses,responses)
    assert.deepEqual(v.contact,contact)
    assert.equal(log.events.length,2)
    assert.equal(sends,1)
  }
})
test('missing journal prevents dispatch and interrupted receipt cannot be supplied by a client',async()=>{
  for(const before of [true,false]){
    const store=memory()
    let sends=0
    const fail=async()=>{throw Error('offline')}
    if(before)store.log.insert=fail
    await assert.rejects(deliver(store,input,actor,async(_,guard)=>{
      await guard();sends++
      store.log.insert=fail
      return {reason:'confirmed'}
    }),/Receipt storage unavailable/)
    const row=await store.read()
    assert.equal(sends,before?0:1)
    assert.equal((await reconcile(store,{id:job.id,runId:row.data.jobs[0].dispatch.id,reason:'confirmed'})).status,409)
    assert.equal(weekCount(row.data.jobs),0)
    assert.ok(lockedRun(row.data.jobs[0]))
  }
})

test('hold survives cleared UI, edited and recreated roles, and a stale second tab',async()=>{
  const store=memory()
  let sends=0
  const send=async(_,guard)=>{await guard();sends++;return {reason:'uncertain'}}
  await deliver(store,input,actor,send)
  const original=await store.read(),run=original.data.jobs[0].dispatch
  const cleared={...job,dispatch:{...run,state:'cleared'}}
  const edited=saveJob({...data,jobs:[cleared]},{...cleared,resume:role.resume+' edited'},actor,'approve')
  for(const replacement of [cleared,edited.jobs[0],{...job,id:'recreated'}]){
    await store.write((await store.read()).revision,{...data,jobs:[replacement]})
    const attempt={...input,id:replacement.id,version:replacement.versions.at(-1).number,revision:(await store.read()).revision}
    assert.ok([409,422].includes((await deliver(store,attempt,actor,send)).status))
  }
  assert.equal(sends,1)
  assert.equal(store.log.events[0].run_id,run.id)
  assert.equal(store.log.events[0].payload.version.resume,role.resume)
})

test('verified non-delivery requires a separate single-use decision with the current version',async()=>{
  const {reviewRow,candidates}=await import('./daily.mjs')
  const store=memory()
  let sends=0
  const send=async(_,guard)=>{await guard();sends++;return {reason:sends===1?'uncertain':'confirmed'}}
  await deliver(store,input,actor,send)
  const held=await store.read(),runId=held.data.jobs[0].dispatch.id
  const decide={id:job.id,runId,intent:'resolve-attempt',version:1,revision:held.revision,decision:'undelivered'}
  const now=Date.now()+130000
  assert.equal((await reconcile(store,decide,actor)).status,409)
  assert.equal((await reconcile(store,{...decide,decision:'unresolved'},actor,now)).reason,'unresolved')
  assert.equal((await reconcile(store,decide,actor,now)).status,409)
  assert.equal((await reconcile(store,{...decide,revision:(await store.read()).revision},actor,now)).reason,'undelivered')
  const latest=await store.read(),j=latest.data.jobs[0]
  assert.equal(reviewRow(latest.data,j,input.email).input,null)
  assert.equal(candidates(latest.data).length,0)
  const next={...input,revision:latest.revision}
  assert.equal((await deliver(store,next,actor,send)).status,409)
  const retry={...next,retryRunId:runId,decisionId:j.dispatch.decisionId}
  assert.equal((await deliver(store,{...retry,version:2},actor,send)).status,422)
  assert.equal(sends,1)
  const results=await Promise.all([deliver(store,retry,actor,send),deliver(store,retry,actor,send)])
  assert.deepEqual(results.map(x=>x.status).sort(),[200,409])
  assert.equal(sends,2)
  assert.equal(weekCount((await store.read()).data.jobs),1)
  assert.deepEqual(store.log.events.map(e=>e.kind),['start','result','decision','decision','start','result'])
  assert.equal(store.log.events[4].payload.retryOf,runId)
})

test('verified manual receipt credits once without fabricating a server confirmation',async()=>{
  const store=memory()
  await deliver(store,input,actor,async()=>({reason:'uncertain'}))
  const held=await store.read(),j=held.data.jobs[0]
  const request={id:j.id,runId:j.dispatch.id,intent:'resolve-attempt',version:1,revision:held.revision,
    decision:'received',appliedOn:today()}
  const now=Date.now()+130000
  for(let n=0;n<2;n++)assert.equal((await reconcile(store,request,actor,now)).reason,'received')
  const saved=(await store.read()).data
  assert.equal(weekCount(saved.jobs),1)
  assert.equal(saved.jobs[0].dispatch.state,'recorded')
  assert.equal(saved.jobs[0].versions[0].responses,undefined)
  assert.equal(store.log.events.length,3)
})

test('delayed durable confirmation wins over a stale non-delivery choice',async()=>{
  const store=memory(),write=store.write
  let sends=0
  await deliver(store,input,actor,async(_,guard)=>{
    await guard();sends++
    store.write=async()=>false
    return {reason:'confirmed',responses:[],contact:[{question:'Email',answer:input.email}]}
  })
  store.write=write
  const row=await store.read(),runId=row.data.jobs[0].dispatch.id
  const stale={id:job.id,version:1,revision:row.revision,runId,intent:'resolve-attempt',decision:'undelivered'}
  assert.equal((await reconcile(store,stale,actor,Date.now()+130000)).reason,'confirmed')
  assert.equal(weekCount((await store.read()).data.jobs),1)
  assert.equal(store.log.events.length,2)
  assert.equal(sends,1)
})

test('one monotonic budget includes authentication, reservation, final check, receipt and storage',async()=>{
  const {requestBudget}=await import('./delivery-budget.mjs')
  for(const stage of ['auth','reservation','last-check','receipt','storage']){
    let elapsed=0,sends=0
    const budget=requestBudget(()=>elapsed)
    const store=memory(),insert=store.log.insert
    if(stage==='auth')elapsed=46000
    store.log.insert=async event=>{
      if(stage==='reservation')elapsed=47000
      if(stage==='storage'&&event.kind==='result'){
        elapsed=88000
        budget.timeout(4000)
      }
      return insert(event)
    }
    const attempt=deliver(store,input,actor,async(_,guard)=>{
      elapsed=44000
      await guard()
      if(stage==='last-check')elapsed+=2000
      await guard()
      sends++
      elapsed+=12000
      assert.equal(budget.canSend(),false)
      assert.equal(budget.canObserve(),true)
      return {reason:'confirmed'}
    },budget)
    if(stage==='storage'){
      await assert.rejects(attempt,/Receipt storage unavailable/)
      assert.throws(()=>budget.timeout(4000))
      const held=await store.read()
      assert.ok(lockedRun(held.data.jobs[0]))
      assert.equal(store.log.events.length,1)
    }else{
      await attempt
      assert.equal(weekCount((await store.read()).data.jobs),stage==='receipt'?1:0)
    }
    assert.equal(sends,['receipt','storage'].includes(stage)?1:0)
  }
})
