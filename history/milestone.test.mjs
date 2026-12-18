// History #30: a completed interview must survive a later Closed disposition.
// Fictional fixtures only. Run: node --test history/milestone.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {archive,report} from './report.mjs'

const filter={source:'',month:'',query:'',week:''}
const common={source:'RocketJob',title:'QA',company:'Nord Fiction'}
const job=(id,status,extra={})=>({...common,id,status,appliedOn:'2026-05-10',submittedAt:'2026-05-10T17:10:00Z',...extra})
const past=(n,id,extra={})=>({key:'h:'+n,revision:1,data:{...common,recordId:id,ref:'B'+n,portal:'Submitted',...extra}})
const state=(records,jobs,more={})=>({owner:'fiction',role:'candidate',records,jobs,revision:1,additions:[],...more})
const run=(s,f=filter)=>{const hub=archive(s);return {hub,r:report(hub,f)}}

test('completed interview survives Applied, Closed and Interview tracker states as one linked attempt',()=>{
  for(const [status,label] of [['Applied','Interview completed'],['Closed','Closed'],['Interview','Interview']]){
    const {hub,r}=run(state([past(1,'A12',{outcome:'Interview completed'})],[job('A12',status)]))
    assert.equal(hub.rows.length,1,status)
    assert.equal(r.total,1,status)
    assert.deepEqual([r.interviews.n,r.interviews.d,r.overall.n,r.overall.d],[1,1,1,1],status)
    assert.equal(r.items[0].label,label,status+' keeps the latest label visible')
    assert.equal(r.items[0].linked,true,status)
  }
})

test('offer survives a later Closed disposition',()=>{
  const {r}=run(state([past(1,'A12',{outcome:'Offer'})],[job('A12','Closed')]))
  assert.deepEqual([r.total,r.known.n,r.interviews.n,r.overall.n],[1,1,1,1])
  assert.equal(r.items[0].label,'Closed')
})

test('closure with no interview stays a known non-interview',()=>{
  const {r}=run(state([past(1,'A12')],[job('A12','Closed')]))
  assert.deepEqual([r.total,r.known.n,r.interviews.n,r.overall.n],[1,1,0,0])
  assert.equal(r.items[0].label,'Closed')
})

test('a mere invitation is not a completed interview, linked or alone',()=>{
  let {r}=run(state([past(1,'A12',{outcome:'Interview invited'})],[job('A12','Closed')]))
  assert.deepEqual([r.total,r.known.n,r.overall.n],[1,1,0])
  ;({r}=run(state([past(1,'A12',{outcome:'Interview invited'})],[])))
  assert.deepEqual([r.total,r.known.n,r.overall.n],[1,0,0])
})

test('unknown outcomes stay out of the known denominator',()=>{
  const {r}=run(state([past(1,'A12')],[job('A12','Applied')]))
  assert.deepEqual([r.total,r.known.n,r.overall.n],[1,0,0])
  assert.equal(r.interviews.rate,null)
  assert.equal(r.items[0].label,'Unknown')
})

test('rejection after interview: accepted labels and held combinations',()=>{
  // Tracker Rejected is not a submitted tracker status, so the pair is held for review (unchanged).
  let {r}=run(state([past(1,'A12',{outcome:'Interview completed'})],[job('A12','Rejected')]))
  assert.deepEqual([r.total,r.excluded],[0,2])
  // History Rejected with tracker Interview: interview counted, tracker label shown (unchanged).
  ;({r}=run(state([past(1,'A12',{outcome:'Rejected'})],[job('A12','Interview')])))
  assert.deepEqual([r.total,r.known.n,r.overall.n],[1,1,1])
  // History-only rejection labels are known non-interviews.
  for(const outcome of ['Rejected','Not moved forward','Closed']){
    ;({r}=run(state([past(1,'A12',{outcome})],[])))
    assert.deepEqual([r.total,r.known.n,r.overall.n],[1,1,0],outcome)
  }
  // A note marking the interview plus a Rejected result counts the interview (unchanged).
  ;({r}=run(state([past(1,'A12',{outcome:'Interview completed'})],[job('A12','Closed')],
    {privateRows:[{key:'n:h:1',data:{interview:true,result:'Rejected'}}]})))
  assert.deepEqual([r.total,r.known.n,r.overall.n],[1,1,1])
  assert.equal(r.items[0].label,'Rejected')
})

test('a private rejection on either key keeps the reached milestone and shows Rejected',()=>{
  const rejected={result:'Rejected'}
  for(const [name,records,jobs,notes] of [
    ['tracker key',[past(1,'A12',{outcome:'Interview completed'})],[job('A12','Closed')],[['n:a:A12',rejected]]],
    ['history key',[past(1,'A12',{outcome:'Interview completed'})],[job('A12','Closed')],[['n:h:1',rejected]]],
    ['history only',[past(1,'A12',{outcome:'Interview completed'})],[],[['n:h:1',rejected]]],
    ['tracker Interview',[past(1,'A12',{outcome:'Unknown'})],[job('A12','Interview')],[['n:a:A12',rejected]]],
    ['tracker Offer',[past(1,'A12',{outcome:'Unknown'})],[job('A12','Offer')],[['n:a:A12',rejected]]],
    ['note-only milestone overwritten in merge',[past(1,'A12',{outcome:'Unknown'})],[job('A12','Closed')],
      [['n:h:1',{result:'Interview completed'}],['n:a:A12',rejected]]],
  ]){
    const {r}=run(state(records,jobs,{privateRows:notes.map(([key,data])=>({key,data}))}))
    assert.deepEqual([r.total,r.excluded,r.interviews.n,r.interviews.d,r.overall.n,r.overall.d,r.items[0].label],
      [1,0,1,1,1,1,'Rejected'],name)
    assert.equal(r.items[0].linked,jobs.length>0,name)
  }
})

test('missing versus false interview flag',()=>{
  const go=(notes,records=[past(1,'A12',{outcome:'Interview completed'})],jobs=[job('A12','Closed')])=>
    run(state(records,jobs,{privateRows:notes.map(([key,data])=>({key,data}))})).r
  // Missing (or a non-boolean empty value) is not a correction: retained evidence counts.
  for(const flag of [undefined,null,''])assert.equal(go([['n:a:A12',{result:'Rejected',interview:flag}]]).overall.n,1,String(flag))
  // Explicit false on either key withdraws retained evidence; the result stays visible and known.
  for(const k of ['n:a:A12','n:h:1']){
    const r=go([[k,{result:'Rejected',interview:false}]])
    assert.deepEqual([r.total,r.known.n,r.overall.n,r.items[0].label],[1,1,0,'Rejected'],k)
  }
  // Explicit true counts once without needing source evidence.
  assert.deepEqual([go([['n:a:A12',{result:'Rejected',interview:true}]],[past(1,'A12',{outcome:'Unknown'})]).overall.n],[1])
  // Unchanged from baseline: false does not override a current visible Interview label.
  assert.equal(go([['n:a:A12',{interview:false}]],[past(1,'A12',{outcome:'Unknown'})],[job('A12','Interview')]).overall.n,1)
})

test('invitation or unknown plus private rejection gets no credit',()=>{
  for(const outcome of ['Interview invited','Unknown']){
    const {r}=run(state([past(1,'A12',{outcome})],[job('A12','Closed')],{privateRows:[{key:'n:a:A12',data:{result:'Rejected'}}]}))
    assert.deepEqual([r.total,r.known.n,r.overall.n,r.items[0].label],[1,1,0,'Rejected'],outcome)
  }
})

test('mixed cohort after a private rejection keeps both denominators',()=>{
  const {r}=run(state(
    [past(1,'A1',{outcome:'Interview completed'}),past(2,'A2',{outcome:'Rejected'}),past(3,'A3')],
    [job('A1','Closed'),job('A4','Applied')],{privateRows:[{key:'n:a:A1',data:{result:'Rejected'}}]}))
  assert.deepEqual([r.total,r.known.n,r.known.d,r.interviews.n,r.interviews.d,r.overall.n,r.overall.d],[4,2,4,1,2,1,4])
})

test('unsubmitted negative controls never count, even with an interview outcome',()=>{
  for(const portal of ['Unsubmitted','Submission failed','No application was submitted','Draft']){
    const {r}=run(state([past(1,'A12',{portal,outcome:'Interview completed',applied:'2026-06-03'})],[]))
    assert.equal(r.total,0,portal)
  }
  // Closed tracker with no submission evidence: pair is held, no interview credited.
  const {r}=run(state([past(1,'A12',{outcome:'Interview completed'})],[job('A12','Closed',{submittedAt:undefined})]))
  assert.deepEqual([r.total,r.overall.n],[0,0])
})

test('identity, ambiguity, duplicates, notes and candidate-only behavior',()=>{
  let {r}=run(state([past(1,'A12',{outcome:'Interview completed'})],[job('A12','Closed',{company:'Other Fiction'})]))
  assert.deepEqual([r.total,r.excluded],[0,2])
  ;({r}=run(state([past(1,'A12',{outcome:'Interview completed'}),past(2,'A12')],[job('A12','Closed')])))
  assert.deepEqual([r.total,r.excluded],[0,3])
  ;({r}=run(state([past(1,'A12',{outcome:'Interview completed'})],[job('A12','Closed')],
    {privateRows:[{key:'n:h:1',data:{duplicate:true}}]})))
  assert.deepEqual([r.total,r.excluded],[0,1])
  ;({r}=run(state([past(1,'A12')],[job('A12','Closed')],{privateRows:[{key:'n:a:A12',data:{interview:true}}]})))
  assert.deepEqual([r.total,r.overall.n],[1,1])
  assert.throws(()=>archive(state([past(1,'A12',{outcome:'Interview completed'})],[job('A12','Closed')],{role:'recruiter'})))
})

test('date eligibility: matching dates file the month, disputed dates go Undated',()=>{
  let {hub,r}=run(state([past(1,'A12',{outcome:'Interview completed'})],[job('A12','Closed')]))
  assert.deepEqual(r.months,[['2026-05',1]])
  assert.equal(report(hub,{...filter,month:'2026-05'}).overall.n,1)
  assert.equal(report(hub,{...filter,month:'2026-04'}).total,0)
  ;({hub,r}=run(state([past(1,'A12',{outcome:'Interview completed',applied:'2026-05-08'})],[job('A12','Closed')])))
  assert.deepEqual([r.total,r.overall.n],[1,1])
  assert.deepEqual(r.months,[['Undated',1]])
  assert.equal(report(hub,{...filter,month:'2026-05'}).total,0)
})

test('mixed cohort: known-outcome and overall denominators differ',()=>{
  const {r}=run(state(
    [past(1,'A1',{outcome:'Interview completed'}),past(2,'A2',{outcome:'Rejected'}),past(3,'A3')],
    [job('A1','Closed'),job('A4','Applied')]))
  assert.equal(r.total,4)
  assert.deepEqual([r.known.n,r.known.d],[2,4])
  assert.deepEqual([r.interviews.n,r.interviews.d,r.interviews.rate],[1,2,.5])
  assert.deepEqual([r.overall.n,r.overall.d,r.overall.rate],[1,4,.25])
})
