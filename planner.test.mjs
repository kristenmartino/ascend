import test from 'node:test'
import assert from 'node:assert/strict'
import {createDay,changeDay,clock,validDate,timeline,suggestions,checkDay} from './planner-engine.mjs'
import {remoteDay,localDay} from './planner-store.mjs'
import {workspace} from './workflow.mjs'

const task=(day,title,minutes,now=0)=>changeDay(day,{kind:'task',title,minutes},now)
const fixed=(day,title,start,minutes,now=0,away=false)=>changeDay(day,{kind:'fixed',title,start,minutes,away},now)
const get=(day,title)=>day.items.find(b=>b.title===title)
const data=createDay(true)
const date='2026-12-16'
test('Eastern dates and times follow local daylight saving changes',()=>{
  assert.equal(clock(new Date('2026-12-16T14:45Z')),585)
  assert.equal(clock(new Date('2026-06-16T13:45Z')),585)
  assert.equal(clock(new Date('2026-12-16T05:00Z')),0)
  assert(!validDate('2026-02-29'))
  assert(validDate('2028-02-29'))
})
test('dog care, meals, gym and close remain fixed as work moves',()=>{
  const initial=task(task(data,'BI',60),'Search',30)
  const next=fixed(initial,'Interview',615,30)
  assert.equal(get(initial,'BI').start,600)
  assert.equal(get(next,'BI').start,765)
  assert.equal(get(next,'Search').start,660)
  assert.deepEqual(next.items.filter(b=>b.type==='routine'),data.items)
  assert.throws(()=>fixed(next,'Conflict',720,30),/Lunch/)
  assert.throws(()=>fixed(next,'Conflict',630,15),/Interview/)
  assert.throws(()=>fixed(next,'Conflict',916,20),/Gym/)
  assert.throws(()=>fixed(next,'After hours',1075,20))
  assert.throws(()=>fixed(next,'Yesterday',585,10,600))
})
test('away protects elapsed work and moves just the unfinished part',()=>{
  const d=task(data,'Focus',60)
  assert.throws(()=>fixed(d,'Overlapping meeting',620,30,620),/underway/)
  const after=fixed(d,'Away',620,45,620,true)
  const parts=after.items.filter(b=>b.title==='Focus')
  assert.equal(parts.find(b=>b.done).minutes,20)
  assert.equal(parts.find(b=>!b.done).start,665)
  assert.equal(parts.find(b=>!b.done).minutes,40)
  assert.equal(get(d,'Focus').minutes,60)
})
test('out of time stays visible. Removing a future appointment opens room',()=>{
  const all=task(fixed(data,'Event',990,75),'Call',30,970)
  assert.equal(get(all,'Call').start,null)
  const freed=changeDay(all,{kind:'remove',id:get(all,'Event').id},980)
  assert.equal(get(freed,'Call').start,990)
  assert.equal(get(task(data,'No time',10,1080),'No time').start,null)
  assert.equal(get(task(data,'Late',25,1050),'Late').start,null)
})
test('finishing early frees time and no notes change the schedule',()=>{
  const d=task(data,'Follow up',60)
  const c=changeDay(d,{kind:'toggle',id:get(d,'Follow up').id},615)
  assert.equal(get(c,'Follow up').minutes,15)
  assert.equal(get(task(c,'New',20,615),'New').start,615)
  assert.deepEqual(changeDay(c,{kind:'notes',notes:'Start later'},620).items,c.items)
  assert.throws(()=>changeDay(c,{kind:'notes',notes:'a'.repeat(4001)},630))
})
test('invalid edits are rejected, optional gym is added only when free',()=>{
  for(const n of [0,-1,7.5,NaN,600])assert.throws(()=>task(data,'Bad',n))
  assert.throws(()=>task(data,'   ',15))
  assert.throws(()=>checkDay({...data,items:[]}))
  const d=fixed(createDay(),'Appointment',925,20)
  assert.throws(()=>changeDay(d,{kind:'gym'},0),/Appointment/)
  assert.equal(changeDay(createDay(),{kind:'gym'},0).gym,true)
})
test('only eligible roles are suggested. Adding, finishing and reopening do not mutate the pipeline',()=>{
  const jobs=['Closed','Approved','Saved','Applied','Interview','Preparing'].map((status,i)=>({status,id:'job'+i,company:'Example',title:'Data Analyst'}))
  jobs[4].followUp=date
  const pipeline=workspace({jobs})
  const snapshot=structuredClone(pipeline)
  const choices=suggestions(pipeline,date,data)
  assert.deepEqual(choices.map(s=>s.id),['job4','job1','job5','job2'])
  const cmd={kind:'task',jobId:choices[1].id,title:choices[1].title,minutes:15}
  const d=changeDay(data,cmd,0)
  assert.throws(()=>changeDay(d,cmd,0),/already/)
  const id=d.items.find(x=>x.jobId===cmd.jobId).id
  const done=changeDay(d,{kind:'toggle',id},599)
  const reopened=changeDay(done,{kind:'toggle',id},599)
  assert.deepEqual(suggestions(pipeline,date,reopened).map(x=>x.id),['job4','job5','job2'])
  assert.deepEqual(pipeline,snapshot)
})
test('random schedules preserve exact coverage, ordering, durations and all tasks',()=>{
  let seed=2026
  const rand=n=>Math.floor(((seed=seed*16807%2147483647)/2147483647)*n)
  for(let i=0;i<80;i++){
    let d=createDay(i%2===0)
    const now=rand(1081)
    for(let j=0;j<12;j++)d=task(d,'T'+j,5+rand(100),now)
    for(let j=0;j<5;j++){
      try{d=fixed(d,'Other '+j,Math.max(600,now)+rand(360),5+rand(45),now)}
      catch(e){assert.match(e.message,/overlaps|remaining/)}
    }
    const rows=timeline(d)
    assert.equal(rows[0].start,540)
    assert.equal(rows.reduce((sum,b)=>sum+b.minutes,0),540)
    assert.equal(d.items.filter(x=>x.type==='task').length,12)
    assert(d.items.filter(x=>x.type==='task').every(x=>x.start===null||x.start>=now))
  }
})
test('local development plans survive reload, isolate days and reject stale edits',()=>{
  const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)}
  assert.equal(localDay(storage,date),null)
  localDay(storage,date,{data,expected:0})
  assert.deepEqual(localDay(storage,date).data,data)
  assert.equal(localDay(storage,'2026-12-17'),null)
  assert.throws(()=>localDay(storage,date,{data,expected:0}),/another tab/)
  assert.equal(map.size,1)
})
const cfg={base:'https://example.invalid',key:'publishable-test'}
const auth={user:{id:'owner'},access_token:'session'}
const result=(id='owner',revision=1)=>({owner_id:id,plan_date:date,data,revision})
const api=(change,request)=>remoteDay(cfg,auth,date,change,request)
test('private storage uses session-bound reads, no owner override, conditional updates',async()=>{
  const calls=[]
  const req=async (url,o)=>{
    calls.push({url,...o})
    return Response.json([result('owner',o.method==='PATCH'?2:1)])
  }
  await api(undefined,req)
  await api({data,expected:0},req)
  await api({data,expected:1},req)
  assert.deepEqual(calls.map(c=>c.method),['GET','POST','PATCH'])
  for(const c of calls){
    assert.match(c.url,/\/rest\/v1\/planner_days\?/)
    assert.equal(c.headers.Authorization,'Bearer session')
    assert.equal(c.cache,'no-store')
  }
  assert.deepEqual(Object.keys(JSON.parse(calls[1].body)).sort(),['data','plan_date'])
  assert.match(calls[2].url,/revision=eq.1/)
  assert.match(calls[2].url,/owner_id=eq.owner/)
})
test('fail closed for another owner, inaccessible rows and unconfirmed writes',async()=>{
  await assert.rejects(api(null,()=>Response.json([result('other')])),/access/)
  await assert.rejects(api(null,()=>Response.json([],{status:403})),/unavailable/)
  await assert.rejects(api({data,expected:0},()=>Response.json([],{status:409})),/another tab/)
  await assert.rejects(api({data,expected:1},()=>Response.json([])),/another tab/)
  await assert.rejects(api({data,expected:1},()=>Response.json([result()])),/conflict|another tab/)
  await assert.rejects(api(null,()=>{throw Error('offline')}),/Connection lost/)
})
test('reopening an early completion preserves other bookings and remaining minutes',()=>{
  const d=task(data,'Draft',60)
  const id=get(d,'Draft').id
  const early=changeDay(d,{kind:'toggle',id},620)
  const next=task(early,'Another',30,620)
  const reopened=changeDay(next,{kind:'toggle',id},625)
  assert.equal(reopened.items.find(x=>x.id===id).minutes,40)
  assert.equal(get(reopened,'Another').start,620)
  assert.equal(reopened.items.find(x=>x.id===id).start,650)
})
test('one short move can make room for a full hour after a delay',()=>{
  let d=data
  for(const [i,m] of [30,60,45,45,30,45].entries())d=task(d,'Task '+i,m,630)
  const away=fixed(d,'Away',630,45,630,true)
  assert.equal(away.items.filter(x=>x.start===null).length,0)
  assert.equal(timeline(away).filter(x=>x.type==='open'&&x.start>=630).reduce((t,x)=>t+x.minutes,0),15)
})

import {calendarSummary,draftWork} from './planner-engine.mjs'
function snapshot(busy=[],extra=[],hold=false,second=1){
  return {date,checkedAt:'2026-01-01T12:00:0'+second+'Z',personal:{busy,hold},work:{busy:extra,hold:false},outlook:{busy:[],hold:false}}
}
const refresh=(day,input,now=0)=>changeDay(day,{kind:'calendar',date,input},now)

test('time-only calendar updates merge overlapping intervals and move only affected work',()=>{
  const a=task(task(data,'A',60),'B',45)
  const next=refresh(a,snapshot([[600,630],[665,675]],[[610,645]]))
  assert.equal(get(a,'A').start,600)
  assert.equal(get(next,'A').start,765)
  assert.equal(get(next,'B').start,675)
  assert.deepEqual(calendarSummary(next).merged,[{start:600,minutes:45},{start:665,minutes:10}])
  assert.throws(()=>changeDay(next,{kind:'remove',id:'cal-600'},0),/upcoming/)
  const clear=refresh(next,snapshot([],[],false,2))
  assert.equal(clear.items.filter(b=>b.type==='calendar').length,0)
  assert.equal(get(clear,'B').start,675)
})
test('calendar overlap preserves protected lunch, in-progress work and all busy minutes',()=>{
  const a=task(data,'Ongoing',60)
  const next=refresh(a,snapshot([[620,800]]),615)
  assert.equal(get(next,'Ongoing').start,600)
  assert.deepEqual(calendarSummary(next).conflicts.map(b=>b.title),['Lunch','Ongoing'])
  assert.deepEqual(next.items.filter(b=>b.type==='calendar').map(b=>[b.start,b.minutes]),[[660,60],[765,35]])
  const done=changeDay(next,{kind:'toggle',id:get(next,'Ongoing').id},625)
  assert.equal(done.items.find(b=>b.type==='calendar').start,625)
  assert.equal(timeline(done).reduce((n,b)=>n+b.minutes,0),540)
})
test('all-day holds need a separate decision and timed appointments remain protected',()=>{
  const a=refresh(task(data,'Draft',45),snapshot([[615,660]],[],true))
  assert.equal(calendarSummary(a).holds.length,1)
  assert.equal(get(a,'Draft').start,660)
  const reserved=changeDay(a,{kind:'hold',choice:'reserve'},0)
  assert.equal(get(reserved,'Draft').start,null)
  assert.equal(timeline(reserved).filter(b=>b.type==='open').length,0)
  const restore=changeDay(reserved,{kind:'hold',choice:'ignore'},0)
  assert.equal(get(restore,'Draft').start,660)
  assert.equal(get(restore,'Calendar · Busy').start,615)
})
test('bad, partial, duplicate or stale snapshots cannot remove known commitments',()=>{
  const a=refresh(data,snapshot([[840,900]],[],false,2))
  for(const input of [null,{...snapshot(),work:null},snapshot([[0,1441]]),snapshot([[50,30]]),
    {...snapshot(),date:'2026-12-17'},snapshot(),snapshot([],[],false,2),{...snapshot(),checkedAt:'3000-01-01T00:00:00Z'}])
    assert.throws(()=>refresh(a,input))
  const b=snapshot([[605,620]])
  b.personal.subject='SECRET'
  b.description='SECRET'
  const clean=refresh(data,b)
  assert(!JSON.stringify(clean).includes('SECRET'))
  assert.equal(get(a,'Calendar · Busy').start,840)
})
test('drafting a day leaves slack, deduplicates roles and cannot change the pipeline',()=>{
  const jobs=Array.from({length:20},(_,i)=>({id:'j'+i,company:'Company '+i,title:'Analyst',status:'Saved'}))
  const pipeline=workspace({jobs})
  const original=structuredClone(pipeline)
  const next=draftWork(refresh(data,snapshot([[810,900]])),pipeline,date,600)
  const scheduled=next.items.filter(b=>b.jobId)
  assert(scheduled.length>0)
  assert.equal(new Set(scheduled.map(b=>b.jobId)).size,scheduled.length)
  assert(timeline(next).filter(b=>b.type==='open').reduce((t,b)=>t+b.minutes,0)>=60)
  assert.deepEqual(pipeline,original)
  assert.throws(()=>draftWork(next,pipeline,date,600),/hour/)
})
test('approved roles with pending delivery prompt a status check',()=>{
  const pipeline=workspace({jobs:[{id:'j',status:'Approved',company:'Co',title:'BI'}]})
  pipeline.jobs[0].dispatch={state:'uncertain'}
  assert.match(suggestions(pipeline,date,data)[0].title,/Check submission/)
})
