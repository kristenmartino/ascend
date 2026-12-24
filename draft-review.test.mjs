import {fictional} from './history/fictional.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {canReviewAgain,renewedApproval,materialsFallback,answerText,directDraft,prepareSaved,previewDraft} from './draft-review.mjs'
import {blankJob,workspace,saveJob} from './workflow.mjs'
import {workspacePaused,submissionHold} from './submission-pause.mjs'

const actor='reviewer@example.invalid'
const job={...blankJob(),title:'Systems Analyst',company:'Example',url:'https://job-boards.greenhouse.io/example/jobs/123456789',reqId:'123',
  status:'Preparing',description:'Fictional role. '.repeat(50),descriptionKind:'full',
  resume:'Alex Example\nOakland, CA | 202.555.0100 | alex@example.invalid\nexample.invalid\n\nEXPERIENCE\n'+'Tested a sample process. '.repeat(10),
  answers:'Phone country\nUnited States +1\n\nCity\nOakland, CA\n\nDescribe a project\nFirst paragraph.\n\nAnother paragraph.\n\nLinkedIn\nhttps://www.linkedin.com/in/example'}
const data=saveJob(workspace({jobs:[],automatedSubmissionsPaused:true,applicationEmail:'other@example.invalid'}),job,actor)
fictional(data)
const original=data.jobs[0]
const questions=[['dial','Phone country code'],['city','Location (City)'],['textarea','Describe a project'],['text','LinkedIn Profile']].map(([kind,label],i)=>({key:'test'+i,kind,label,choices:i?[]:['United States +1'],limit:1000}))
const input={screen:true,digest:'b'.repeat(64),at:Date.now(),letter:false,questions,answers:questions.map(()=>''),confirmed:false}
const values=['United States +1','Oakland, CA','First paragraph.\n\nAnother paragraph.','https://www.linkedin.com/in/example']
const result=prepareSaved(original,input)
const check={...result,confirmed:true}

test('match whole prompts, including reordered fields and paragraph breaks, never authorize',()=>{
  assert.deepEqual(result.answers,values)
  assert.equal(result.confirmed,false)
  assert.deepEqual(prepareSaved(original,{...input,questions:questions.toReversed()}).answers,values.toReversed())
  for(const changed of [{reason:'expired'},{liveTitle:'Changed'},{blocked:'Consent'},{questions:[questions[0],questions[0],...questions.slice(2)]},
    {questions:questions.map((q,i)=>i===2?{...q,label:q.label+' and agree to terms'}:q)}]){
    assert.deepEqual(prepareSaved(original,{...input,...changed}).answers,input.answers)
  }
  assert.equal(prepareSaved(original,{...input,edited:{1:true}}).answers[1],'')
})
test('exact answers survive a save and reopen, including blank or heading-like paragraphs',()=>{
  for(const text of ['','An example.\n\nSecond section.\nNew line.','A field\n\nLinkedIn\nFictional value','Leading space\n\n  Indent']){
    const answers=values.with(2,text)
    const next=saveJob(data,{...original,answers:answerText(original,{...check,answers})},actor)
    const fresh=prepareSaved(next.jobs[0],input)
    assert.deepEqual(fresh.answers,answers)
    assert.equal(fresh.confirmed,false)
    assert.equal(next.jobs[0].versions.length,2)
    assert.equal(next.jobs[0].status,'Preparing')
  }
})
test('personal steps stay blocked and ordinary edits are retained',()=>{
  const mixed={...check,blocked:'Consent',questions:[...questions,{label:'Accept terms',personal:true}],answers:[...values.with(2,'New example'),'Do not copy']}
  const text=answerText(original,mixed)
  assert.match(text,/New example/)
  assert.doesNotMatch(text,/Do not copy/)
  assert(!previewDraft(data,original,original,mixed,actor).row)
})
test('preview matches the new version, uses its own résumé email and does not mutate state',()=>{
  const before=structuredClone(data)
  const a=previewDraft(data,original,original,check,actor)
  assert.equal(a.row?.version,1,a.issue)
  assert.equal(a.row.docs.email,'alex@example.invalid')
  const b=previewDraft(data,original,original,{...check,answers:values.with(2,'Edited answer')},actor)
  assert.equal(b.row.version,2)
  assert.equal(b.row.input.screen.answers[2],'Edited answer')
  assert.deepEqual(data,before)
  assert(submissionHold&&workspacePaused(data))
})
test('prior attempts, ambiguous versions, changed targets and stale checks cannot be previewed',()=>{
  for(const j of [{dispatch:{state:'manual'}},{attemptIds:['prior']},{versions:[{dispatch:{state:'uncertain'}},...original.versions]},{status:'Applied'}]){
    assert(!directDraft({...original,...j}))
  }
  for(const change of [{confirmed:false},{liveTitle:'Different'},{at:0},{reason:'changed'},{letter:undefined}])
    assert(!previewDraft(data,original,original,{...check,...change},actor).row)
  for(const change of [{company:'Other'},{reqId:'456'},{coverLetter:'New'}])
    assert(!previewDraft(data,original,{...original,...change},check,actor).row)
})

test('manual completion preserves access to approved PDFs without form proof',async()=>{
  const {packet,reserve}=await import('./delivery.mjs')
  for(const report of [null,input,check,{reason:'expired'},{reason:'stale'},{reason:'changed'},{...input,liveTitle:'Other',blocked:'Check title'}])
    assert.equal(materialsFallback(report),false)
  for(const report of [{reason:'unavailable'},{...input,blocked:'Personal step'}]){
    assert.equal(materialsFallback(report),true)
    assert.ok(!previewDraft(data,original,original,report,actor).row)
    const saved=saveJob(data,original,actor,'approve')
    const approved=saved.jobs[0]
    assert.equal(packet(approved,'alex@example.invalid').resume,original.resume)
    assert.equal(approved.dispatch,undefined)
    assert.equal(approved.answers,original.answers)
    assert.throws(()=>reserve(saved,{id:approved.id,intent:'apply-now',version:1,destination:approved.url,email:'alex@example.invalid'},actor),/employer questions/)
  }
})

import {bindReview,assertReviewedForm} from './approved-answers.mjs'
import {reserve,reviewDelivery} from './delivery.mjs'
import {reviewRow} from './daily.mjs'
import {draftAnswers} from './answer-drafts.mjs'
import {recheckValues} from './answer-memory.mjs'

test('approval, reload, new blank check and fresh confirmation retain only the reviewed answers',async()=>{
  const edits=values.with(2,'Edited first line.\n\nSecond paragraph.')
  const review=previewDraft(data,original,original,{...check,answers:edits},actor)
  const approved=saveJob(data,review.draft,actor,'approve')
  const next=fictional(JSON.parse(JSON.stringify(bindReview(approved,original.id,review))))
  const j=next.jobs[0],version=j.versions.at(-1)
  assert.ok(!directDraft(j))
  assert.equal(version.number,2)
  assert.ok(!version.reviewedForm.at&&!version.reviewedForm.confirmed)
  assert.ok(!j.dispatch&&!version.submittedAt)
  const reread=await draftAnswers(j,recheckValues(null,input))
  const fresh=prepareSaved(j,{...reread,answers:reread.answers.with(2,'Other suggestion'),restored:{2:true}})
  assert.deepEqual(fresh.answers,edits)
  assert.equal(fresh.confirmed,false)
  const email='alex@example.invalid'
  assert.ok(!reviewRow(next,j,email,fresh).input)
  const row=reviewRow(next,j,email,{...fresh,confirmed:true})
  assert.ok(row.input,row.issue)
  assert.deepEqual(row.input.screen.answers,edits)
  assert.deepEqual(prepareSaved(approved.jobs[0],input).answers,edits)
  const changed=prepareSaved(j,{...fresh,edited:{2:true},answers:values})
  assert.deepEqual(changed.answers,values)
  assert.ok(!reviewRow(next,j,email,{...changed,confirmed:true}).input)
  for(const proof of [null,{...row.input.screen,answers:values},{...row.input.screen,digest:'9'.repeat(64)},{...row.input.screen,at:0}]){
    assert.throws(()=>assertReviewedForm(j,proof))
    assert.throws(()=>reviewDelivery(next,j,email,2,actor,{proof}),/differ/)
    assert.throws(()=>reserve(next,{...row.input,screen:proof},actor),/differ/)
  }
  for(const delta of [{digest:'9'.repeat(64)},{letter:true},{at:0},{questions:[{...questions[0],personal:true},...questions.slice(1)]}]){
    const invalid=prepareSaved(j,{...input,...delta})
    assert.ok(invalid.blocked)
    assert.deepEqual(invalid.answers,input.answers)
  }
  assert.equal(prepareSaved({...j,id:'other'},input).blocked?.includes('approval'),true)
  assert.ok(!prepareSaved({...j,attemptIds:['previous']},input).answers.some(Boolean))
  assert.ok(workspacePaused(next)&&submissionHold)
})

test('a materials-only approval can become a fresh review with unchanged or edited answers',()=>{
  const initial=fictional(saveJob(data,original,actor,'approve'))
  const snapshot=structuredClone(initial),old=initial.jobs[0]
  assert(canReviewAgain(old,check,actor))
  for(const answers of [values,values.with(2,'A new answer.')]){
    const proof={...check,answers}
    const review=previewDraft(initial,old,old,proof,actor)
    assert.ok(review.row,review.issue)
    assert.equal(review.row.version,2)
    assert.deepEqual(initial,snapshot)
    const next=bindReview(renewedApproval(initial,review.draft,actor,proof),old.id,review)
    const updated=next.jobs[0]
    assert.deepEqual(updated.versions[0],old.versions[0])
    assert.equal(updated.versions.length,2)
    assert.deepEqual(updated.versions[1].reviewedForm.answers,answers)
    assert.equal(updated.resume,old.resume)
    assert(!canReviewAgain(updated,proof,actor))
    assert.equal(updated.status,'Approved')
    assert(!updated.dispatch&&!updated.submittedAt&&workspacePaused(next)&&submissionHold)
    assert.deepEqual(initial,snapshot)
    assert.throws(()=>renewedApproval(initial,review.draft,actor,{...proof,at:0}))
  }
  assert(!canReviewAgain(old,check,'another@example.invalid'))
  assert(!canReviewAgain({...old,attemptIds:['prior']},check,actor))
  assert(!canReviewAgain({...old,versions:[{dispatch:{state:'manual'}},...old.versions]},check,actor))
  assert(!previewDraft(initial,old,old,{...check,confirmed:false},actor).row)
})

import {heldDraft,requireDraftReview} from './draft-review.mjs'
import {singleApproval} from './delivery.mjs'
import {candidates,checkSelection,sendInOrder} from './daily.mjs'
import {deliverSingle} from './application-service.mjs'
import {bindHistory,invalidateHistory,requireClear} from './history-check.mjs'

function reassessed(reason='questions'){
  const state=saveJob(workspace(),{...job,answers:'',coverLetter:'Fictional letter'},actor,'approve')
  const j=state.jobs[0]
  j.status='Preparing'
  j.dispatch={id:'manual',state:'manual',reason,version:1,url:j.url,by:actor,
    email:'alex@example.invalid',letter:true,at:j.updatedAt,finishedAt:j.updatedAt}
  return fictional(state)
}
for(const reason of ['questions','changed']){
  test('held '+reason+' draft keeps an exact prior attempt through edits, approval and reopening',async()=>{
    const initial=reassessed(reason),first=initial.jobs[0],before=structuredClone(first)
    const complete={...check,letter:true}
    assert(heldDraft(first))
    assert(!directDraft(first))
    const edited={...first,resume:first.resume+'\nRevised résumé',answers:answerText(first,complete)}
    const reopened=fictional(structuredClone(saveJob(initial,edited,actor)))
    const draft=reopened.jobs[0]
    assert.deepEqual(first,before)
    assert.deepEqual(prepareSaved(draft,input).answers,values)
    const review=previewDraft(reopened,draft,draft,complete,actor)
    assert.ok(review.row,review.issue)
    assert.equal(review.row.input,undefined)
    assert.equal(review.row.preview.version,2)
    assert.equal(review.row.docs.resume,edited.resume)
    assert.equal(review.row.docs.coverLetter,'Fictional letter')
    assert.equal(review.row.preview.screen.letter,true)
    requireDraftReview(reopened,draft,review.draft,complete,actor,review)
    const saved=bindReview(saveJob(reopened,review.draft,actor,'approve'),draft.id,review)
    const approved=fictional(JSON.parse(JSON.stringify(saved)))
    const j=approved.jobs[0]
    assert.deepEqual(j.versions.at(-1).reviewedForm.answers,values)
    assert.equal(j.versions.length,2)
    assert.equal(j.status,'Approved')
    assert(!canReviewAgain(j,complete,actor))
    const again=fictional(saveJob(approved,{...j,coverLetter:'Updated letter'},actor))
    assert(heldDraft(again.jobs[0]))
    assert.equal(again.jobs[0].versions.length,3)
    const unexpected=()=>assert.fail('No write, dispatch, inspection or reservation')
    for(const d of [initial,reopened,approved,again]){
      const current=d.jobs[0]
      assert.deepEqual(current.versions[0],before.versions[0])
      assert.deepEqual(current.dispatch,before.dispatch)
      assert.equal(current.attemptIds,undefined)
      d.automatedSubmissionsPaused=false
      assert.throws(()=>requireClear(d,current))
      assert.equal(candidates(d).length,0)
      assert(!reviewRow(d,current,current.dispatch.email,complete).input)
      assert.throws(()=>checkSelection(d,[review.row]))
      await assert.rejects(sendInOrder({data:d,revision:10},[review.row],unexpected,unexpected))
      const forged={id:j.id,version:current.versions.length,destination:j.url,revision:10,email:j.dispatch.email,
        intent:'apply-now',approval:'approve-and-apply',screen:review.row.preview.screen}
      await assert.rejects(singleApproval(current,forged))
      assert.throws(()=>reserve(d,forged,actor))
      assert.throws(()=>reserve(d,{...forged,approval:undefined},actor))
      const result=await deliverSingle({held:false,candidate:()=>true,account:async()=>actor,
        read:async()=>({data:d,revision:10}),log:{pin:unexpected}}, {...forged,scope:'single',reviewDigest:'a'.repeat(64)},
        actor,unexpected,{canSend:()=>true},'fixture',unexpected)
      assert.equal(result.status,409)
    }
  })
}
test('held review rejects incomplete forms, changed postings, unrelated actors, stale history and duplicate records',()=>{
  const d=reassessed(),j=d.jobs[0]
  for(const delta of [{reason:'closed'},{reason:'changed'},{reason:'consent'},{preview:true},{reviewOnly:true},
    {blocked:'Review terms'},{letter:undefined},{liveTitle:'Moved'},{answers:[]},{at:0},
    {questions:questions.with(1,{...questions[1],personal:true})}]){
    assert(!previewDraft(d,j,j,{...check,...delta},actor).row)
  }
  assert(!previewDraft(d,j,j,check,'other@example.invalid').row)
  assert(!previewDraft(d,j,{...j,url:j.url+'0'},check,actor).row)
  for(const patch of [{status:'Closed'},{externalSubmission:{}},{attemptIds:['x']},
    {dispatch:{...j.dispatch,url:j.url+'0'}},{dispatch:{...j.dispatch,state:'running'}},
    {dispatch:{...j.dispatch,state:'uncertain'}},{dispatch:{...j.dispatch,id:''}}]){
    assert(!heldDraft({...j,...patch}))
  }
  const r=previewDraft(d,j,j,check,actor)
  assert(r.row,r.issue)
  assert.throws(()=>requireDraftReview(d,j,{...r.draft,resume:'Changed'},check,actor,r))
  invalidateHistory(d)
  assert.throws(()=>requireDraftReview(d,j,r.draft,check,actor,r))
  assert(!previewDraft(d,j,j,check,actor).row)
  bindHistory(d,{owner:'one',session:'active',revision:1,complete:true,current:()=>true,count:1,
    rows:[{owner_id:'one',record_key:'h:1',revision:1,payload:JSON.stringify({url:j.url,applied:'2026-01-01'})}]})
  assert(!previewDraft(d,j,j,check,actor).row)
  fictional(d)
  d.jobs.push({...j,id:'second'})
  assert(!previewDraft(d,j,j,check,actor).row)
})

import {requireDraftInspection} from './draft-review.mjs'
import {inspectJob} from './check-form.mjs'

test('the draft check can read one current public form while delivery and private checks stay closed',async()=>{
  const d=reassessed(),j=d.jobs[0]
  let calls=0
  const inspect=async(target,meta)=>{
    calls++
    assert.deepEqual(target,{provider:'greenhouse',url:j.url})
    assert.deepEqual(meta,{company:j.company,title:j.title,reqId:j.reqId,hasLetter:true})
    return input
  }
  const read=async(data,record)=>{
    const version=record.versions.at(-1).number
    requireDraftInspection(data,record,actor,version)
    const result=await inspectJob({read:async()=>({data,revision:10})},{id:j.id,version,revision:10},null,inspect)
    requireDraftInspection(data,record,actor,version)
    assert.equal(result.status,200)
    assert.throws(()=>requireClear(data,record))
    assert.throws(()=>requireDraftInspection(data,record,actor,version,true))
    assert.throws(()=>requireDraftInspection(data,record,actor,version+1))
    assert.throws(()=>requireDraftInspection(data,record,'other@example.invalid',version))
  }
  await read(d,j)
  const saved=fictional(saveJob(d,{...j,answers:answerText(j,check)},actor))
  await read(saved,saved.jobs[0])
  assert.equal(calls,2)
  invalidateHistory(saved)
  assert.throws(()=>requireDraftInspection(saved,saved.jobs[0],actor,2))
  const other={...j,id:'other',url:j.url+'?source=fictional'}
  d.jobs.push(other)
  assert.throws(()=>requireDraftInspection(d,j,actor,1))
})

import {canOpenPacket} from './approved-answers.mjs'
test('reopen a fresh zero-question packet without manufacturing a confirmation',()=>{
  const form={...input,questions:[],answers:[],confirmed:true,literalMultipart:true}
  const review=previewDraft(data,original,original,form,actor)
  assert.ok(review.row,review.issue)
  const next=fictional(JSON.parse(JSON.stringify(bindReview(saveJob(data,review.draft,actor,'approve'),original.id,review))))
  const job=next.jobs[0]
  const reopen=changes=>reviewRow(next,job,'alex@example.invalid',prepareSaved(job,{...form,confirmed:false,...changes}))
  const manual=reopen({literalMultipart:false,twoStepReady:false})
  assert.equal(canOpenPacket(manual),true)
  assert.equal(manual.check.confirmed,false)
  const row=reopen({})
  assert.ok(row.input,row.issue)
  assert.equal(row.check.confirmed,false)
  assert.equal(canOpenPacket(row),true)
  assert.equal(row.check.confirmed,false)
  assert.deepEqual(row.input.screen.answers,[])
  for(const change of [{at:0},{digest:'c'.repeat(64)},{letter:true},{blocked:'Verification required'},
      {questions},{questions:null},{reason:'expired'}])assert.equal(canOpenPacket(reopen(change)),false)
  const other=previewDraft(data,original,original,check,actor)
  const approved=fictional(bindReview(saveJob(data,other.draft,actor,'approve'),original.id,other))
  const j=approved.jobs[0],fresh=prepareSaved(j,input)
  assert.equal(canOpenPacket(reviewRow(approved,j,'alex@example.invalid',fresh)),false)
  assert.equal(canOpenPacket(reviewRow(approved,j,'alex@example.invalid',{...fresh,confirmed:true})),true)
  assert.ok(!job.dispatch&&!j.dispatch)
})
