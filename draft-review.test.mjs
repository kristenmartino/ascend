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
