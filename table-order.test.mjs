import test from 'node:test'
import assert from 'node:assert/strict'
import {nextOrder,orderRows,applications,applicationOrder,organizations,contacts,outreach,opportunities,lastContact} from './table-order.mjs'

test('header cycle restores the current view and accepts preexisting saved orders',()=>{
  assert.equal(nextOrder('','Company'),'+Company')
  assert.equal(nextOrder('+Company','Company'),'-Company')
  assert.equal(nextOrder('-Company','Company'),'')
  assert.equal(nextOrder('-Applied','Applied','Latest'),'Latest')
  assert.equal(nextOrder('-Applied','Company'),'+Company')
  assert.equal(applicationOrder('Company'),'+Company')
  assert.equal(applicationOrder('Oldest applied'),'+Applied')
  assert.equal(applicationOrder('Latest applied'),'-Applied')
  assert.equal(applicationOrder('-Connections'),'-Connections')
})
test('filter first, compare whole dataset before slicing, preserve input order and ties',()=>{
  const roles=Object.freeze(Array.from({length:68},(_,i)=>({id:i,title:'Role '+(67-i),company:i%2?'Team':'TEAM',score:i})))
  const rows=roles.filter(x=>x.id!==67)
  const ids=list=>list.map(x=>x.id)
  assert.deepEqual(ids(orderRows(rows,'+Role',applications).slice(0,3)),[66,65,64])
  assert.equal(orderRows(rows,'-Fit',applications).slice(25,50)[0].score,41)
  assert.deepEqual(orderRows(rows,'+Company',applications),rows)
  assert.equal(rows[0].id,0)
  assert.equal(orderRows(rows,'',applications),rows)
  assert.equal(orderRows(rows,'+Not a column',applications),rows)
})
test('numeric counts, real zeros and missing scores sort without lexicographic errors',()=>{
  const list=[null,10,undefined,0,2,NaN].map((score,i)=>({id:i,score,people:Array(score||0)}))
  assert.deepEqual(orderRows(list,'+Fit',applications).map(x=>x.id),[3,4,1,0,2,5])
  assert.deepEqual(orderRows(list,'-Fit',applications).map(x=>x.id),[1,4,3,0,2,5])
  assert.equal(orderRows(list,'-Connections',applications)[0].score,10)
  const orgs=[2,100,11].map(n=>({contacts:Array(n),jobs:Array(110-n)}))
  assert.equal(orderRows(orgs,'-Contacts',organizations)[0].contacts.length,100)
  assert.equal(orderRows(orgs,'+Applications',organizations)[0].jobs.length,10)
})
test('use displayed last contact, logged outreach, relationship and LinkedIn connection dates',()=>{
  const a={logs:[{date:'2025-12-31',type:'Reply'}],messages:[{at:'2026-02-10T00:30:00Z',direction:'Received'}],connected:'21 Jan 2020',strength:'Strong tie'}
  const b={logs:[{date:'2026-01-18',type:'Sent'}],connected:'07 Jun 2024',strength:'Cold contact'}
  const c={logs:[],connected:'',strength:'Unrated'}
  assert.equal(lastContact(a).label,'Received')
  assert.equal(lastContact(b).label,'Sent')
  assert.equal(lastContact(c),null)
  assert.deepEqual(orderRows([c,a,b],'-Last contact',contacts),[a,b,c])
  assert.deepEqual(orderRows([c,a,b],'-Last activity',outreach),[b,a,c])
  assert.deepEqual(orderRows([c,a,b],'+Connected',contacts),[a,b,c])
  assert.deepEqual(orderRows([c,a,b],'-Relationship',contacts),[a,b,c])
})
test('follow-ups and submissions sort by actual dates and ignore hidden closed follow-ups',()=>{
  const rows=[{j:{followUp:'2025-12-25',status:'Closed'}},{j:{followUp:'2026-03-01',appliedOn:'2025-12-31'}},{j:{followUp:'2026-01-01',appliedOn:'2026-01-01'}}]
  assert.deepEqual(orderRows(rows,'+Follow-up',opportunities),[rows[2],rows[1],rows[0]])
  assert.deepEqual(orderRows(rows,'-Applied',opportunities),[rows[2],rows[1],rows[0]])
})
