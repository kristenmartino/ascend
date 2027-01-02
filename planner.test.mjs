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

import {localPeriod,remotePeriod} from './planner-store.mjs'
import {spanFor,summarize,tracks,games,byId,timeText,speechStats,coaching} from './activity-model.mjs'
import serveLinks from './activity-links.mjs'
const log={area:'pmp',resource:'critical-path',title:'PMP',minutes:20}
const entry=(day,fields={},cmd={})=>changeDay(day,{kind:'log',entry:{...log,...fields},...cmd},615)
const stats=(day)=>summarize([date],[{plan_date:date,data:day}])
test('scheduled minutes and checkmarks never auto-credit actual hours',()=>{
  const day=changeDay(data,{...log,kind:'task',minutes:45},0)
  const id=get(day,'PMP').id
  const done=changeDay(day,{kind:'toggle',id},615)
  assert.equal(stats(done).actual,0)
  assert.equal(stats(done).planned,45)
  assert.equal(stats(done).done,1)
  const saved=entry(day,{taskId:id},{complete:true})
  assert.equal(stats(saved).done,1)
  assert.equal(stats(saved).actual,20)
  assert.equal(stats(saved).planned,45)
  assert.equal(stats(saved).groups[0].id,'pmp')
  assert.equal(stats(changeDay(saved,{kind:'toggle',id},620)).actual,20)
  assert.equal(stats(day).done,0)
  assert.equal(stats(day).actual,0)
})
test('independent sessions allow partial work, corrections and removing a single log',()=>{
  const first=entry(data)
  const second=entry(first,{minutes:50})
  assert.equal(timeText(stats(second).actual),'1h 10m')
  const revised=entry(second,{minutes:10},{id:first.sessions[0].id})
  assert.equal(stats(revised).actual,60)
  assert.equal(stats(revised).sessions,2)
  const after=changeDay(revised,{kind:'unlog',id:first.sessions[0].id},0)
  assert.equal(stats(after).actual,50)
  assert.deepEqual(after.items,data.items)
  assert.throws(()=>entry(after,{}, {id:'wrong'}))
  assert.throws(()=>entry(after,{taskId:'wrong'}))
  assert.throws(()=>entry(after,{minutes:1440}))
  for(const fields of [{minutes:-2},{minutes:0},{minutes:0.75},{title:' '},{area:'apply'},{resource:'unknown'},{notes:'x'.repeat(3001)},{clip:'http://example.com'},{area:'constructor'}])assert.throws(()=>entry(data,fields))
})
test('course milestones are distinct across sessions and removed only with last completion',()=>{
  const fields={area:'course',resource:'interview-1',finished:true}
  const day=entry(entry(data,fields),fields)
  assert.deepEqual(day.finishedCourses,['interview-1'])
  const next=entry(day,{...fields,finished:false},{id:day.sessions[0].id})
  assert.deepEqual(next.finishedCourses,['interview-1'])
  const last=changeDay(next,{kind:'unlog',id:day.sessions[1].id},400)
  assert.equal(last.finishedCourses,undefined)
  assert.deepEqual(tracks.map(t=>t.lessons.length),[5,4])
})
test('week and month boundaries stay aligned across DST, Sundays, leap days and New Year',()=>{
  assert.deepEqual(spanFor('2027-01-03','Week'),['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03'])
  assert.equal(spanFor('2028-01-31','Month',1).length,29)
  assert.equal(spanFor('2026-03-08','Week')[0],'2026-03-02')
  assert.equal(spanFor('2026-12-31','Day',1)[0],'2027-01-01')
  const rows=[{plan_date:date,data:entry(data)},{plan_date:'2026-12-31',data:entry(data)}]
  assert.equal(summarize(spanFor(date,'Day'),rows).actual,20)
  assert.equal(summarize(spanFor(date,'Week'),rows).actual,20)
  assert.equal(summarize(spanFor(date,'Month'),rows).actual,40)
})
test('a pause preserves the study resource without creating unlogged hours',()=>{
  const merged=fixed(changeDay(data,{kind:'task',...log,minutes:60},0),'Away',620,20,620,true)
  assert.equal(stats(merged).planned,60)
  assert.equal(stats(merged).actual,0)
  assert.equal(merged.items.filter(x=>x.resource==='critical-path').length,2)
})
test('private read requests only the selected dates and the owner’s course markers',async()=>{
  const auth={user:{id:'a'},access_token:'a'},cfg={key:'test',base:'https://test.invalid'}
  const row={plan_date:date,owner_id:'a',revision:1,data:entry(data)}
  const ask=async (url,opts)=>{
    const q=new URL(url).searchParams
    assert.equal(q.get('owner_id'),'eq.a');assert.equal(opts.credentials,'omit')
    if(q.has('plan_date')){
      assert.ok(q.get('plan_date').includes(date))
      return Response.json([row])
    }
    assert.equal(q.get('select'),'owner_id,plan_date,completed:data->finishedCourses')
    assert.equal(q.get('data->finishedCourses'),'not.is.null')
    return Response.json([{plan_date:date,owner_id:'a',completed:['speaking-1']}])
  }
  const result=await remotePeriod(cfg,auth,spanFor(date,'Week'),ask)
  assert.equal(result.rows.length,1)
  assert.deepEqual(result.courses[0].completed,['speaking-1'])
  for(const invalid of [{...row,owner_id:'b'},{...row,plan_date:'2026-11-18'}]){
    await assert.rejects(remotePeriod(cfg,auth,[date],async()=>Response.json([invalid])))
  }
  await assert.rejects(remotePeriod(cfg,auth,[],ask))
  assert.throws(()=>localPeriod({},[date,date]))
})
test('interview sessions include analysis inputs, never raw media or user-supplied URLs',()=>{
  const day=entry(data,{area:'answer',resource:'stories',clip:crypto.randomUUID(),media:'bytes',url:'example',question:'How?',answer:'Um I delivered',seconds:2})
  assert.equal(day.sessions[0].media,undefined)
  assert.equal(day.sessions[0].url,undefined)
  assert.equal(day.sessions[0].seconds,2)
  assert.deepEqual(speechStats(day.sessions[0].answer,2),{words:3,pace:90,fillers:1})
  assert.match(coaching(day.sessions[0]),/How\?/)
  assert.ok(!coaching(day.sessions[0]).includes(day.sessions[0].clip))
})
test('resource endpoint requires membership and contains every mapped game',async()=>{
  const original=global.fetch
  const env=['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY']
  const old=env.map(k=>process.env[k])
  const res={code:0,body:null,setHeader(){},status(n){this.code=n;return this},end(){},json(b){this.body=b}}
  try{
    process.env[env[0]]='https://example.invalid';process.env[env[1]]='test'
    await serveLinks({method:'GET',headers:{}},res)
    assert.equal(res.code,401)
    global.fetch=async()=>Response.json([])
    const req={method:'GET',headers:{authorization:'Bearer test'}}
    await serveLinks(req,res)
    assert.equal(res.code,401)
    global.fetch=async()=>Response.json([{id:'a'}])
    await serveLinks(req,res)
    assert.equal(res.code,200)
    assert.equal(new Set(games.map(([id])=>res.body[id])).size,13)
    for(const [id] of games){
      assert.ok(byId(id))
      assert.match(res.body[id],/^[a-zA-Z0-9]{22}$/)
    }
  }finally{
    global.fetch=original
    env.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i]})
  }
})

import {defaults,measures,planningDates,preferences,recommend,saveRecommendation} from './adaptive.mjs'
const quiet={...defaults,answer:0,reach:0,course:0,pmp:0}
const lead=(id,extra={})=>({id,title:'Analyst',company:'Team '+id,status:'Saved',priority:'P1',...extra})
const historyOf=(...rows)=>({rows:rows.map(([plan_date,data])=>({plan_date,data})),courses:[]})
function suggest(params={}){
  return recommend({data:workspace({jobs:[]}),day:null,date,current:date,now:480,history:historyOf(),goals:defaults,...params})
}
test('automatic draft balances the application goal, appointments, practice and slack without writing anything',()=>{
  const data=workspace({jobs:Array.from({length:18},(_,i)=>lead('J'+i,{effortMinutes:25}))})
  const d=refresh(fixed(createDay(true),'Appointment',660,30),snapshot([[805,815]]))
  const before=structuredClone({data,d})
  const plan=suggest({day:d,data})
  assert.equal(plan.target,12)
  assert.ok(plan.free>=60)
  assert.deepEqual({data,d},before)
  assert.deepEqual(plan.base.items.slice(0,d.items.length),d.items)
  assert.ok(plan.changes.length>3)
  assert.ok(plan.changes.some(x=>x.resource==='stories'))
  assert.ok(plan.changes.some(x=>x.resource==='critical-path'))
  assert.equal(plan.changes.reduce((n,t)=>n+t.minutes,0),plan.open-plan.free)
  assert.equal(timeline(plan.base).reduce((n,t)=>n+t.minutes,0),540)
  assert.ok(plan.changes.every(t=>t.start>=600&&t.start+t.minutes<=1065))
  assert.equal(new Set(plan.changes.map(t=>t.key)).size,plan.changes.length)
  assert.equal(plan.base.sessions,undefined)
})
test('hold decisions, protected calendar conflicts, optional weekends and finished days',()=>{
  const d=refresh(data,snapshot([[630,680]],[],true))
  const pending=suggest({day:d})
  assert.match(pending.hold,/all-day/)
  assert.throws(()=>saveRecommendation(pending,date,0))
  assert.equal(pending.changes.length,0)
  assert.equal(suggest({day:changeDay(d,{kind:'hold',choice:'reserve'},0)}).changes.length,0)
  const allowed=suggest({day:changeDay(d,{kind:'hold',choice:'ignore'},0)})
  assert.ok(allowed.changes.length>0)
  assert.ok(allowed.changes.every(t=>t.start>=680||t.start+t.minutes<=630))
  assert.equal(suggest({date:'2026-12-19'}).changes.length,0)
  assert.ok(suggest({date:'2026-12-19',weekendWork:true}).changes.length>0)
  assert.equal(suggest({now:1080}).changes.length,0)
  assert.throws(()=>suggest({date:'2026-12-15'}))
})
test('expired, duplicate, submitted and closed roles stay out. Follow-ups and unresolved attempts win',()=>{
  const data=workspace({jobs:[lead('a',{status:'Approved'}),lead('b',{historyDuplicate:true}),
    lead('c',{status:'Closed',followUp:date}),lead('d',{postingInfo:{validThrough:'2026-12-15'}}),
    lead('e',{status:'Interview',followUp:'2026-12-11'}),lead('f',{status:'Applied'}),
    lead('g',{dispatch:{state:'uncertain'}}),lead('h',{postingInfo:{validThrough:'2026-12-16T16:45:00Z'}}),
    lead('i',{dispatch:{state:'manual'}}),lead('j',{status:'Preparing',resume:'A draft'})]})
  const r=suggest({data,goals:quiet})
  assert.deepEqual(r.changes.filter(t=>t.jobId).map(t=>t.jobId),['h','g','i','e','a','j'])
  assert.match(r.changes[1].title,/Check prior/)
  assert.match(r.changes[3].why,/2026-12-11/)
  assert.match(r.changes[0].why,/11:45 AM/)
  assert.ok(!suggest({data,now:705}).changes.some(t=>t.jobId==='h'))
})
test('deadline placement avoids late blocks and crossing lunch, summer dates account for Eastern time',()=>{
  const timed=lead('a',{postingInfo:{validThrough:'2026-12-16T15:15:00Z'},effortMinutes:30})
  const r=suggest({data:workspace({jobs:[timed]}),durations:{'role:a':30}})
  assert.ok(!r.changes.some(t=>t.jobId==='a'))
  assert.ok(r.deferred.some(t=>t.jobId==='a'))
  const s=suggest({date:'2027-06-01',data:workspace({jobs:[lead('s',{postingInfo:{validThrough:'2027-06-01T14:30:00Z'},effortMinutes:30})]})})
  assert.equal(s.changes[0].deadline,630)
})
test('unfinished work uses remaining minutes, respects newer completions and skips tasks already planned',()=>{
  const yesterday=task(task(task(data,'Finish portfolio',45),'Later',15),'Done',30)
  const staged=entry(yesterday,{taskId:get(yesterday,'Finish portfolio').id,minutes:20})
  let recent=task(data,'Done',15)
  recent=changeDay(recent,{kind:'toggle',id:get(recent,'Done').id},700)
  const history=historyOf(['2026-12-14',staged],['2026-12-15',recent],['2026-12-17',task(data,'Later',15)])
  const report=suggest({history,goals:quiet})
  const carried=report.changes.filter(t=>t.why.startsWith('Unfinished'))
  assert.deepEqual(carried.map(t=>[t.title,t.minutes]),[['Finish portfolio',25]])
  assert.ok(!suggest({history,goals:{...quiet,carry:false}}).changes.some(t=>t.title==='Finish portfolio'))
  assert.equal(get(staged,'Finish portfolio').minutes,45)
})
test('activity history reduces remaining goals and advances only completed courses',()=>{
  const d=entry(data,{area:'course',minutes:65,resource:'interview-0',finished:true})
  const yesterday=entry(d,{minutes:110})
  const history=historyOf(['2026-12-15',yesterday])
  history.courses.push({plan_date:'2026-12-15',completed:['interview-0']})
  const r=suggest({history})
  assert.ok(!r.changes.some(t=>t.area==='pmp'))
  assert.equal(r.changes.find(t=>t.area==='course').resource,'interview-1')
  assert.equal(r.changes.find(t=>t.area==='course').minutes,20)
  assert.ok(suggest({history,goals:{...defaults,track:'speaking'}}).changes.some(x=>x.resource==='speaking-0'))
  assert.ok(!suggest({goals:quiet}).changes.some(x=>measures.includes(x.area)))
  const manual=task(data,'Practice one RealPage interview story',45)
  assert.ok(!suggest({day:manual}).changes.some(t=>t.area==='answer'))
})
test('skip, save, repeated draft, preference inheritance and rebuild preserve manual tasks and logged work',()=>{
  const d=task(data,'Own block',45)
  const first=suggest({day:d,goals:{...defaults,buffer:45}})
  const skip=first.changes[0].key
  const r=suggest({day:d,goals:first.goals,skip:[skip]})
  assert.deepEqual(r.omitted.map(v=>v.key),[skip])
  assert.ok(r.changes.every(t=>t.key!==skip))
  assert.throws(()=>saveRecommendation(r,date,r.changes[0].start+1),/passed/)
  const saved=saveRecommendation(first,date,550)
  assert.equal(preferences(null,[{plan_date:date,data:saved}],'2026-12-17').buffer,45)
  const again=suggest({day:saved,goals:first.goals})
  assert.equal(again.changes.length,0)
  const original=saved.items.find(t=>t.adaptKey&&t.area==='answer')
  const logged=entry(saved,{taskId:original.id,minutes:5})
  const rebuilt=suggest({day:logged,rebuild:true,goals:quiet})
  assert.ok(rebuilt.replaced>0)
  assert.deepEqual(get(rebuilt.base,'Own block'),get(d,'Own block'))
  assert.deepEqual(rebuilt.base.items.find(t=>t.id===original.id),original)
  assert.deepEqual(rebuilt.base.sessions,logged.sessions)
})
test('in-progress appointments, completed work and the buffer survive a mid-day replan',()=>{
  let d=task(task(task(data,'Missed',30),'Completed',30),'In progress',60)
  d=changeDay(d,{kind:'toggle',id:get(d,'Completed').id},675)
  const r=suggest({day:d,now:675})
  assert.equal(get(r.base,'Completed').start,630)
  assert.equal(get(r.base,'In progress').start,660)
  assert.ok(get(r.base,'Missed').start>=765)
  assert.equal(get(r.base,'Missed').id,get(d,'Missed').id)
  assert.ok(r.free>=defaults.buffer)
  assert.ok(r.changes.every(t=>t.start>=675))
  assert.equal(suggest({day:d,now:1040}).changes.length,0)
})
test('daily pace falls as applications are submitted and never duplicates a booked role',()=>{
  const jobs=[lead('approved',{status:'Approved'}),lead('other'),lead('sent',{appliedOn:date,status:'Applied'})]
  const d=changeDay(data,{kind:'task',jobId:'approved',title:'Check application',minutes:30},0)
  const history=historyOf(['2026-12-17',d])
  const r=suggest({history,data:workspace({goal:{min:7,max:15},jobs})})
  assert.equal(r.target,2)
  assert.equal(r.weekly,1)
  assert.deepEqual(r.changes.filter(t=>t.jobId).map(t=>t.jobId),['other'])
  assert.equal(suggest({data:workspace({goal:{min:1,max:2},jobs})}).target,0)
  assert.equal(planningDates('2027-01-01')[14],'2027-01-01')
})
test('varying workdays never overbook protected time or move existing future appointments',()=>{
  for(let n=0;n<48;n++){
    const now=n*27
    const d=refresh(createDay(n%2===0),snapshot([[630,645+n],[830,845+n]],[[680,710]]))
    const report=suggest({day:d,now,goals:{...defaults,buffer:n*4},data:workspace({jobs:Array.from({length:28},(_,i)=>lead('j'+i))})})
    assert.ok(report.free>=Math.min(report.open,n*4))
    assert.ok(report.changes.every(t=>t.start>=now))
    assert.deepEqual(report.base.items.slice(0,d.items.length),d.items)
    assert.equal(timeline(report.base).reduce((s,t)=>s+t.minutes,0),540)
  }
})

import {matchReminders} from './planner-engine.mjs'
function namedCheck(names,second=1){
  const x=snapshot([[615,660]],[],true,second)
  x.personal.allDay=names
  return x
}
const decideEvent=(day,index,choice,opts={})=>changeDay(day,{kind:'hold',index,choice,...opts},0)
test('an unnamed event asks for a decision without borrowing an earlier answer',()=>{
  const old=refresh(data,snapshot([],[],true))
  const keep=decideEvent(old,0,'ignore',{label:'Library returns',remember:true})
  assert.equal(calendarSummary(keep).events[0].label,'Library returns')
  assert.equal(keep.holdChoice,'ignore')
  const again=matchReminders(refresh(keep,snapshot([],[],true,2)),keep.reminderRules)
  assert.equal(again.holdChoice,undefined)
  assert.equal(calendarSummary(again).events[0].label,'')
  assert.throws(()=>draftWork(again,{jobs:[]},date,0),/all-day/)
  assert.throws(()=>decideEvent(again,0,'ignore',{remember:true}),/Name/)
  const legacy={...old,holdChoice:'ignore'}
  delete legacy.holdAnswers
  assert.equal(calendarSummary(checkDay(legacy)).events[0].choice,'ignore')
})
test('named reminders are scoped to one source, preserving timed blocks and separate decisions',()=>{
  const a=refresh(data,namedCheck(['Library returns']))
  const keep=decideEvent(a,0,'ignore',{remember:true})
  assert.deepEqual(keep.items,a.items)
  const b=namedCheck(['Library returns','Trip'])
  b.work={hold:true,allDay:['Library returns'],busy:[]}
  const other=matchReminders(refresh(data,b),keep.reminderRules)
  assert.deepEqual(calendarSummary(other).events.map(e=>e.choice),['ignore',null,null])
  assert.equal(other.holdChoice,undefined)
  const reserve=decideEvent(other,1,'reserve')
  assert.equal(timeline(reserve).filter(r=>r.type==='open').length,0)
  assert.equal(calendarSummary(reserve).conflicts.length,0)
  const back=decideEvent(decideEvent(reserve,2,'ignore'),1,'ignore')
  assert.equal(back.holdChoice,'ignore')
  assert.equal(get(back,'Calendar · Busy').start,615)
  assert.ok(timeline(back).some(r=>r.type==='open'))
  assert.equal(matchReminders(a,keep.reminderRules).holdChoice,'ignore')
  const off=decideEvent(keep,0,'ignore',{remember:false})
  assert.equal(matchReminders(a,off.reminderRules).holdChoice,undefined)
})
test('a changed event asks again even when the same calendar remains busy',()=>{
  const named=decideEvent(refresh(data,namedCheck(['Trip'])),0,'reserve')
  assert.equal(refresh(named,namedCheck(['Trip'],2)).holdChoice,'reserve')
  const other=refresh(named,namedCheck(['Birthdays'],2))
  assert.equal(other.holdChoice,undefined)
  assert.ok(timeline(other).some(r=>r.type==='open'))
  for(const names of [[],['Bad\nname'],['x'.repeat(181)],[{title:'Private'}],[1]])assert.throws(()=>refresh(data,namedCheck(names)))
  const extra=namedCheck(['Trip'])
  extra.personal.notes='Unneeded text'
  assert.ok(!JSON.stringify(refresh(data,extra)).includes('Unneeded text'))
})
test('applying named calendar updates reads only this owner’s reminder rules',async()=>{
  const pending=refresh(data,namedCheck(['Library returns']))
  const rule=decideEvent(pending,0,'ignore',{remember:true}).reminderRules
  const change={expected:0,data:pending,matchReminders:true}
  let posted=0
  const request=owner_id=>async(url,o)=>{
    if(o.method==='GET'){
      const params=new URL(url).searchParams
      assert.equal(params.get('select'),'owner_id,rules:data->reminderRules')
      assert.equal(params.get('owner_id'),'eq.owner')
      assert.equal(o.credentials,'omit')
      return Response.json([{owner_id,rules:rule}])
    }
    posted++
    return Response.json([{...result(),data:JSON.parse(o.body).data}])
  }
  const saved=await api(change,request('owner'))
  assert.equal(saved.data.holdChoice,'ignore')
  assert.equal(pending.holdChoice,undefined)
  await assert.rejects(api(change,request('another')),/private reminders/)
  assert.equal(posted,1)
})

test('AI task defaults, personal settings and one-off edits reflow the plan',()=>{
  const data=workspace({jobs:[lead('a',{effortMinutes:90}),lead('b',{resume:'Draft'}),
    lead('c',{status:'Approved'}),lead('d',{status:'Applied',followUp:date})]})
  const times=r=>Object.fromEntries(r.changes.filter(t=>t.jobId).map(t=>[t.jobId,t.minutes]))
  assert.deepEqual(times(suggest({data})),{a:10,b:5,c:3,d:5})
  const plan=suggest({data,goals:{...quiet,review:7},durations:{'role:a':25}})
  assert.deepEqual(times(plan),{a:25,b:7,c:3,d:5})
  const saved=saveRecommendation(plan,date,0)
  assert.equal(saved.items.find(t=>t.jobId==='a').minutes,25)
  assert.equal(saved.adaptive.goals.draft,10)
  assert.equal(preferences(null,historyOf([date,saved]).rows,'2026-12-17').review,7)
  assert.deepEqual(times(suggest({day:saved,data,goals:saved.adaptive.goals,rebuild:true})),{a:10,b:7,c:3,d:5})
  assert.deepEqual(times(suggest({data,durations:{'role:a':-1},goals:{...quiet,review:0}})),{a:10,b:5,c:3,d:5})
})

const monday='2026-12-14'
const highVolume=(params={})=>suggest({date:monday,current:monday,data:workspace({goal:{min:100,max:150},
  jobs:Array.from({length:90},(_,i)=>lead('slot'+i,{resume:'Draft'}))}),goals:quiet,...params})
const reviewCount=r=>r.changes.filter(t=>t.jobId&&t.area==='apply').length

test('weekly minimum and target pace separately and neither is a batch limit',()=>{
  const minimum=highVolume()
  assert.equal(reviewCount(minimum),20)
  const target=highVolume({goals:{...quiet,volume:'target'}})
  assert.equal(reviewCount(target),30)
  assert.equal(target.stretch,30)
  assert.equal(target.floor,20)
  assert.equal(reviewCount(highVolume({goals:{...quiet,volume:'unknown'}})),20)
  const later=highVolume({date:'2026-12-16'})
  assert.equal(later.target,34)
  assert.equal(reviewCount(later),34)
})
test('capacity uses spare time past the target, protects practice and buffer, and persists privately',()=>{
  const report=highVolume({goals:{...defaults,volume:'capacity'}})
  assert.ok(reviewCount(report)>30)
  assert.ok(report.free>=defaults.buffer)
  assert.ok(report.changes.some(x=>x.resource==='stories'))
  const saved=saveRecommendation(report,monday,480)
  assert.equal(preferences(null,historyOf([monday,saved]).rows,date).volume,'capacity')
  assert.equal(timeline(saved).reduce((total,b)=>total+b.minutes,0),540)
  const full=highVolume({now:1100,goals:{...quiet,volume:'capacity'}})
  assert.equal(reviewCount(full),0)
  assert.ok(full.deferred.length<=12)
})
test('capacity after weekly goal excludes expired, closed, submitted, skipped and duplicate jobs',()=>{
  const data=workspace({goal:{min:1,max:1},jobs:[lead('sent',{status:'Applied',appliedOn:monday}),
    lead('expired',{postingInfo:{validThrough:'2026-12-13'}}),lead('closed',{status:'Closed'}),
    lead('skip'),lead('valid'),lead('duplicate',{company:'Team valid'})]})
  const before=structuredClone(data)
  const report=highVolume({data,skip:['role:skip'],goals:{...quiet,volume:'capacity'}})
  assert.equal(report.target,0)
  assert.deepEqual(report.changes.map(t=>t.jobId),['valid'])
  assert.deepEqual(data,before)
  assert.equal(report.omitted.length,1)
})
test('capacity leaves weekends opt-in and respects the existing weekend pace',()=>{
  const options={date:'2026-12-19',goals:{...quiet,volume:'capacity'}}
  assert.match(highVolume(options).hold,/optional/)
  assert.equal(reviewCount(highVolume({...options,weekendWork:true})),2)
})
test('short review can fit after twelve oversized suggestions',()=>{
  const durations=Object.fromEntries(Array.from({length:12},(_,i)=>['role:slot'+i,120]))
  const report=highVolume({now:1055,goals:{...quiet,buffer:0,volume:'capacity'},durations})
  assert.equal(reviewCount(report),2)
  assert.equal(report.deferred.length,12)
})

test('private volume choice survives reload and rejects another owner’s plan',async()=>{
  const db=new Map(),date='2026-12-14'
  function call(id,mode,wrong=false){
   return remoteDay({base:'https://fixture.invalid',key:'fixture'},{user:{id},access_token:'fixture'},date,mode?{expected:0,data:{...createDay(false),adaptive:{date,goals:{...defaults,volume:mode}}}}:null,async(url,o)=>{
   if(o.method==='POST'){
   const row=JSON.parse(o.body);assert(!('owner_id' in row))
   db.set(id,{...row,owner_id:id,revision:1})
   }else assert.equal(new URL(url).searchParams.get('owner_id'),'eq.'+id)
   return Response.json([db.get(wrong?'first':id)].filter(Boolean))
   })
  }
  await call('first','capacity')
  assert.equal(await call('second'),null)
  await call('second','target')
  for(const [id,mode] of [['first','capacity'],['second','target']])assert.equal(preferences((await call(id)).data,[],date).volume,mode)
  await assert.rejects(call('second',null,true),/verify planner access/)
})

test('planning a week ahead reserves earlier reviews without giving submission credit',()=>{
  for(const volume of ['minimum','target','capacity']){
    const data=workspace({goal:{min:100,max:150},jobs:Array.from({length:500},(_,i)=>lead('week'+i,{resume:'Draft'}))})
    const history=historyOf(),ids=new Set()
    for(const day of [14,15,16,17,18]){
      const date='2026-12-'+day
      const plan=highVolume({date,data,history,goals:{...defaults,volume}})
      assert.equal(plan.weekly,0)
      assert.equal(plan.plannedEarlier,ids.size)
      assert.ok(plan.free>=defaults.buffer)
      const reviews=plan.changes.filter(t=>t.jobId)
      if(volume==='capacity')assert.ok(reviews.length>30)
      else assert.equal(reviews.length,volume==='minimum'?20:30)
      for(const t of reviews){
        assert.ok(!ids.has(t.jobId))
        ids.add(t.jobId)
      }
      history.rows.push({plan_date:date,data:saveRecommendation(plan,date,480)})
    }
  }
})
test('advance pacing releases old reservations and counts each submitted role once',()=>{
  const data=workspace({goal:{min:100,max:150},jobs:Array.from({length:60},(_,i)=>lead('j'+i,{resume:'Draft'}))})
  const plan=highVolume({data})
  const history=historyOf([monday,saveRecommendation(plan,monday,480)])
  const tuesday='2026-12-15'
  const first=data.jobs.find(j=>j.id===plan.changes.find(t=>t.jobId).jobId)
  Object.assign(first,{status:'Applied',appliedOn:monday})
  const future=highVolume({data,history,date:tuesday})
  assert.deepEqual([future.weekly,future.plannedEarlier,future.target],[1,19,20])
  const today=highVolume({data,history,date:tuesday,current:tuesday})
  assert.deepEqual([today.weekly,today.plannedEarlier,today.target],[1,0,25])
})
