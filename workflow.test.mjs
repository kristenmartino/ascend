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
