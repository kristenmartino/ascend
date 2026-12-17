import test from 'node:test'
import assert from 'node:assert/strict'
import {networkingDay} from './networking-daily.mjs'

const today='2026-12-16'
const person=(key,employerKey,patch={})=>({key,employerKey,strength:'Acquaintance',verified:true,verifiedOn:today,clearance:'clear',...patch})
const role=(key,employerKey,priority=80)=>({key,employerKey,priority,active:true,application:'prospect'})
const contacts=[person('x','one'),person('y','one',{workedTogether:true}),person('z','two')]
const roles=[role('r','one'),role('a','one',90),role('b','two'),role('c','three',100)]
const plan=(patch={})=>networkingDay({contacts,roles,today,minutes:15,...patch})

test('prioritize distinct employers without implicitly choosing a role',()=>{
  const result=plan()
  assert.deepEqual(result.reviews.map(x=>x.contactKey),['y','z'])
  assert.deepEqual(result.reviews[0].matches.map(x=>x.roleKey),['a','r'])
  assert.equal(result.minutesUsed,10)
  assert.deepEqual(plan({contacts:[...contacts].reverse(),roles:[...roles].reverse()}),result)
})
test('coverage is independent of available time and sorted by highest role priority',()=>{
  const result=plan({minutes:0})
  assert.deepEqual(result.reviews,[])
  assert.deepEqual(result.coverage,plan().coverage)
  assert.deepEqual(result.coverage.map(x=>[x.employerKey,x.status]),[
    ['three','no-recorded-match'],['one','covered'],['two','covered']])
})
test('separate held, stale, absent and duplicate records without exposing private details',()=>{
  const result=plan({contacts:[person('private','one',{clearance:'declined',notes:'sensitive'}),
    person('q','two',{verified:false}),person('u','one'),person('u','one')]})
  assert.deepEqual(result.coverage.map(x=>x.status),['no-recorded-match','held','verify'])
  assert.deepEqual(result.reviews,[])
  assert.doesNotMatch(JSON.stringify(result),/private|declined|sensitive/)
})
test('exclude conflicting or inactive roles even when a contact is available',()=>{
  const result=plan({roles:[roles[0],roles[0],{...roles[2],active:false}]})
  assert.deepEqual(result.coverage,[])
  assert.deepEqual(result.reviews,[])
  assert.deepEqual(result.excludedRoles,['b','r'])
})
test('enforce adjustable budget, review duration and batch cap',()=>{
  for (const patch of [{minutes:-1},{minutes:Infinity},{limit:11},{limit:0.5},{minutesPerReview:0}])
    assert.throws(()=>plan(patch))
  assert.equal(plan({minutes:9,minutesPerReview:6}).minutesUsed,6)
  assert.equal(plan({limit:0}).reviews.length,0)
  assert.equal(plan({limit:1}).reviews.length,1)
  const keys=Array.from({length:12},(_,i)=>String(i))
  const data={contacts:keys.map(k=>person(k,k)),roles:keys.map(k=>role(k,k)),minutes:60}
  assert.equal(plan(data).reviews.length,5)
  assert.equal(plan({...data,limit:10}).reviews.length,10)
})
test('missing ratings and invalid rows never turn into actionable reviews',()=>{
  const result=plan({contacts:[null, person('w','one',{strength:'Unknown'})],roles:[null,...roles]})
  assert.deepEqual(result.invalid,{contacts:1,roles:1})
  assert.equal(result.coverage[1].status,'rate')
  assert.deepEqual(result.reviews,[])
})
test('require separate aggregate clearance for scoped contacts and flag duplicate roles',()=>{
  const p={...contacts[0],ownerKey:'o',clearance:{state:'clear',purpose:'C1'}}
  const scoped={ownerKey:'o',revision:'v',contacts:[p]}
  assert.equal(plan(scoped).reviews.length,0)
  p.dailyClearance={state:'clear',purpose:'daily',ownerKey:'o',revision:'v',checkedOn:today,contactKey:p.key}
  assert.equal(plan(scoped).reviews.length,1)
  assert.equal(plan({...scoped,revision:'new'}).reviews.length,0)
  assert.throws(()=>plan({...scoped,ownerKey:'helper'}))
  p.permission={state:'pending'}
  assert.equal(plan(scoped).reviews.length,0)
  assert.deepEqual(plan({roles:[roles[0],roles[0]]}).duplicateRoles,['r'])
})
