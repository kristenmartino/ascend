import test from 'node:test'
import assert from 'node:assert/strict'
import { workspace,blankJob,matchJob,previewImport,importSelected,saveJob,validateSave,scoreJob,safeUrl,weekCount,today } from './workflow.mjs'

const a='one@example.org', b='two@example.org'
const role=()=>({...blankJob(),company:'North Studio',title:'BI Developer',url:'https://example.org/jobs/ab12',reqId:'ab12'})
const edit=(state,patch,action='save',actor=a)=>saveJob(state,{...state.jobs[0],...patch},actor,action)
const historical=()=>Array.from({length:1385},(_,i)=>({
  id:'job-'+i,company:'Local '+i,title:'Analyst',source:'Archive',appliedOn:'2026-10-02',
  status:i<12?'Interview':i<67?'Closed':'Applied',unrated:true,ratings:blankJob().ratings,notes:'Entry '+i
}))

test('protects imported rows, unknown properties and historical dates',()=>{
  const jobs=historical()
  const data=workspace({jobs,custom:'retain me'})
  const updated=edit(data,{followUp:'2027-01-01'})
  assert.equal(updated.custom,'retain me')
  assert.deepEqual(updated.jobs.slice(1),jobs.slice(1))
  assert.equal(updated.jobs[0].appliedOn,jobs[0].appliedOn)
  assert.equal(updated.jobs[0].status,'Interview')
  assert.equal(scoreJob(updated.jobs[0],data.weights).score,null)
  assert.throws(()=>validateSave(data,{...updated,jobs:jobs.slice(2)}),/missing/)
  assert.throws(()=>workspace({jobs:[jobs[1],jobs[1]]}),/verify/)
  validateSave(data,updated)
})
test('only the unchanged, approved application can be recorded once',()=>{
  const saved=saveJob(workspace(),role(),a)
  assert.throws(()=>edit(saved,{},'approve'),/Add a/)
  assert.throws(()=>edit(saved,{status:'Applied',appliedOn:today()}),/Approve/)
  const draft=edit(saved,{resume:'One',answers:'Example'})
  assert.equal(draft.jobs[0].status,'Preparing')
  assert.throws(()=>edit(draft,{appliedOn:today()},'submit'),/approve/)
  const approved=edit(draft,{},'approve',b)
  assert.equal(approved.jobs[0].versions[0].approvedBy,b)
  assert.equal(approved.jobs[0].versions[0].by,a)
  assert.equal(draft.jobs[0].versions[0].approvedBy,undefined)
  assert.equal(weekCount(approved.jobs),0)
  for (const field of ['company','title','reqId','url','coverLetter','resume','answers']) {
    const change={[field]:field==='url'?'https://example.com/open':'Different'}
    assert.throws(()=>edit(approved,{...change,appliedOn:today()},'submit'),/approve/)
    const edited=edit(approved,change)
    assert.equal(edited.jobs[0].status,'Preparing')
    assert.equal(edited.jobs[0].versions.length,2)
    assert.equal(edited.jobs[0].versions[1].approvedAt,undefined)
  }
  const notesOnly=edit(approved,{notes:'Follow up'})
  assert.equal(notesOnly.jobs[0].status,'Approved')
  assert.throws(()=>edit(notesOnly,{appliedOn:'2999-12-20'},'submit'))
  const submitted=edit(notesOnly,{appliedOn:today()},'submit')
  assert.equal(submitted.jobs[0].versions[0].submittedBy,a)
  assert.equal(weekCount(submitted.jobs),1)
  assert.throws(()=>edit(submitted,{},'submit'))
  assert.throws(()=>edit(submitted,{resume:'Changed'}),/locked/)
  assert.throws(()=>edit(submitted,{status:'Saved'}))
  assert.equal(weekCount(edit(submitted,{status:'Closed'}).jobs),1)
})
test('allows reapproval after closing and reopening, preserving previous approval',()=>{
  const approved=saveJob(workspace(),{...role(),resume:'One'},a,'approve')
  const closed=edit(approved,{status:'Closed'})
  const reapproved=edit(closed,{status:'Preparing'},'approve',b)
  assert.deepEqual(reapproved.jobs[0].versions.map(v=>v.approvedBy),[a,b])
})
test('Eastern dates use Monday boundaries and exclude future or missing dates',()=>{
  assert.equal(today(new Date('2026-12-14T04:59:59Z')),'2026-12-13')
  assert.equal(today(new Date('2026-12-14T05:00:00Z')),'2026-12-14')
  assert.equal(today(new Date('2026-07-06T04:00:00Z')),'2026-07-06')
  const jobs=['2026-12-13','2026-12-14','2026-12-19','2026-12-20','2026-12-21',''].map(appliedOn=>({status:'Applied',appliedOn}))
  assert.equal(weekCount(jobs,'2026-12-19'),2)
  assert.equal(weekCount(jobs,'2026-12-20'),3)
  assert.equal(weekCount(jobs,'2026-12-21'),1)
})
test('deduplicates within and across files by normalized posting, requisition and source ID',()=>{
  const data=workspace({jobs:historical()})
  const list=[role(),{...role(),reqId:'',url:role().url+'/?utm_source=abc&source=job'}, {...role(),url:'',reqId:'AB12'}, {...role(),reqId:'abc',url:'',company:'North Studio LLC'}, {title:'Analyst',company:'Local 5'}]
  const result=previewImport(JSON.stringify(list),data.jobs)
  assert.deepEqual(result.map(row=>row.kind),['new','duplicate','duplicate','possible','possible'])
  const next=importSelected(data,[result[0].job,result[4].job],a)
  assert.equal(next.jobs.length,1387)
  assert.equal(data.jobs.length,1385)
  assert.deepEqual(next.jobs.slice(2),data.jobs)
  assert.equal(previewImport(JSON.stringify(list),next.jobs)[4].kind,'duplicate')
  assert.throws(()=>importSelected(next,[result[0].job],b),/Already/)
  assert.equal(matchJob({company:'North Studio',title:'Engineer',reqId:'other',url:'https://example.org/jobs?job=2'},next.jobs).kind,'new')
})
test('reads sourcing fields, ignores forged history, separates source score and fit',()=>{
  const row={employer:'Team',job_title:'Developer',opportunity_id:'X1',search_track:'A',overall_score:88,
    compensation:{low:55,high:70,period:'hour'},job_description_summary:'Work',missing_qualifications_or_evidence:['Review'],required_qualifications:['DAX','SQL'],source:'Research',status:'Approved',versions:[{}],appliedOn:today(),approvedBy:'someone'}
  const [preview]=previewImport(JSON.stringify({opportunities:[row]}),[])
  const job=preview.job
  assert.equal(job.track,'A')
  assert.equal(job.status,'Saved')
  assert.equal(job.pay,'$55–$70 / hour')
  assert.equal(job.appliedOn,'')
  assert.deepEqual(job.versions,[])
  assert.match(job.description,/Work/)
  assert.match(job.description,/DAX\nSQL/)
  assert.equal(job.gaps,'Review')
  assert.equal(scoreJob(job).score,88)
  assert.equal(scoreJob({...job,unrated:false}).score,50)
  assert.equal(matchJob({...job,title:'Edited'},[job]).kind,'duplicate')
  const statuses=['same_requisition_history_hit','possible_repost_or_duplicate','no_match_in_accessible_history']
  assert.deepEqual(statuses.map(prior_application_status=>previewImport(JSON.stringify({...row,prior_application_status}),[])[0].kind),['duplicate','possible','new'])
})
test('parses CSV with quoted commas, multiline text, missing columns, invalid links',()=>{
  const sample='\ufeffEmployer,Job title,Notes,URL\r\n"Blue, Inc",Analyst,"Hi ""there""\nnext",https://example.org/a\r\nTeam,Dev,,javascript:ignored\r\nWrong,Columns\r\n'
  const rows=previewImport(sample,[])
  assert.equal(rows[0].job.notes,'Hi "there"\nnext')
  assert.equal(rows[0].job.company,'Blue, Inc')
  assert.deepEqual(rows.map(r=>r.kind),['new','invalid','invalid'])
  for (const u of ['javascript:alert(0)','data:text/plain,hello','//example.org','https://user:pass@example.org']) assert.equal(safeUrl(u),'')
  assert.throws(()=>previewImport('[]',[]))
  assert.throws(()=>previewImport('{"roles":',[]))
  assert.throws(()=>previewImport('company,title\n"Bad,Role',[]))
  assert.throws(()=>previewImport('title,title\nA,B',[]))
})

test('draft import creates one unapproved version, alongside regular discoveries',()=>{
  const s=workspace({jobs:historical()})
  const raw=JSON.stringify([{employer:'One',job_title:'Analyst',posting_id:'abc',
    status:'Applied',submittedAt:'2026-12-12',approvedBy:b,versions:[{number:10,approvedBy:b}],
    application_draft:{resume:'R\nRésumé',cover_letter:'Letter',answers:'A',approvedBy:b,by:b}},
    {company:'Two',title:'Analyst',resume:'old unrelated data'}])
  const rows=previewImport(raw,s.jobs)
  assert.deepEqual(rows.map(r=>r.kind),['new','new'])
  const state=importSelected(s,rows.map(r=>r.job),a)
  const [job,lead]=state.jobs
  assert.equal(job.status,'Preparing')
  assert.equal(lead.status,'Saved')
  assert.deepEqual(lead.versions,[])
  assert.equal(lead.resume,'')
  assert.equal(job.versions.length,1)
  const [v]=job.versions
  assert.deepEqual([v.number,v.by,v.resume,v.coverLetter,v.answers],[1,a,'R\nRésumé','Letter','A'])
  assert.equal(v.approvedBy,undefined)
  assert.equal(job.submittedAt,undefined)
  assert.equal(job.appliedOn,'')
  assert.throws(()=>edit(state,{appliedOn:today()},'submit'),/approve/)
  const approved=edit(state,{},'approve',b)
  assert.equal(approved.jobs[0].versions[0].approvedBy,b)
  assert.equal(approved.jobs[0].versions.length,1)
  assert.equal(edit(approved,{resume:'revise'}).jobs[0].status,'Preparing')
  assert.deepEqual(previewImport(raw,state.jobs).map(r=>r.kind),['duplicate','duplicate'])
  assert.deepEqual(state.jobs.slice(2),s.jobs)
  validateSave(s,state)
})
test('malformed drafts never silently become empty leads',()=>{
  for(const application_draft of [null,[],{},'content',{resume:[]},{answers:'  '},{cover_letter:'x'.repeat(100001)}]){
    const [row]=previewImport(JSON.stringify([{company:'A',title:'B',application_draft}]),[])
    assert.equal(row.kind,'invalid')
  }
})

test('external record counts once without claiming a reviewed version was sent',async()=>{
  const {candidates,reviewRow}=await import('./daily.mjs')
  const {joinCareer}=await import('./career.mjs')
  const {archiveRows,findSubmissions}=await import('./archive.mjs')
  const day=today()
  const saved=saveJob(workspace(),role(),a)
  const record=(data,patch={},by='Helper',responses='')=>saveJob(data,{...data.jobs[0],appliedOn:day,...patch},b,'recordExternal',responses,by)
  const next=record(saved),job=next.jobs[0]
  assert.equal(job.status,'Applied')
  assert.equal(job.appliedOn,day)
  assert.equal(job.submittedBy,b)
  assert.equal(job.externalSubmission.appliedBy,'Helper')
  assert.equal(job.externalSubmission.recordedBy,b)
  assert.equal(job.externalSubmission.recordedAt,job.submittedAt)
  assert.deepEqual(job.versions,[])
  assert.equal(weekCount(next.jobs,day),1)
  assert.equal(candidates(next).length,0)
  assert.match(reviewRow(next,job,a).issue,/Already submitted/)
  assert.equal(weekCount(saved.jobs,day),0)
  assert.throws(()=>record(next),/already submitted/)
  assert.throws(()=>edit(next,{appliedOn:'2026-01-01'}),/locked/)
  assert.throws(()=>edit(next,{resume:'Changed'}),/locked/)
  assert.throws(()=>edit(next,{status:'Saved'}),/already submitted/)
  const followed=edit(next,{status:'Interview',notes:'Follow up',externalSubmission:{appliedBy:'Forged'}})
  assert.deepEqual(followed.jobs[0].externalSubmission,job.externalSubmission)
  assert.equal(followed.jobs[0].status,'Interview')
  assert.equal(weekCount(followed.jobs,day),1)
  const rows=archiveRows(joinCareer([],next.jobs,next.weights,day))
  assert.equal(rows.length,1)
  assert.equal(rows[0].availability,'Unavailable')
  assert.equal(rows[0].docs.length,0)
  assert.match(rows[0].evidence,/Applied by Helper/)
  assert.equal(rows[0].version,undefined)
  assert.equal(findSubmissions(rows,'Helper').length,1)

  const approved=edit(edit(saved,{resume:'Unsent draft'}),{},'approve')
  const outside=record(approved,{},'Candidate','Actually submitted answer')
  assert.deepEqual(outside.jobs[0].versions,approved.jobs[0].versions)
  assert(!outside.jobs[0].versions.some(v=>v.submittedAt))
  const [archive]=archiveRows(joinCareer([],outside.jobs,outside.weights,day))
  assert.equal(archive.availability,'Recorded')
  assert.equal(archive.reported,'Actually submitted answer')
  const exact='  Question?\nAnswer.\n  Second line.\n'
  assert.equal(record(approved,{},'Helper',exact).jobs[0].externalSubmission.reportedResponses,exact)
  assert.equal(archive.docs.length,0)
  assert.equal(archive.version,undefined)
  assert.equal(findSubmissions([archive],'Unsent draft').length,0)
  const privateNotes=[{key:'n:reported:a:'+outside.jobs[0].id,data:{text:'Separate private copy'}}]
  const [withPrivate]=archiveRows(joinCareer(privateNotes,outside.jobs,outside.weights,day))
  assert.match(withPrivate.reported,/Actually submitted answer/)
  assert.match(withPrivate.reported,/Separate private copy/)
  assert.equal(edit(outside,{notes:'New note'}).jobs[0].notes,'New note')
})

test('external recording validates date, submitter and identity and never bypasses a delivery hold',()=>{
  const day=today(),saved=saveJob(workspace(),role(),a)
  const draft={...saved.jobs[0],appliedOn:day}
  const record=(data,job=draft,by='Candidate',responses='')=>saveJob(data,job,b,'recordExternal',responses,by)
  for(const bad of ['', '2026-02-30','2999-01-01'])
    assert.throws(()=>record(saved,{...draft,appliedOn:bad}),/actual application date/)
  for(const who of ['', '   ', '\nName','x'.repeat(201),null])
    assert.throws(()=>record(saved,draft,who),/actually submitted/)
  assert.throws(()=>record(saved,draft,'Candidate','x'.repeat(30001)),/submitted answers/)
  assert.throws(()=>record(saved,{...draft,resume:'Unreviewed draft'}),/Save role or draft changes/)
  for(const state of ['running','uncertain','confirmed']){
    const held={...saved,jobs:[{...saved.jobs[0],dispatch:{state,at:'2020-01-01'}}]}
    assert.throws(()=>record(held,{...held.jobs[0],appliedOn:day}),/check/i)
  }
  const created=record(workspace(),{...role(),appliedOn:day})
  assert.equal(created.jobs.length,1)
  assert.equal(created.jobs[0].status,'Applied')
  assert.throws(()=>record(created,{...role(),appliedOn:day}),/already in your pipeline/)
  const forged=saveJob(workspace(),{...role(),externalSubmission:{appliedBy:'Forged'}},a)
  assert.equal(forged.jobs[0].externalSubmission,undefined)
})

test('linked external submissions keep both private copies and shared attribution without counting twice',async()=>{
  const {joinCareer,insights}=await import('./career.mjs')
  const {archiveRows,findSubmissions}=await import('./archive.mjs')
  const day=today(),result=saveJob(workspace(),{...role(),source:'Example',appliedOn:day},b,'recordExternal','Original response','Helper')
  const [job]=result.jobs
  const privateRecords=[
    {key:'h:prior',data:{source:job.source,recordId:job.id,applied:day,company:job.company,title:job.title,portal:'Submitted',responseText:'Export evidence'}},
    {key:'n:reported:h:prior',data:{text:'History copy'}},
    {key:'n:reported:a:'+job.id,data:{text:'Tracker copy'}}
  ]
  const hub=joinCareer(privateRecords,result.jobs,result.weights,day)
  const rows=archiveRows(hub)
  assert.equal(rows.length,1)
  assert.equal(insights(hub.roles,[]).submitted,1)
  assert.equal(weekCount(result.jobs,day),1)
  assert.equal(rows[0].answers,'')
  assert.equal(rows[0].historyKey,'h:prior')
  assert.match(rows[0].evidence,/Applied by Helper/)
  for(const term of ['Original response','History copy','Tracker copy','Helper',b])
    assert.equal(findSubmissions(rows,term,'Recorded').length,1,term)
  assert.equal(findSubmissions(rows,'Export evidence','Recovered').length,1)
  const [shared]=archiveRows(joinCareer([],result.jobs,result.weights,day))
  assert.equal(shared.reported,'Original response')
  assert.equal(shared.recorded,'')
})
