import {makeDestination,validRoutes} from './routing-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {saveJob,workspace,blankJob,weekCount,isSubmitted} from './workflow.mjs'
import {packet,reserve,destination,finish,lockedRun} from './delivery.mjs'
import {deliver} from './application-service.mjs'
import {makePdf} from './application-pdf.mjs'
import {PDFDocument} from 'pdf-lib'

const role={...blankJob(),company:'Example',title:'Analyst',url:'https://job-boards.greenhouse.io/example/jobs/123',
 resume:'ALEX TAYLOR\nCity, FL | 202.555.0100 | before@example.org\nexample.org\n\nANALYST\n\nEXPERIENCE\n'+
 Array.from({length:18},(_,i)=>'• Delivered dashboard '+i+' to the team and reconciled differences.').join('\n'),
 coverLetter:'Dear team,\n\nI would be glad to speak with you.\n\nBest,\nAlex Taylor\nbefore@example.org'}
const data=saveJob(workspace(),role,'Approver','approve'),job=data.jobs[0]
const actor='signed-in@example.org'
const input={screen:{digest:'a'.repeat(64),at:Date.now(),answers:[]},id:job.id,revision:10,version:1,email:'before@example.org',intent:'apply-now',destination:role.url}
function memory(){
  let row={revision:10,data:{...structuredClone(data),automatedSubmissionsPaused:false}}
  return {async read(){return structuredClone(row)},async write(rev,data){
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
const sampleListing='00000000-0000-4000-8000-000000000047'
const sampleRoute={key:'ex-req-0047',source:{provider:'dice',id:sampleListing},url:'https://careers.example.test/jobs/ex-req-0047/',
  company:'Example Staffing',title:'Sample Analyst',provider:'example-ats',number:'EX-0047'}
const listed={company:'Example Staffing',title:'Sample Analyst',reqId:'',url:'https://www.dice.com/job-detail/'+sampleListing}
const canonical={...listed,url:sampleRoute.url,reqId:'ex-req-0047'}
const expected={url:sampleRoute.url,provider:'example-ats',number:'EX-0047'}
const leverUrl='https://jobs.lever.co/example/00000000-0000-4000-8000-0000000000aa'
test('production routing has no crosswalk entries and ignores mappings carried on a job',()=>{
  for(const j of [listed,canonical,{...listed,reqId:'ex-req-0047'},{...listed,routes:[sampleRoute],crosswalk:sampleRoute}])
    assert.equal(destination(j),null)
  assert.equal(makeDestination()(canonical),null)
  assert.equal(makeDestination(undefined)(listed),null)
})
test('Lever and Greenhouse routing is unchanged',()=>{
  for(const route of [destination,makeDestination([sampleRoute])]){
    assert.deepEqual(route({...role}),{url:role.url,provider:'greenhouse'})
    assert.deepEqual(route({...role,url:leverUrl}),{url:leverUrl+'/apply',provider:'lever'})
    assert.deepEqual(route({...role,url:leverUrl+'/apply'}),{url:leverUrl+'/apply',provider:'lever'})
    assert.equal(route({...role,url:'https://boards.greenhouse.io/example/jobs/123'}),null)
    assert.equal(route({...role,url:'https://job-boards.greenhouse.io.unrelated.example/test/jobs/123'}),null)
  }
})
test('a fictional crosswalk resolves only when listing, company, title and requisition agree',()=>{
  const routed=makeDestination([sampleRoute])
  for(const j of [listed,{...listed,reqId:'EX-REQ-0047'},{...listed,reqId:sampleListing},canonical,{...listed,company:' example staffing '}])
    assert.deepEqual(routed(j),expected)
  const wrong=[
    {...listed,company:'Other Staffing'},                        // wrong company
    {...listed,title:'Sample Analyst II'},                        // wrong title
    {company:'Other Staffing',title:'Sample Analyst',url:'https://example.org/jobs/1'}, // title alone
    {...listed,reqId:'ex-req-0048'},                              // wrong requisition
    {...canonical,reqId:''},                                      // canonical page needs the requisition
    {...canonical,reqId:sampleListing},
    {...listed,url:listed.url.replace('047','048')},              // altered listing
    {...canonical,url:sampleRoute.url+'?ref=1'},                  // altered destination
    {...canonical,url:sampleRoute.url.replace('https:','http:')},
    {...canonical,url:sampleRoute.url.replace('0047/','0048/')},
    {...canonical,url:'https://careers.example.test.attacker.example/jobs/ex-req-0047/'}
  ]
  for(const j of wrong)assert.equal(routed(j),null,JSON.stringify(j))
})
test('missing or inconsistent configuration disables the crosswalk entirely',()=>{
  const second={...sampleRoute,key:'ex-req-0048',source:{provider:'dice',id:'00000000-0000-4000-8000-000000000048'},url:'https://careers.example.test/jobs/ex-req-0048/'}
  const bad=[undefined,null,{},'[]',[null],[{...sampleRoute,source:undefined}],
    [sampleRoute,{...second,key:'ex-req-0047'}],                  // duplicate requisition
    [sampleRoute,{...second,source:sampleRoute.source}],         // duplicate listing
    [sampleRoute,{...second,url:sampleRoute.url}],               // duplicate destination
    [{...sampleRoute,url:'http://careers.example.test/jobs/ex-req-0047/'}],
    [{...sampleRoute,url:sampleRoute.url+'?ref=1'}],
    [{...sampleRoute,url:'https://user@careers.example.test/jobs/ex-req-0047/'}],
    [{...sampleRoute,url:'https://job-boards.greenhouse.io/example/jobs/123'}],
    [{...sampleRoute,provider:'greenhouse'}],[{...sampleRoute,provider:'lever'}],
    [{...sampleRoute,title:''}],[{...sampleRoute,company:' '}],[{...sampleRoute,number:''}],[{...sampleRoute,key:'../x'}],
    Array.from({length:21},(_,i)=>({...sampleRoute,key:'k'+i}))]
  for(const config of bad){
    assert.equal(validRoutes(config),null)
    assert.equal(makeDestination(config)(listed),null)
    assert.deepEqual(makeDestination(config)({...role}),{url:role.url,provider:'greenhouse'})
  }
  assert.deepEqual(validRoutes([]),[])
  assert.ok(Object.isFrozen(validRoutes([sampleRoute])[0]))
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

test('workspace pause fails closed for both members before any reservation or browser call',async()=>{
  for(const member of [actor,'collaborator@example.org']){
    for(const value of [true,undefined,null,0,'false']){
      const row={revision:10,data:{...data,automatedSubmissionsPaused:value}}
      let writes=0,calls=0
      const store={read:async()=>row,write:async()=>{writes++;return true}}
      const result=await deliver(store,{...input,automatedSubmissionsPaused:false},member,async()=>{calls++})
      assert.equal(result.status,423)
      assert.equal(writes,0)
      assert.equal(calls,0)
      assert.equal(row.data.jobs[0].dispatch,undefined)
    }
  }
})
test('a pause before the final guard stops the click, while an existing receipt can still sync',async()=>{
  for(const afterClick of [false,true]){
    const store=memory()
    let clicks=0
    const pause=async()=>{
      const row=await store.read()
      assert(await store.write(row.revision,{...row.data,automatedSubmissionsPaused:true}))
    }
    const result=await deliver(store,input,actor,async(_,guard)=>{
      if(!afterClick)await pause()
      await guard()
      clicks++
      if(afterClick)await pause()
      return {reason:'confirmed',responses:[]}
    })
    const fresh=await store.read(),job=fresh.data.jobs[0]
    assert.equal(fresh.data.automatedSubmissionsPaused,true)
    assert.equal(clicks,Number(afterClick))
    assert.equal(result.status,afterClick?200:423)
    assert.equal(job.dispatch.state,afterClick?'confirmed':'paused')
    assert.equal(isSubmitted(job),afterClick)
    assert.equal(weekCount(fresh.data.jobs),Number(afterClick))
    if(afterClick)assert.deepEqual(job.versions[0].responses,[])
  }
})

test('a different application email cannot replace approved contact in either PDF or reserve a send',async()=>{
  const other='alternate@example.org'
  const snapshot=structuredClone(data)
  const store=memory()
  let calls=0
  const changed={...input,email:other}
  const response=await deliver(store,changed,actor,async()=>{calls++;return {reason:'confirmed'}})
  assert.equal(calls,0)
  assert.equal(response.status,422)
  assert.equal((await store.read()).revision,10)
  const full={...data,jobs:[{...job,descriptionKind:'full',description:'Analyze operational reports for the finance team. '.repeat(15)}]}
  assert.doesNotThrow(()=>reserve(full,{...input,approval:'approve-and-apply'},actor))
  assert.throws(()=>reserve(full,{...changed,approval:'approve-and-apply'},actor),/email/i)
  assert.throws(()=>packet(job,other),/email/i)
  assert.deepEqual(data,snapshot)

  const edit=saveJob(data,{...job,resume:job.resume.replace('before@example.org',other)},actor)
  const inconsistent=saveJob(edit,edit.jobs[0],actor,'approve')
  assert.throws(()=>packet(inconsistent.jobs[0],other),/cover letter/i)
  const approved=saveJob(edit,{...edit.jobs[0],coverLetter:job.coverLetter.replace('before@example.org',other)},actor,'approve')
  const saved=workspace(JSON.parse(JSON.stringify(approved)))
  const next=packet(saved.jobs[0],other)
  assert.ok(next.version>1)
  assert.equal(next.email,other)
  for(const kind of ['resume','coverLetter']){
    assert.equal(next[kind],saved.jobs[0].versions.at(-1)[kind])
    assert.deepEqual(await makePdf(next,kind),await makePdf(packet(approved.jobs[0],other),kind))
  }
  assert.throws(()=>packet(saved.jobs[0],'before@example.org'))
  assert.equal(weekCount(saved.jobs),0)
})

test('PDF filenames distinguish similar roles and revisions even after truncation',async()=>{
  const {filename}=await import('./application-pdf.mjs')
  const sample={...role,company:'North'.repeat(32),title:'Reporting and forecasting analyst',reqId:'A1'}
  const one=saveJob(workspace(),sample,actor,'approve')
  const two=saveJob(workspace(),{...sample,reqId:'B2',url:sample.url+'9'},actor,'approve')
  const revised=saveJob(one,{...one.jobs[0],answers:'Additional detail'},actor,'approve')
  const names=new Set()
  for(const state of [one,two,revised]){
    const item=state.jobs[0]
    const docs=packet(item,'before@example.org')
    for(const kind of ['resume','coverLetter']){
      const name=filename(docs,kind)
      assert.ok(name.length<=114)
      assert.match(name,/^[a-zA-Z0-9_-]+\.pdf$/)
      assert.ok(name.includes('Reporting'))
      assert.ok(name.endsWith('_v'+docs.version+'.pdf'))
      assert.equal(filename(packet(JSON.parse(JSON.stringify(item)),docs.email),kind),name)
      names.add(name)
    }
  }
  assert.equal(names.size,6)
})

test('approved contact survives a different default, reopening and manual recording without rewriting legacy receipts',async()=>{
  const {archiveRows}=await import('./archive.mjs')
  const {joinCareer}=await import('./career.mjs')
  const {reviewEmail}=await import('./private-review.mjs')
  const alternate='alternate@example.org'
  const changed={...data,applicationEmail:alternate}
  const loaded=workspace(JSON.parse(JSON.stringify(changed)))
  const role=loaded.jobs[0]
  assert.equal(reviewEmail(loaded,role),input.email)
  const docs=packet(role,reviewEmail(loaded,role))
  const record=saveJob(loaded,{...role,appliedOn:'2020-01-01'},actor,'submit','Recorded answer')
  const view=d=>archiveRows(joinCareer([],workspace(JSON.parse(JSON.stringify(d))).jobs,d.weights,'2026-12-15'))
  assert.deepEqual(view(record)[0].docs,[['Saved résumé',docs.resume],['Saved cover letter',docs.coverLetter]])
  const external=saveJob(loaded,{...role,appliedOn:'2020-01-01'},actor,'recordExternal','Edited outside Ascend','Helper')
  const [row]=view(external)
  assert.equal(row.recordedBy,actor)
  assert.equal(row.appliedBy,'Helper')
  assert.equal(row.reported,'Edited outside Ascend')
  assert.deepEqual(row.docs,[])
  const {data:pending,run}=reserve(data,input,actor)
  const legacy=finish(pending,run,{reason:'confirmed',letter:true})
  legacy.jobs[0].versions.at(-1).dispatch.email=alternate
  const [prior]=view(legacy)
  assert.equal(prior.docs.length,2)
  assert.ok(prior.docs.every(([,text])=>text.includes(alternate)&&!text.includes(input.email)))
})

test('only the stored résumé version selects the full career PDF layout',async()=>{
  const current=structuredClone(job),v=current.versions.at(-1)
  const trace={resumeLayout:'career-v1',sections:['Résumé']}
  current.tailoring=trace
  v.resume=current.resume=role.resume.split('EXPERIENCE')[0]+'PROFESSIONAL EXPERIENCE\n\n'+
    [2024,2022,2020].map(y=>'Example '+y+'\nAnalyst  |  01/'+y+' – 12/'+y+'\n• Checked weekly store orders and credits.').join('\n\n')
  const previous=packet(current,input.email)
  assert.equal(previous.resumeLayout,undefined)
  v.tailoring={...trace,sections:['Cover letter']}
  assert.deepEqual(await makePdf(packet(current,input.email)),await makePdf(previous))
  v.tailoring=trace
  const fresh=packet(current,input.email)
  assert.equal(fresh.resumeLayout,'career-v1')
  assert.notDeepEqual(await makePdf(fresh),await makePdf(previous))
  assert.deepEqual(await makePdf(fresh),await makePdf({...previous,version:undefined}))
  assert.deepEqual(await makePdf(fresh,'coverLetter'),await makePdf(previous,'coverLetter'))
})
