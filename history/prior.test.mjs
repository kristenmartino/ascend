import test from 'node:test'
import assert from 'node:assert/strict'
import {workspace,matchJob,saveJob} from '../workflow.mjs'
import {sampleProfile} from '../sample-data.mjs'
import {prepareDay,candidates,reviewRow,checkSelection,sendInOrder} from '../daily.mjs'
import {historyItems,bindHistory,priorIssue,requireClear,readHistory,invalidateHistory,
  unavailable,possible,duplicate,historyRemaining,requireDistinct} from '../history-check.mjs'

const owner='fiction-owner',actor='editor@example.org',email='alex@example.org'
const profile={...sampleProfile,contact:'ALEX TAYLOR\nOrlando, FL | 202-555-0100 | '+email+'\nexample.org'}
const role=i=>({id:'job'+i,company:'Example '+i,title:'BI Developer',sourceScore:98-i,
  status:'Saved',priority:'P1',url:'https://job-boards.greenhouse.io/example'+i+'/jobs/'+(12345+i),
  descriptionKind:'full',description:'Build Power BI dashboards and data models. Reconcile returns with SQL and communicate discrepancies to leaders. '.repeat(6)})
const first=role(1),second=role(2),raw=(jobs=[first,second])=>workspace({jobs:structuredClone(jobs)})
const archive=(details={},i=1)=>({owner_id:owner,record_key:'h:private'+i,revision:1,
  payload:JSON.stringify({company:'Other firm',title:'Other role',portal:'Applied',applied:'2025-01-01',...details})})
const view=(data,rows=[],more={})=>bindHistory(data,{owner,session:'login',revision:10,complete:true,current:()=>true,
  count:rows.length,rows,...more})
const proof=()=>({screen:true,questions:[],at:Date.now(),digest:'b'.repeat(64),answers:[],letter:true})
async function prepared(more={}){
  let data=await prepareDay(view(raw(),[],more),[first.id,second.id],profile,actor)
  for(const job of data.jobs)data=saveJob(data,job,actor,'approve')
  view(data,[],more)
  const rows=data.jobs.map(j=>{
    const check=proof()
    const v=j.versions.at(-1)
    v.reviewedForm={jobId:j.id,version:v.number,answers:[],digest:check.digest,letter:true}
    const row=reviewRow(data,j,email,check)
    assert.ok(row.input,row.issue)
    return row
  })
  return {snap:{actor,data,revision:10},rows}
}

test('unbound, forged, wrong owner, mixed, truncated, duplicated and malformed reads stop',()=>{
  const d=raw(),h=archive()
  assert.equal(priorIssue(d,first),unavailable)
  for(const edits of [{complete:false},{rows:[h],count:0},{rows:[h,h],count:2},{owner:''},
    {rows:[{...h,owner_id:'peer'}]},{rows:[archive({owner:'peer'})]},{rows:[{...h,record_key:'v:private'}]},
    {rows:[{...h,revision:0}]},{rows:[{...h,payload:'oops'}]},{rows:[archive({title:[]})]},
    {rows:undefined,items:[]},{rows:undefined,items:historyItems('peer',[],0),count:0}]){
    assert.throws(()=>view(d,[h],edits),/unavailable/)
    assert.equal(priorIssue(d,first),unavailable)
  }
})
const page=(rows,range)=>new Response(JSON.stringify(rows),{headers:{'Content-Range':range}})
test('authenticated exact owner paging, deduplicated original keys and explicit empty archive',async()=>{
  const fetchPages=responses=>readHistory('https://example.invalid','public','Bearer fictional',owner,(url,opts)=>{
    const p=new URL(url).searchParams
    assert.equal(p.get('owner_id'),'eq.'+owner)
    assert.equal(p.get('record_key'),'like.h:*')
    assert.equal(opts.headers.Prefer,'count=exact')
    assert.equal(opts.cache,'no-store')
    assert.equal(opts.redirect,'error')
    return responses.shift()
  })
  assert.equal((await fetchPages([page([],'*/0')])).length,0)
  const h=archive(),h2=archive({url:first.url},2)
  const items=await fetchPages([page([h],'0-0/2'),page([h2],'1-1/2')])
  assert.equal(priorIssue(view(raw(),[],{rows:undefined,items,count:2}),first),duplicate)
  for(const replies of [[page([],'*/1')],[page([h],'0-0/*')],[page([h],'1-1/2')],
    [page([h],'0-0/2'),page([h2],'1-1/3')],[page([h],'0-0/2'),page([h],'1-1/2')],
    [page([h],'0-0/2'),page([],'*/2')],[new Response('',{status:403})]]){
    await assert.rejects(fetchPages(replies),/unavailable/)
  }
})
test('aliases, cross-source uncertainty and title similarity veto, distinct requisitions remain eligible',()=>{
  for(const [job,other,issue] of [
    [first,{url:'https://boards.greenhouse.io/old/jobs/12346?gh_src=xyz'},duplicate],
    [{...first,url:'https://jobs.lever.co/fake/12345678-1234-4123-8123-123456789abc/apply'},
      {url:'https://jobs.lever.co/old/12345678-1234-4123-8123-123456789abc'},duplicate],
    [{...first,source:'boards',externalId:'s1'},{source:'boards',recordId:'s1'},duplicate],
    [{...first,source:'other',externalId:'s1'},{source:'boards',recordId:'s1'},possible],
    [first,{url:first.url,applied:''},possible],
    [first,{company:first.company+' LLC',title:first.title},possible],
    [{...first,reqId:'NEW'},{company:first.company,title:first.title,reqId:'OLD'},''],
    [{...first,reqId:'NEW'},{company:first.company,title:first.title,reqId:'OLD',url:first.url},duplicate],
    [first,{url:first.url,portal:'Draft',applied:''},'']
  ])assert.equal(priorIssue(view(raw([job]),[archive(other)]),job),issue)
  const old={...first,id:'old',reqId:'OLD',url:second.url,status:'Applied'}
  assert.equal(matchJob({...first,reqId:'NEW'},[old]).kind,'new')
  assert.equal(priorIssue(view(raw([first,old])),{...first,reqId:'NEW'}),'')
  assert.throws(()=>requireDistinct([first,{...second,url:'https://boards.greenhouse.io/alias/jobs/12346'}]))
  assert.throws(()=>requireDistinct([first,second],[first.url,first.url]))
})
test('prior original and uncertain dispatch survive relisting, across versions and current destinations',()=>{
  for(const record of [{dispatch:{state:'uncertain',url:first.url}},{versions:[{url:first.url,submittedAt:'2025-02-01'}]},
    {externalSubmission:{url:first.url}},{versions:[{dispatch:{state:'running',url:first.url}}]}]){
    const d=view(raw([first,{...second,...record}]))
    assert.ok(priorIssue(d,first))
    assert.ok(!candidates(d).some(r=>r.job.id===first.id))
  }
  assert.ok(priorIssue(view(raw(),[archive({url:second.url})]),first,{destination:second.url}))
})
test('only the current matching durable reservation can pass final history guard',()=>{
  const runId='existing',destination=first.url,dispatch={id:runId,state:'running',url:destination}
  const d=view(raw([{...first,dispatch,attemptIds:[runId]}]))
  const job=d.jobs[0],opts={runId,destination}
  requireClear(d,job,opts)
  for(const options of [undefined,{runId:'old',destination},{...opts,destination:second.url}])
    assert.throws(()=>requireClear(d,job,options))
  assert.throws(()=>requireClear(d,{...job},opts))
  for(const patch of [{attemptIds:[]},{attemptIds:['old',runId]},{attemptIds:['old']},
    {dispatch:{...dispatch,state:'uncertain'}},{versions:[{submittedAt:'2025-01-01'}]}]){
    const copy=view(raw([{...job,...patch}]))
    assert.throws(()=>requireClear(copy,copy.jobs[0],opts))
  }
  view(d,[archive({url:first.url})])
  assert.throws(()=>requireClear(d,job,opts))
})
test('no preparation, private fields or screen action on a match, incomplete read or revoked snapshot',async()=>{
  for(const data of [raw(),view(raw(),[archive({url:first.url,notes:'never-emit'})])]){
    let visited=0
    const row=reviewRow(data,data.jobs[0],email,proof())
    assert.equal(row.input,null)
    assert.equal(row.screen,false)
    assert.equal(row.target,null)
    assert.doesNotMatch(JSON.stringify({data,row}),/private1|never-emit|fiction-owner/)
    await assert.rejects(prepareDay(data,[first.id],profile,actor,{progress:()=>visited++}))
    assert.equal(visited,0)
  }
  const d=view(raw())
  await assert.rejects(prepareDay(d,[first.id],profile,actor,{progress:()=>invalidateHistory(d)}))
})
test('owner change, new login, withdrawn source and different evidence after review require new review',async()=>{
  const {snap,rows}=await prepared()
  assert.equal(checkSelection(snap.data,rows).length,2)
  assert.doesNotMatch(JSON.stringify(rows.map(x=>x.input)),/history|fiction-owner|login|record_key/)
  for(const changed of [view(structuredClone(snap.data),[],{session:'other'}),
    view(structuredClone(snap.data),[],{revision:11}),view(structuredClone(snap.data),[],{owner:'other'}),view(structuredClone(snap.data),[archive()])])
    assert.throws(()=>checkSelection(changed,rows))
  let sent=0
  await assert.rejects(sendInOrder(snap,rows,async()=>{sent++},null,{onStep:()=>invalidateHistory(snap.data)}))
  assert.equal(sent,0)
})
test('lease is withdrawn permanently even if its predicate later becomes true',()=>{
  let valid=true
  const data=view(raw(),[],{current:()=>valid})
  assert.ok(historyRemaining(data))
  valid=false
  assert.equal(historyRemaining(data),0)
  valid=true
  assert.equal(historyRemaining(data),0)
})
test('a changed owner archive after first response prevents the second batch request',async()=>{
  const {snap,rows}=await prepared()
  const calls=[]
  const send=async input=>{calls.push(input.id);return {status:200,reason:'confirmed'}}
  const refresh=async()=>{
    const data=structuredClone(snap.data)
    const input=rows[0].input
    Object.assign(data.jobs[0],{status:'Applied',dispatch:{reason:'confirmed',version:input.version,
      url:input.destination,email,by:actor,state:'confirmed'}})
    return {actor,revision:12,data:view(data,[archive({url:second.url})],{revision:12})}
  }
  await assert.rejects(sendInOrder(snap,rows,send,refresh),/unavailable/)
  assert.deepEqual(calls,[first.id])
})
