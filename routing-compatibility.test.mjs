import {makeDestination} from './routing-fixture.mjs'
// Ascend #47: compatibility of records created under the removed provider
// crosswalk. Offline only: fictional fixtures, public exports, no I/O.
//
// Run: node --test routing-compatibility.test.mjs
//
import test from 'node:test'
import assert from 'node:assert/strict'
import {destination,reviewDelivery,reserve,finish,lockedRun,reasons} from './delivery.mjs'
import {workspace,blankJob,saveJob,matchJob,isSubmitted,weekCount,today} from './workflow.mjs'
import {browserPath,assistedTarget,handoff,assistedFillTask} from './assist.mjs'
import {needsScreen,recoverable} from './screening.mjs'

// ---- Fictional fixtures ---------------------------------------------------
const actor='reviewer@example.org'
const email='before@example.org'
const LISTING='https://www.dice.com/job-detail/00000000-0000-4000-8000-000000000047'
const MOVED_LISTING='https://www.dice.com/job-detail/00000000-0000-4000-8000-000000000048'
const OLD_DEST='https://careers.example.test/jobs/ex-req-0047/'
// The kind of entry the removed crosswalk held. Used only to prove the fixture
// is a genuine prior-mapping record; production destination has no entries.
const FORMER_ROUTE={key:'ex-req-0047',source:{provider:'dice',id:'00000000-0000-4000-8000-000000000047'},url:OLD_DEST,
  company:'Example Staffing',title:'Sample Analyst',provider:'example-ats',number:'EX-0047'}
const formerDestination=makeDestination([FORMER_ROUTE])

const resume='ALEX TAYLOR\nCity, FL | 202.555.0100 | before@example.org\nexample.org\n\nANALYST\n\nEXPERIENCE\n'+
  Array.from({length:18},(_,i)=>'• Delivered dashboard '+i+' to the team and reconciled differences.').join('\n')
const coverLetter='Dear team,\n\nI would be glad to speak with you.\n\nBest,\nAlex Taylor\nbefore@example.org'
const description='Fictional posting. '+'Duties include reporting, reconciliation and stakeholder support. '.repeat(6)
const formerDraft={...blankJob(),company:'Example Staffing',title:'Sample Analyst',reqId:'ex-req-0047',url:LISTING,
  resume,coverLetter,answers:'Fictional saved answer',description,descriptionKind:'full'}
const controlDraft={...blankJob(),company:'Unrelated Example Co',title:'Data Engineer',reqId:'',
  url:'https://job-boards.greenhouse.io/unrelatedexample/jobs/4700001',resume,coverLetter,answers:'',description,descriptionKind:'full'}

const approve=draft=>saveJob(workspace(),draft,actor,'approve').jobs[0]
const minutesAgo=m=>new Date(Date.now()-m*60000).toISOString()
const proof=()=>({digest:'a'.repeat(64),at:Date.now(),answers:[]})
const assistCheck=()=>({digest:'b'.repeat(64),at:Date.now(),keys:['first','last','email','resume']})
const responses=[{question:'Fictional question?',answer:'Fictional answer'}]

// A dispatch run as the former crosswalk would have persisted it.
const oldRun=(state,extra={})=>({id:'run-former-'+state,version:1,by:actor,email:'applicant@example.org',at:minutesAgo(30),state,url:OLD_DEST,...extra})

function former(state){
  const j=approve(formerDraft)
  if(state==='confirmed'){
    const at=minutesAgo(30)
    const dispatch=oldRun('confirmed',{reason:'confirmed',finishedAt:at,letter:true})
    const submission={submittedAt:at,submittedBy:actor,appliedOn:today()}
    const versions=[{...j.versions[0],...submission,dispatch,responses}]
    return {...j,...submission,status:'Applied',dispatch,versions}
  }
  if(state==='running')return {...j,dispatch:oldRun('running')}
  if(state==='uncertain')return {...j,dispatch:oldRun('uncertain',{reason:'uncertain',finishedAt:minutesAgo(29),letter:false})}
  if(state==='manual-questions')return {...j,dispatch:oldRun('manual',{reason:'questions',finishedAt:minutesAgo(29),letter:false})}
  if(state==='manual-unavailable')return {...j,dispatch:oldRun('manual',{reason:'unavailable',finishedAt:minutesAgo(29),letter:false})}
  throw Error('unknown fixture '+state)
}
const control=()=>approve(controlDraft)
const data=(...jobs)=>({...workspace(),jobs})
const STATES=['confirmed','running','uncertain','manual-questions','manual-unavailable']

// Every send-shaped input an old record could supply or a client could replay.
function sendInputs(job){
  const base={id:job.id,version:1,email,intent:'apply-now'}
  return [
    {...base,destination:OLD_DEST},
    {...base,destination:job.dispatch?.url},
    {...base,destination:LISTING},
    {...base,destination:OLD_DEST,approval:'approve-and-apply'},
    {...base,destination:LISTING,approval:'approve-and-apply',assist:assistCheck()},
    {...base,destination:OLD_DEST,screen:proof()},
    {...base,destination:OLD_DEST,approval:'approve-and-apply',screen:proof()}
  ]
}

// ---- Fixture sanity -------------------------------------------------------
test('fixtures: former records really came from the old mapping and now fall back to a personal handoff',()=>{
  const j=former('manual-questions')
  assert.deepEqual(formerDestination(j),{url:OLD_DEST,provider:'example-ats',number:'EX-0047'})
  assert.equal(destination(j),null)
  const route=browserPath(j)
  assert.equal(route.provider,'dice')
  assert.equal(route.scan,false)
  assert.equal(route.url,LISTING)
  assert.equal(assistedTarget(j,assistCheck()),null)
  assert.equal(needsScreen(destination(j)),false)
  for(const s of STATES)assert.equal(destination(former(s)),null,s)
})

// ---- Control --------------------------------------------------------------
test('control: an unrelated Greenhouse role still reviews and reserves with former records present',()=>{
  const c=control()
  const d=data(...STATES.map(former),c)
  const before=structuredClone(d)
  assert.deepEqual(destination(c),{url:controlDraft.url,provider:'greenhouse'})
  assert.equal(matchJob(c,d.jobs).kind,'new')
  assert.doesNotThrow(()=>reviewDelivery(d,c,email,1,actor,{proof:proof()}))
  const r=reserve(d,{id:c.id,version:1,email,intent:'apply-now',destination:controlDraft.url,screen:proof()},actor)
  assert.equal(r.run.url,controlDraft.url)
  assert.equal(r.run.state,'running')
  // Reservation touched only the control role.
  for(const b of before.jobs)if(b.id!==c.id)assert.deepEqual(r.data.jobs.find(j=>j.id===b.id),b)
  assert.deepEqual(d,before)
})

// ---- No resend from old dispatch information ------------------------------
for(const state of STATES){
  test('no send path for a former '+state+' record, whatever the input',()=>{
    const j=former(state)
    const d=data(j)
    const before=structuredClone(d)
    assert.throws(()=>reviewDelivery(d,j,email,1,actor),state)
    assert.throws(()=>reviewDelivery(d,j,email,1,actor,{proof:proof()}),state)
    assert.throws(()=>reviewDelivery(d,j,email,1,actor,assistCheck()),state)
    for(const input of sendInputs(j))assert.throws(()=>reserve(d,input,actor),JSON.stringify(Object.keys(input)))
    // Old dispatch details cannot be passed as a browser route either.
    assert.throws(()=>assistedFillTask(j,{url:OLD_DEST,source:LISTING}))
    assert.throws(()=>assistedFillTask(j,{...j.dispatch}))
    assert.deepEqual(d,before,'inputs were not mutated')
  })
}

// ---- Confirmed / submitted ------------------------------------------------
test('confirmed former record: stays submitted, counted once, history and receipt intact',()=>{
  const j=former('confirmed')
  const d=data(j,control())
  const before=structuredClone(j)
  assert.equal(isSubmitted(j),true)
  assert.equal(weekCount(d.jobs),1)
  assert.throws(()=>finish(d,j.dispatch,{reason:'confirmed'}),/Refresh/)
  assert.throws(()=>saveJob(d,{...j,status:'Approved'},actor,'approve'),/already submitted/)
  assert.throws(()=>saveJob(d,{...j,resume:j.resume+' edited'},actor,'save'),/locked/)
  assert.throws(()=>saveJob(d,{...j},actor,'recordExternal','', 'Alex Taylor'),/already submitted|confirmed/)
  assert.throws(()=>assistedFillTask(j,browserPath(j)))
  // A permitted pipeline move keeps the receipt, responses, answers and count.
  const moved=saveJob(d,{...j,status:'Interview'},actor,'save').jobs.find(x=>x.id===j.id)
  for(const k of ['submittedAt','submittedBy','appliedOn','answers','dispatch','versions'])assert.deepEqual(moved[k],before[k],k)
  assert.equal(weekCount(saveJob(d,{...j,status:'Interview'},actor,'save').jobs),1)
  assert.deepEqual(j,before)
})

// ---- In progress ----------------------------------------------------------
test('running former record: stays locked; only its own run can be reconciled, once',()=>{
  const j=former('running')
  const d=data(j)
  assert.equal(lockedRun(j),true)
  assert.equal(isSubmitted(j),false)
  assert.equal(weekCount(d.jobs),0)
  assert.throws(()=>saveJob(d,{...j,resume:j.resume+' edited'},actor,'save'),/Apply tab/)
  assert.throws(()=>assistedFillTask(j,browserPath(j)))
  assert.throws(()=>finish(d,{...j.dispatch,id:'another-run'},{reason:'confirmed'}))
  // Recording the in-flight outcome is reconciliation, not a resend.
  const done=finish(d,j.dispatch,{reason:'confirmed',responses:[]})
  const after=done.jobs[0]
  assert.equal(after.status,'Applied')
  assert.equal(after.dispatch.url,OLD_DEST,'outcome stays tied to the address actually used')
  assert.equal(after.answers,j.answers)
  assert.equal(weekCount(done.jobs),1)
  assert.throws(()=>finish(done,j.dispatch,{reason:'confirmed'}),/Refresh/)
  assert.equal(weekCount(done.jobs),1)
})

// ---- Uncertain ------------------------------------------------------------
test('uncertain former record: never retried or counted; manual reconciliation keeps history',()=>{
  const j=former('uncertain')
  const d=data(j)
  assert.match(reasons.uncertain,/Do not resend/)
  assert.equal(lockedRun(j),true)
  assert.equal(isSubmitted(j),false)
  assert.equal(weekCount(d.jobs),0)
  assert.throws(()=>finish(d,j.dispatch,{reason:'confirmed'}),/Refresh/)
  assert.throws(()=>saveJob(d,{...j,resume:j.resume+' edited'},actor,'save'),/Apply tab/)
  assert.throws(()=>assistedFillTask(j,browserPath(j)))
  // After checking their inbox, the user records the submission explicitly.
  const recorded=saveJob(d,{...j,appliedOn:today()},actor,'submit').jobs[0]
  assert.equal(recorded.status,'Applied')
  assert.equal(recorded.dispatch.state,'recorded')
  for(const k of ['id','url','at','by','email','version','reason'])assert.equal(recorded.dispatch[k],j.dispatch[k],k)
  assert.equal(recorded.answers,j.answers)
  assert.equal(recorded.versions.length,1)
  assert.equal(weekCount([recorded]),1)
  for(const input of sendInputs(recorded))assert.throws(()=>reserve(data(recorded),input,actor))
})

// ---- Eligible unsent attempts: safe manual continuation --------------------
for(const state of ['manual-questions','manual-unavailable']){
  test(state+' former record: no automatic recovery, personal handoff available, explicit record counts once',()=>{
    const j=former(state)
    const d=data(j,control())
    assert.equal(lockedRun(j),false)
    assert.equal(recoverable(j),state==='manual-questions')
    // The automatic recovery path needs a screened Lever/Greenhouse target.
    assert.throws(()=>reviewDelivery(d,j,email,1,actor,{proof:proof()}),/existing application/)
    const route=browserPath(j)
    const text=handoff(j,route,['questions'])
    assert.ok(text.includes(LISTING))
    assert.ok(!text.includes(OLD_DEST))
    assert.match(text,/Do not apply/)
    const task=assistedFillTask(j,route)
    assert.ok(task.includes(LISTING)&&!task.includes(OLD_DEST))
    assert.match(task,/Stop before submitting/)
    assert.match(task,/Do not mark it applied/)
    assert.equal(weekCount(d.jobs),0)
    const recorded=saveJob(d,{...j,appliedOn:today()},actor,'submit').jobs.find(x=>x.id===j.id)
    assert.equal(recorded.status,'Applied')
    assert.equal(recorded.dispatch.id,j.dispatch.id)
    assert.equal(recorded.dispatch.url,OLD_DEST)
    assert.equal(recorded.dispatch.reason,j.dispatch.reason)
    assert.equal(weekCount(saveJob(d,{...j,appliedOn:today()},actor,'submit').jobs),1)
    assert.throws(()=>saveJob(data(recorded),{...recorded,appliedOn:today()},actor,'submit'),/already submitted/)
  })
}

// ---- Duplicate prevention for prior records --------------------------------
test('duplicates: same listing, moved listing with the same requisition, and the former destination are caught',()=>{
  for(const state of STATES){
    const prior=former(state)
    const d=data(prior)
    const fresh=extra=>({...blankJob(),company:'Example Staffing',title:'Sample Analyst',resume,coverLetter,description,descriptionKind:'full',...extra})
    // Same listing.
    assert.equal(matchJob(fresh({url:LISTING}),d.jobs).kind,'duplicate',state)
    assert.throws(()=>saveJob(d,fresh({url:LISTING}),actor),/already in your pipeline/,state)
    // Changed listing URL, same requisition.
    assert.equal(matchJob(fresh({url:MOVED_LISTING,reqId:'EX-REQ-0047'}),d.jobs).kind,'duplicate',state)
    assert.throws(()=>saveJob(d,fresh({url:MOVED_LISTING,reqId:'ex-req-0047'}),actor),/already in your pipeline/,state)
    // Same role at the former destination, same requisition.
    assert.throws(()=>saveJob(d,fresh({url:OLD_DEST,reqId:'ex-req-0047'}),actor),/already in your pipeline/,state)
    // An exact prior address identifies the attempt even without a requisition.
    assert.equal(matchJob(fresh({url:OLD_DEST}),d.jobs).kind,'duplicate',state)
    assert.throws(()=>saveJob(d,fresh({url:OLD_DEST}),actor),/already in your pipeline/,state)
    // A different listing with only the same employer and title stays possible.
    {
      const url=MOVED_LISTING
      const added=saveJob(d,fresh({url}),actor,'approve')
      const j=added.jobs.find(x=>x.id!==prior.id)
      assert.equal(matchJob(j,added.jobs).kind,'possible',state+' '+url)
      assert.equal(destination(j),null)
      assert.throws(()=>reviewDelivery(added,j,email,1,actor,{proof:proof()}),state+' '+url)
      for(const dest of [url,OLD_DEST,LISTING])
        assert.throws(()=>reserve(added,{id:j.id,version:1,email,intent:'apply-now',destination:dest},actor),state+' '+url)
    }
  }
})
test('duplicates: the unrelated control role is not matched to any former record',()=>{
  const c=control()
  for(const s of STATES)assert.equal(matchJob(c,[former(s)]).kind,'new',s)
})

// Regression cases for edited attempts and missing requisitions.
test('editing materials on a former manual attempt keeps that attempt in history',()=>{
  const j=former('manual-questions')
  const edited=saveJob(data(j),{...j,coverLetter:j.coverLetter+'\nP.S. Fictional edit.'},actor,'save').jobs[0]
  assert.equal(edited.dispatch?.id ?? edited.versions.find(v=>v.dispatch)?.dispatch?.id,j.dispatch.id)
})
test('a new role with no requisition at a former destination is a hard duplicate, not only possible',()=>{
  const prior=former('confirmed')
  const j={...blankJob(),company:'Example Staffing',title:'Sample Analyst',url:OLD_DEST}
  assert.equal(matchJob(j,[prior]).kind,'duplicate')
})

test('edits archive only the saved manual run, including its address and original version',()=>{
  const j=former('manual-unavailable')
  const snapshot=structuredClone(j)
  const d=saveJob(data(j),{...j,dispatch:{...j.dispatch,url:MOVED_LISTING},coverLetter:'Edited'},actor)
  const edited=d.jobs[0]
  assert.deepEqual(j,snapshot)
  assert.equal(edited.dispatch,undefined)
  assert.deepEqual(edited.versions[0].dispatch,snapshot.dispatch)
  assert.notEqual(edited.versions[0].dispatch,j.dispatch)
  assert.equal(edited.versions[1].dispatch,undefined)
  assert.equal(edited.status,'Preparing')
  const next=saveJob(d,{...edited,url:MOVED_LISTING,reqId:''},actor,'approve')
  assert.deepEqual(next.jobs[0].versions[0].dispatch,snapshot.dispatch)
  for(const url of [LISTING,OLD_DEST+'?utm_medium=test',MOVED_LISTING]){
    const fresh={...blankJob(),company:'Different company',title:'Different title',url}
    assert.equal(matchJob(fresh,next.jobs).kind,'duplicate')
    assert.throws(()=>saveJob(next,fresh,actor),/already in your pipeline/)
  }
  assert.equal(weekCount(next.jobs),0)
  assert.equal(destination(next.jobs[0]),null)
  assert.throws(()=>reserve(next,{id:j.id,intent:'apply-now',version:3,email,destination:OLD_DEST},actor))
  const recorded=saveJob(next,{...next.jobs[0],appliedOn:today()},actor,'submit')
  assert.equal(weekCount(recorded.jobs),1)
  assert.deepEqual(recorded.jobs[0].versions[0].dispatch,snapshot.dispatch)
  assert.equal(recorded.jobs[0].dispatch,undefined)
})
test('ambiguous manual history cannot be silently overwritten or invented',()=>{
  const j=former('manual-questions')
  const broken={...j,dispatch:{...j.dispatch,version:8}}
  assert.throws(()=>saveJob(data(broken),{...broken,coverLetter:'Changed'},actor),/previous manual/)
  const fresh=approve({...formerDraft,dispatch:j.dispatch,versions:j.versions})
  assert.equal(fresh.dispatch,undefined)
  assert.equal(fresh.versions[0].dispatch,undefined)
})
