import test from 'node:test'
import assert from 'node:assert/strict'
import {archive,report} from './report.mjs'

const filter={source:'',month:'',query:'',week:''}
const job=(id,extra={})=>({id,company:'Example',title:'Analyst',source:'Board',status:'Applied',appliedOn:'2026-02-02',...extra})
const past=(id,extra={})=>({key:'h:'+id,revision:1,data:{ref:id,recordId:id,company:'Example',title:'Analyst',source:'Board',portal:'Submitted',...extra}})
const state={owner:'owner',role:'candidate',records:[],jobs:[],revision:1,additions:[]}

test('hand count, aliases, notes, duplicate, referral, repeated events, disputes and unrelated attempts',()=>{
  const hub=archive({...state,
    jobs:[job('one'),job('manual',{source:'Direct'}),job('draft',{status:'Approved'})],
    records:[past('one'),past('two',{outcome:'Rejected'}),past('three'),past('four'),
      past('dup'),past('missing',{portal:'',applied:'2026-02-01'})],
    privateRows:[
      {key:'n:h:dup',data:{duplicate:true}},
      {key:'n:h:one',data:{interview:true,reply:'2026-02-05'}},
      {key:'n:h:three',data:{reply:'2026-02-06'}},
      {key:'p:a',data:{logs:['Sent','Sent','Reply','Referral made'].map(type=>({type,role:'a:one',date:'2026-02-03'}))}}
    ]},(_,key)=>key==='h:two'?{events:['2026-02-01T03:15:00Z','2026-02-01T03:15:03Z']}:
      key==='h:four'?{events:['2026-02-02T04:59:00Z','2026-02-02T05:00:00Z']}:{})
  const r=report(hub,filter)
  assert.equal(r.total,5)
  assert.equal(r.excluded,3)
  assert.equal(r.known.n,2)
  assert.equal(r.interviews.rate,.5)
  assert.equal(r.overall.rate,.2)
  assert.equal(r.converted.rate,1)
  assert.equal(r.referrals.rate,.2)
  assert.equal(r.contacts.rate,1)
  assert.equal(r.contacts.d,1)
  assert.equal(r.responseDays,3)
  assert.deepEqual(Object.fromEntries(r.months),{'2026-02':2,'2026-01':1,Undated:2})
  assert.equal(report(hub,{...filter,week:'2026-02-02'}).total,2)
  assert.equal(report(hub,{...filter,source:'Board',month:'2026-02'}).total,1)
  assert.equal(report(hub,{...filter,query:'none'}).interviews.rate,null)
})
test('archive scale, identical IDs across sources, chart, pages and held alias conflicts',()=>{
  const records=Array.from({length:1833},(_,i)=>past(String(i)))
  const hub=archive({...state,records,jobs:[job('1'),job('2',{source:'Other'}),job('3',{title:'Other'})]})
  const r=report(hub,filter)
  assert.equal(r.total,1833)
  assert.equal(r.excluded,2)
  assert.equal(r.months.reduce((sum,[,n])=>sum+n,0),r.total)
  const keys=new Set()
  for(let p=0;p<r.pages;p++)for(const row of report(hub,filter,p).items)keys.add(row.key)
  assert.equal(keys.size,r.total)
})
test('automated claims need independent verification, including contradictory receipt fixtures',()=>{
  const jobs=[job('a',{dispatch:{state:'confirmed'}}),job('b',{dispatch:{state:'uncertain'}}),
    job('c',{versions:[{submittedAt:'2026-02-01',dispatch:{state:'confirmed'}}]})]
  assert.equal(report(archive({...state,jobs}),filter).total,0)
  assert.equal(report(archive({...state,jobs},(_,key)=>({confirmed:key==='a:a'})),filter).total,1)
})
test('tracker discrepancy keeps one linked submission with the original dates and no month credit',()=>{
  const s={...state,jobs:[job('a')],records:[past('a',{applied:'2026-01-31'})]}
  const r=report(archive(s),filter)
  assert.equal(r.total,1)
  assert.deepEqual(r.months,[['Undated',1]])
  assert.equal(r.items[0].time.originals.applied,'2026-01-31')
  assert.equal(r.items[0].time.originals.tracker,'2026-02-02')
})
