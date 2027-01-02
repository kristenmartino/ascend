import test from 'node:test'
import assert from 'node:assert/strict'
import {referenceCandidates as rank} from './networking-references.mjs'

const ownerKey='owner', revision='v2', today='2026-12-16'
const role={key:'r',employerKey:'e',active:true,letterRequired:true,requirementRef:'req',deadline:'2027-01-15'}
function person(key='a',purpose='C3') {
  const scope={ownerKey,contactKey:key}
  return {ownerKey,key,strength:'Warm contact',notes:'private text',
    witness:{...scope,verified:true,firsthand:true,ref:'witnessProof',skillKeys:['sql','sql']},
    clearance:{...scope,revision,purpose,checkedOn:today,state:'clear',roleKey:'r',employerKey:'e'},
    permission:{...scope,purpose:'C2',revision,state:'granted',ref:'privateProof',roleKey:'r',
      employerKey:'e',grantedOn:'2026-12-01',expiresOn:'2027-01-01'}}
}
const run=(contacts=[person()],patch={})=>rank({ownerKey,revision,today,purpose:'C3',role,
  skillKeys:['sql','bi'],contacts,...patch})
function held(field,patch) {
  const p=person()
  Object.assign(p[field],patch)
  assert.equal(run([p]).candidates.length,0,JSON.stringify(patch))
}
test('C1 is independent of reference permission, C2 cannot repeat a granted ask',()=>{
  const a=person('a','C1'), b=person('b','C2')
  delete a.permission
  assert.equal(run([a],{purpose:'C1',role:null}).candidates.length,1)
  assert.equal(run([b],{purpose:'C2'}).candidates.length,0)
  b.permission={ownerKey,contactKey:'b',purpose:'C2',revision,state:'never-requested'}
  assert.equal(run([b],{purpose:'C2',role:null}).candidates.length,1)
  delete b.permission
  assert.equal(run([b],{purpose:'C2'}).candidates.length,0)
})
test('C3 requires a current reference grant with matching scope and separate clearance',()=>{
  assert.equal(run().candidates.length,1)
  for(const patch of [{state:'revoked'},{state:'declined'},{state:'pending'},{purpose:'C1'},
    {expiresOn:today},{expiresOn:'2027-02-29'},{grantedOn:'2026-12-17'},{contactKey:'b'},
    {employerKey:'x'},{roleKey:'x'},{revision:'old'},{ownerKey:'other'},{ref:''}]) held('permission',patch)
  for(const patch of [{purpose:'C2'},{ownerKey:'other'},{revision:'v1'},{checkedOn:'2026-12-15'},
    {roleKey:'x'},{employerKey:'y'},{contactKey:'z'}]) held('clearance',patch)
})
test('all purposes respect cross-purpose holds',()=>{
  for(const purpose of ['C1','C2','C3']) for(const state of ['pending','declined','fulfilled','cooldown','competing',undefined]){
    const p=person('a',purpose)
    if(purpose==='C2') p.permission.state='never-requested'
    p.clearance.state=state
    assert.equal(run([p],{purpose}).held[0].reason,'check-outreach')
  }
})
test('letter requirement, target and future deadline are mandatory',()=>{
  for(const patch of [{key:''},{active:false},{letterRequired:1},{requirementRef:''},{deadline:today},
    {deadline:'2026-12-15'},{deadline:'2027-02-30'}]) assert.throws(()=>run([],{role:{...role,...patch}}))
  assert.deepEqual(run(undefined,{role:{...role,deadline:'2026-12-23'}}).warnings,['review-short-notice'])
})
test('witnessed skill breadth beats relationship, with deterministic ties',()=>{
  const a=person('a'), b=person('b'), c=person('c')
  a.strength='Vocal advocate'
  for(const p of [b,c]) p.witness.skillKeys=['bi','sql','irrelevant']
  assert.deepEqual(run([c,a,b]).candidates.map(x=>x.contactKey),['b','c','a'])
  assert.deepEqual(run([c,a,b]),run([a,b,c]))
  for(const patch of [{verified:1},{firsthand:false},{skillKeys:['other']},{ref:''},
    {ownerKey:'other'},{contactKey:'c'}]) held('witness',patch)
})
test('private scope and projection, duplicate conflicts, missing inputs',()=>{
  assert.throws(()=>run([person(),{...person(),ownerKey:'helper'}]))
  assert.throws(()=>run([],{purpose:'A'}))
  assert.throws(()=>run([],{skillKeys:[]}))
  assert.equal(run([person(),person()]).held[0].reason,'resolve-identity')
  assert.equal(run([person('bad key')]).invalid,1)
  assert.doesNotMatch(JSON.stringify(run()),/private|Proof|notes|permission|ownerKey/)
})
test('contradictory C1 clearance, missing rows and expiring C3 grants',()=>{
  const p=person('a','C1')
  for(const state of ['declined','pending','revoked']){
    p.permission.state=state
    assert.equal(run([p],{purpose:'C1'}).candidates.length,0)
  }
  const r=run([null,person()])
  assert.equal(r.invalid,1)
  assert.deepEqual(r.candidates[0].warnings,['grant-expires-by-deadline'])
})
