import test from 'node:test'
import assert from 'node:assert/strict'
import {archive,report} from './report.mjs'

const filter={month:'',week:'',source:'',query:''}
const role={source:'Board',company:'Fiction',title:'Analyst'}
const run=({appliedOn='2026-05-10',history=[],tracker=[],linked=true,job={},past={}}={})=>{
  const state={owner:'fixture',role:'candidate',revision:1,additions:[],
    records:linked?[{key:'h:original',revision:1,data:{...role,portal:'Submitted',
      recordId:'J1',ref:'original',outcome:'Interview completed',...past}}]:[],
    jobs:[{...role,id:'J1',status:'Applied',appliedOn,...job}]}
  const before=structuredClone({state,history,tracker})
  const hub=archive(state,(_,key)=>({events:key==='a:J1'?tracker:history}))
  assert.deepEqual({state,history,tracker},before)
  return hub
}
test('linking preserves an existing dispute between a tracker date and its verified event',()=>{
  const tracker=['2026-05-11T04:00:00Z']
  for(const linked of [false,true]){
    const hub=run({tracker,linked}),r=report(hub,filter),[item]=r.items
    assert.deepEqual([r.total,r.excluded,item.linked],[1,0,linked])
    assert.equal(item.time.conflict,true)
    assert.equal(item.time.date,'')
    assert.deepEqual(item.time.originals.events,tracker)
    assert.equal(item.time.originals.tracker,'2026-05-10')
    assert.deepEqual(r.months,[['Undated',1]])
    for(const week of ['2026-05-04','2026-05-11'])assert.equal(report(hub,{...filter,week}).total,0)
    assert.equal(report(hub,{...filter,month:'2026-05'}).total,0)
  }
})
test('events from both keys survive the Eastern month boundary and retain the interview',()=>{
  const history=['2026-06-01T03:59:59Z'],tracker=['2026-06-01T04:00:00Z']
  const hub=run({history,tracker,appliedOn:''}),r=report(hub,filter),[item]=r.items
  assert.deepEqual(item.time.originals.events,[...history,...tracker])
  assert.deepEqual([r.total,r.known.n,r.overall.n,item.time.date,item.time.conflict],[1,1,1,'',true])
  for(const month of ['2026-05','2026-06'])assert.equal(report(hub,{...filter,month}).total,0)
})
test('same Eastern day preserves repeated events and the earliest timestamp without double counting',()=>{
  const history=['2026-05-11T03:59:59Z'],tracker=['2026-05-10T15:00:00Z','2026-05-10T15:00:00Z']
  const hub=run({history,tracker}),r=report(hub,{...filter,month:'2026-05',week:'2026-05-04'})
  assert.equal(r.total,1)
  const time=r.items[0].time
  assert.deepEqual(time.originals.events,[...history,...tracker])
  assert.deepEqual([time.date,time.first,time.conflict],['2026-05-10',tracker[0],false])
})
test('without appliedOn only the verified event supplies a date, never the creation date',()=>{
  const tracker=['2026-05-11T03:55:00Z']
  const hub=run({tracker,appliedOn:'',past:{created:'2026-01-01'}})
  const {time}=report(hub,filter).items[0]
  assert.deepEqual([time.date,time.originals.created,time.first],['2026-05-10','2026-01-01',tracker[0]])
})
test('legacy and LinkedIn disagreements still withhold month credit',()=>{
  for(const extra of [{},{source:'LinkedIn',evidence:'LinkedIn · Job Applications export'}]){
    const tracker=['2026-05-10T12:00:00Z']
    const hub=run({past:{...extra,applied:'2026-05-09'},job:{source:extra.source||role.source},tracker})
    const {time}=report(hub,filter).items[0]
    assert.deepEqual([time.originals.events,time.originals.applied,time.conflict,time.date],[tracker,'2026-05-09',true,''])
  }
})
test('events cannot rescue an identity mismatch or unconfirmed automated dispatch',()=>{
  for(const job of [{title:'Other'},{dispatch:{state:'uncertain'}}]){
    const r=report(run({job,tracker:['2026-05-11T04:00:00Z']}),filter)
    assert.deepEqual([r.total,r.excluded],[0,2])
  }
})
