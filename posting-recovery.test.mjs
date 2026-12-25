import test from 'node:test'
import assert from 'node:assert/strict'
import {previewPostings,recoverPostings,recoveryRows} from './posting-recovery.mjs'

const job=i=>({id:'id'+i,title:'Analyst '+i,company:'Example',status:'Preparing',description:'Source summary only',
  url:'https://job-boards.greenhouse.io/example/jobs/'+i+'?utm_source=test',resume:'custom',coverLetter:'draft',answers:'review',
  versions:[{number:1,resume:'custom'}]})
const result=url=>({url,title:'Analyst '+url.split('/').pop(),company:'Example',description:'Analytics and reporting. '.repeat(32),checkedAt:new Date().toISOString()})
const mock=async url=>result(url)
const preview=(data,reader=mock,controller=new AbortController())=>previewPostings(data,data.jobs.map(j=>j.id),reader,controller.signal)

test('posting recovery previews without writing, limits concurrency and saves only selected descriptions',async()=>{
  const data={jobs:[1,2,3,4,5].map(job),other:'unchanged'}
  const original=structuredClone(data)
  let running=0,max=0
  const previews=await preview(data,async(url,signal)=>{
    running++
    max=Math.max(max,running)
    await new Promise(r=>setTimeout(r,1))
    running--
    assert(!signal.aborted&&!url.includes('?'))
    return result(url)
  })
  assert.equal(max,3)
  assert.deepEqual(data,original)
  const next=recoverPostings(data,previews,['id2'],'Editor')
  assert.equal(next.jobs[0],data.jobs[0])
  assert.equal(next.jobs[1].sourceSummary,job(2).description)
  assert.equal(next.jobs[1].descriptionKind,'full')
  for(const key of ['resume','coverLetter','versions','answers','status'])assert.equal(next.jobs[1][key],data.jobs[1][key])
  assert.equal(next.other,'unchanged')
  assert.deepEqual(data,original)
  assert.throws(()=>recoverPostings(structuredClone(data),previews,['id2'],'Editor'))
})

test('protected roles, duplicate links, unsupported sources and review flags cannot be fetched',async()=>{
  const data={jobs:[{status:'Approved'},{status:'Closed'},{submittedAt:'yesterday'},{dispatch:{state:'running'}},
    {dispatch:{state:'uncertain'}},{historyDuplicate:true},{priorFlag:'possible'},{versions:[{approvedAt:'yesterday'}]},
    {postingInfo:{kind:'edited'}},{postingInfo:{kind:'pasted'}},{url:'https://example.invalid/job'},
    {description:'Complete',descriptionKind:'full'}].map((patch,i)=>({...job(i+1),...patch}))}
  data.jobs.push(job(99),{...job(99),id:'another',url:job(99).url.split('?')[0]})
  assert(!recoveryRows(data).some(r=>!r.issue))
  let reads=0
  for(const j of data.jobs)await assert.rejects(previewPostings(data,[j.id],()=>reads++,new AbortController().signal))
  assert.equal(reads,0)
  await assert.rejects(preview({jobs:Array.from({length:21},(_,i)=>job(i+1))}))
})

test('bad responses stay isolated from verified rows and contain no raw errors',async()=>{
  const patches=[{company:'Other'},{title:'Wrong'},{url:'https://example.invalid'},{description:'Short'},
    {validThrough:'2020-01-01'},{description:'Source summary '.repeat(60)},{reqId:'other'},{checkedAt:'invalid'},null,{}]
  const data={jobs:patches.map((_,i)=>({...job(i+1),reqId:String(i+1)}))}
  const rows=await preview(data,async url=>{
    const patch=patches[Number(url.split('/').pop())-1]
    if(!patch)throw Error('private')
    return {...result(url),...patch}
  })
  assert.equal(rows.filter(r=>r.result).length,1)
  assert(!JSON.stringify(rows).includes('private'))
  assert.throws(()=>recoverPostings(data,rows,['id1','id10'],'Editor'))
  assert.equal(recoverPostings(data,rows,['id10'],'Editor').jobs[9].descriptionKind,'full')
})
test('cancellation discards incomplete previews',async()=>{
  const ctrl=new AbortController()
  await assert.rejects(preview({jobs:[job(1)]},async url=>{ctrl.abort();return result(url)},ctrl),{name:'AbortError'})
})
