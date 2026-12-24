import {fictional} from './history/fictional.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {collectLinks,queueLinks,orderedCandidates,updateCriteria,linkLimit} from './job-links.mjs'
import {workspace,weekCount,scoreJob,validateSave} from './workflow.mjs'
import {candidates,prepareDay} from './daily.mjs'
import {sampleProfile} from './sample-data.mjs'

const url=n=>'https://job-boards.greenhouse.io/example/jobs/'+n
const actor='helper@example.org'
const data=workspace({jobs:[{id:'other',company:'Elsewhere',title:'Planner',sourceScore:45,status:'Saved',priority:'P1'}],
  dailyBatch:{ids:['other']},automatedSubmissionsPaused:true})
const posting=(n,extra={})=>({company:'Fiction '+n,title:'BI Developer',url:url(n),checkedAt:'2026-11-02',
  description:'Develop Power BI reports and dashboards. Use SQL, Python and Excel to check sales totals and inventory. '.repeat(6),
  location:'US Remote',...extra})
const readPosting=async link=>posting(link.split('/').pop())
const intake=async (text,opts={})=>{
  const current=opts.data||data
  return queueLinks(current,await collectLinks(text,{data:current,readPosting,...opts}),actor)
}

test('one link joins the shared preparation pool and existing work is preserved',async()=>{
  const {next,rows}=await intake(url(1)+'?src=private#token')
  validateSave(data,next)
  const [job,old]=next.jobs
  assert.equal(job.status,'Saved')
  assert.equal(job.url,url(1))
  assert.equal(job.descriptionKind,'full')
  assert.equal(job.updatedBy,actor)
  assert.deepEqual(job.versions,[])
  assert.equal(weekCount(next.jobs),0)
  assert.equal(next.automatedSubmissionsPaused,true)
  assert.equal(next.dailyBatch,data.dailyBatch)
  assert.equal(old,data.jobs[0])
  assert.equal(rows[0].rank,1)
  assert.equal(rows[0].total,2)
  assert.equal(rows[0].score,scoreJob(job,next.weights).score)
  const pool=candidates(next)
  assert.equal(orderedCandidates(pool,false)[0].job.id,'other')
  assert.equal(orderedCandidates(pool,true)[0].job.id,job.id)
  assert.equal(pool[0].job.id,'other')
  const drafted=await prepareDay(fictional(next),[job.id],sampleProfile,'candidate@example.org')
  assert.equal(drafted.dailyBatch.created,1)
  assert.equal(drafted.jobs[0].status,'Preparing')
  assert(!drafted.jobs[0].dispatch)
  const again=await intake(url(1),{data:drafted})
  assert.equal(again.next,null)
  assert.equal(again.rows[0].kind,'duplicate')
})
test('mixed batch saves only verified roles, in one update, ranked against the entire pool',async()=>{
  const reads=[]
  const {next,rows}=await intake([url(2),url(3),url(4),url(5),url(6),url(3)+'?gh_src=x','file:///a','https://other.example/job/2'].join('\n'),{
    readPosting:async link=>{
      reads.push(link)
      if(link===url(4))throw Error('source unavailable')
      if(link===url(5))return posting(5,{validThrough:'2000-01-01'})
      if(link===url(6))return posting(99)
      return link===url(2)?posting(2,{title:'Baker',description:'Mix flour and yeast. '.repeat(30),location:'Denver, CO'}):posting(3,{status:'Applied',answers:'sensitive',resume:'sensitive',dispatch:{state:'confirmed'}})
    }})
  assert.equal(reads.length,5)
  assert.equal(next.jobs.length,3)
  assert.equal(rows[0].url,url(3))
  assert.equal(rows[1].rank,3)
  assert.deepEqual(rows.map(r=>r.kind),['added','added','fallback','fallback','fallback','duplicate','invalid','fallback'])
  assert.doesNotMatch(JSON.stringify(next),/sensitive|confirmed|gh_src/)
})
test('private history, expired and submitted URLs, requisitions and similar titles do not get new drafts',async()=>{
  const history=[{company:'Other',title:'Staff',url:'https://www.linkedin.com/jobs/view/234',notes:'private marker'},
    {company:'Fiction 1',title:'Sr. BI Developer',reqId:'prior'}, {company:'Fiction 2',title:'BI Developer'}]
  const existing=workspace({jobs:[{id:'applied',status:'Applied',url:'https://boards.greenhouse.io/example/jobs/55',company:'Example',title:'Role'},
    {id:'old',status:'Closed',url:'https://builtin.com/job/previous-title/88',company:'Fictional',title:'Analyst'}]})
  const {next,rows}=await intake([url(55),url(1),url(2),'https://linkedin.com/jobs/search/?currentJobId=234',
    'https://www.linkedin.com/jobs/view/role-234','https://builtin.com/job/new-title/88',url(3)].join(' '),
    {data:existing,history,readPosting:async link=>link===url(1)?posting(1,{reqId:'prior'}):readPosting(link)})
  assert.equal(next.jobs.length,3)
  assert.equal(rows.filter(r=>r.kind==='duplicate').length,5)
  assert.equal(rows.filter(r=>r.kind==='possible').length,1)
  assert.doesNotMatch(JSON.stringify(next),/private marker|linkedin|Fiction 2/)
})
test('fallback text is validated and ranked with the same criteria and no outbound request',async()=>{
  const link='https://careers.example.org/jobs?jobNumber=100&token=private#noise'
  const manual=posting(7)
  let calls=0
  const mock=async()=>{calls++}
  const {next,rows}=await intake(link,{readPosting:mock,manual})
  assert.equal(next.jobs[0].postingInfo.kind,'pasted')
  assert.equal(next.jobs[0].url,'https://careers.example.org/jobs?jobNumber=100')
  assert.equal(rows[0].kind,'added')
  assert.equal((await intake(link,{manual,data:next})).next,null)
  await assert.rejects(intake(link,{manual:{...manual,description:'Too short.'}}),/complete posting/)
  const a='https://careers.example.org/openings#/jobs/'
  const result=await intake([a+1,a+2,link,link.replace('100','101'),'https://user:pass@site.example.org/jobs/9'].join(' '),{readPosting:mock})
  assert.deepEqual(result.rows.map(r=>r.kind),['fallback','fallback','fallback','fallback','invalid'])
  assert.equal(calls,0)
})
test('same job in one batch is held regardless of retrieval order',async()=>{
  const {rows,next}=await intake(url(1)+', '+url(2),{readPosting:async link=>{
    if(link===url(1))await new Promise(resolve=>setTimeout(resolve,15))
    return posting(1,{url:link})
  }})
  assert.deepEqual(rows.map(r=>r.kind),['added','possible'])
  assert.equal(next.jobs[0].url,url(1))
})
test('no partial commit after cancellation or an oversized request',async()=>{
  let active=0,peak=0
  const many=Array.from({length:linkLimit},(_,i)=>url(i)).join('\n')
  await assert.rejects(intake(many+' '+url(90)),/at a time/)
  await assert.rejects(intake(' '),/Enter/)
  const controller=new AbortController()
  await assert.rejects(intake(many,{signal:controller.signal,readPosting:async link=>{
    active++
    peak=Math.max(active,peak)
    await new Promise(resolve=>setTimeout(resolve,5))
    controller.abort()
    active--
    return readPosting(link)
  }}),{name:'AbortError'})
  assert.equal(peak,3)
  assert.equal(data.jobs.length,1)
})
test('shared preferences re-score waiting roles only, manual overrides and prepared versions survive',async()=>{
  const {next}=await intake(url(10))
  const j=next.jobs[0],manual={...j,id:'fixed',autoFit:null},prepared={...j,id:'draft',status:'Preparing'},closed={...j,id:'archived',status:'Closed'}
  const changed=updateCriteria({...next,jobs:[j,manual,prepared,closed]},{skills:'Carpentry',titles:'Painter'})
  assert.ok(scoreJob(changed.jobs[0]).score<scoreJob(j).score)
  assert.deepEqual(changed.jobs.slice(1),[manual,prepared,closed])
  assert.equal(changed.automatedSubmissionsPaused,true)
})
