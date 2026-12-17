import test from 'node:test'
import assert from 'node:assert/strict'
import {rankNetworking} from './networking-ranking.mjs'

const today = '2026-12-16'
const contact = {key:'p', strength:'Cold contact', employerKey:'e', verified:true, verifiedOn:'2026-11-16', clearance:'clear'}
const role = {key:'r', evidence:{ref:'proof',roleKey:'r',employerKey:'e'}, employerKey:'e', active:true, application:'confirmed', priority:100}
const run = (contacts=[contact], roles=[role]) => rankNetworking({today,contacts,roles})
const score = patch => run([{...contact,...patch}]).ranked[0].score

test('explicit rating, direct work, shared employer and reciprocal history are distinct',()=>{
  assert.equal(score({}),40)
  assert.equal(score({sharedEmployer:true}),45)
  assert.equal(score({workedTogether:true}),60)
  assert.equal(score({strength:'Vocal advocate', sharedEmployer:true,workedTogether:true,lastReciprocalOn:today}),100)
  assert.equal(score({sentCount:999, messages:['private']}),40)
})
test('reciprocity decays and future dates are flagged',()=>{
  for (const [date, expected] of [['2026-09-17',55],['2026-09-16',48],['2025-12-16',48],['2025-12-15',40]]) {
    assert.equal(score({lastReciprocalOn:date}), expected)
  }
  const [row] = run([{...contact,lastReciprocalOn:'2027-01-01'}]).ranked
  assert.equal(row.score,40)
  assert.ok(row.warnings.includes('Check conversation date'))
})
test('verification is required even for exact company text',()=>{
  for (const patch of [{verified:'true'},{verifiedOn:'2026-11-15'},{verifiedOn:'2026-12-17'},
    {verifiedOn:'2026-11-31'},{employerKey:'E'},{employerKey:null}]) {
    assert.equal(run([{...contact,company:'Same',...patch}],[{...role,company:'Same'}]).held.length,1)
  }
})
test('suppressions, unknowns and conflicting records fail closed',()=>{
  for (const clearance of ['declined','pending','sent','blocked',undefined]) {
    assert.equal(run([{...contact,clearance}]).ranked.length,0)
  }
  assert.equal(run([contact,{...contact,clearance:'blocked'}]).ranked.length,0)
  assert.deepEqual(run([contact],[role,role]).excludedRoles,['r'])
  assert.deepEqual(run([{},null,contact],[null,role]).invalid,{contacts:2,roles:1})
  assert.throws(()=>rankNetworking({today:'yesterday',contacts:[],roles:[]}))
})
test('no inferred application or priority',()=>{
  for (const patch of [{active:1},{application:'unknown',appliedOn:today},{application:undefined},
    {priority:101},{priority:-1},{priority:NaN},{priority:'80'}]) {
    assert.equal(run([contact],[{...role,...patch}]).ranked.length,0)
  }
})
test('one row per contact, deterministic ties, all roles preserved, no private fields',()=>{
  const people = [contact,{...contact,key:'a',notes:'secret'}]
  const jobs = [role,{...role,key:'s',evidence:undefined,application:'prospect'}]
  const result = run(people,jobs)
  assert.deepEqual(result,run([...people].reverse(),[...jobs].reverse()))
  assert.deepEqual(result.ranked.map(x=>x.contactKey),['a','p'])
  assert.deepEqual(result.ranked[0].matches.map(x=>[x.roleKey,x.purpose,x.score]),[['r','A',40],['s','B',30]])
  assert.ok(!JSON.stringify(result).includes('secret'))
})
test('fictional benchmark: warm prospect beats cold confirmed, blocked advocate withheld',()=>{
  const people = [
    {...contact,key:'cold',strength:'Cold contact'},
    {...contact,key:'warm',employerKey:'other',strength:'Warm contact',workedTogether:true},
    {...contact,key:'blocked',strength:'Vocal advocate',clearance:'pending'},
    {...contact,key:'peer',strength:'Strong tie',workedTogether:true,lastReciprocalOn:today}
  ]
  const jobs = [role,{...role,key:'other-job',employerKey:'other',priority:80,evidence:undefined,application:'prospect'}]
  const result = run(people,jobs)
  assert.deepEqual(result.ranked.map(x=>[x.contactKey,x.score]),[['peer',97],['warm',61],['cold',40]])
  assert.equal(result.held[0].contactKey,'blocked')
})
test('fictional scale replay: 1170 people, 200 roles, stable on reversed imports',()=>{
  const people = Array.from({length:1170},(_,i)=>({...contact,key:'p'+i,employerKey:'e'+(i%100),
    clearance:i%10===0?'pending':'clear',strength:i%3?'Acquaintance':'Strong tie'}))
  const jobs = Array.from({length:200},(_,i)=>({...role,key:'r'+i,employerKey:'e'+(i%100),
    priority:i%101,evidence:i<100?undefined:{ref:'proof'+i,roleKey:'r'+i,employerKey:'e'+(i%100)},application:i<100?'prospect':'confirmed'}))
  const result=run(people,jobs)
  assert.equal(result.ranked.length,1053)
  assert.equal(result.held.length,117)
  assert.ok(result.ranked.every(x=>x.matches.length===2 && x.score<=100))
  assert.deepEqual(result,run(people.reverse(),jobs.reverse()))
})

test('warm introductions lead even when raw role points favor a cold contact',()=>{
  const people=[contact,{...contact,key:'tie',strength:'Strong tie',employerKey:'b'}]
  const jobs=[role,{key:'job',employerKey:'b',active:true,priority:50,application:'prospect'}]
  assert.deepEqual(run(people,jobs).ranked.map(x=>[x.contactKey,x.score]),[['tie',37],['p',40]])
  assert.equal(score({workedTogether:true}),score({workedTogether:true,sharedEmployer:true}))
  assert.equal(run([{...contact,strength:'Unknown'}]).held[0].reason,'Rate relationship')
  assert.equal(run([{...contact,verified:false}],[]).held[0].reason,'No eligible employer match')
})
test('require role and employer bound proof, never return proof identifiers',()=>{
  for (const evidence of [null,{}, {...role.evidence,roleKey:'x'},{...role.evidence,employerKey:'x'}])
    assert.equal(run([contact],[{...role,evidence}]).ranked.length,0)
  assert.doesNotMatch(JSON.stringify(run()),/proof/)
})
