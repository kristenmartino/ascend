import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as api from './workday-tracking.mjs'
import {fixturesToObservations} from './workday-fixtures.mjs'
const memberId='m-ava', employerId='emp-northwind', observedAt='2026-12-01T12:00:00.000Z'
const configs={[employerId]:api.defineEmployerConfig({employerId,displayName:'Fictional',portalOrigin:'https://northwind.wd5.myworkdayjobs.example',sitePath:'/NorthwindCareers',statusMap:{'In Review':'under_review'}})}
const receipt=(requisitionId,applicationEmail,id='obs-1')=>({memberId,employerId,observedAt,kind:'receipt',source:'mail',id,requisitionId,applicationEmail})
const a=receipt('R5','first@example.test'),b=receipt('R6','second@example.test')
const step=(s,o)=>api.applyObservation(s,o,{configs})
// Fixed fictional v1 reducer outputs. Never regenerate expected input with the module under test.
const {legacy,shared}=JSON.parse(readFileSync(new URL('./legacy-synthetic.json',import.meta.url),'utf8'))
const portal=s=>s.portals[JSON.stringify([memberId,employerId])]
const role=(s,r)=>s.roles[api.roleKeyOf(memberId,employerId,r)]
function duplicate(s,o){
 const r=step(s,o)
 assert.deepEqual(r.state,s)
 assert.equal(r.log[0].event,'duplicate_observation')
 for(const k of ['events','alerts','suggestions','navigation'])assert.deepEqual(r[k],[])
}
for(const [name,start] of [['explicit',api.migrateState],['automatic',s=>s]]){
 test(name+' credit once per mailbox, member and replay',()=>{
  const res=step(start(legacy),b)
  assert.equal(res.events.filter(e=>e.type==='role_tracking_created').length,1)
  assert.notEqual(role(res.state,'R5').accountId,role(res.state,'R6').accountId)
  for(const o of [a,b])duplicate(res.state,o)
  const other=step(res.state,{...a,memberId:'m-ben'})
  assert.equal(Object.keys(other.state.roles).length,3)
  assert.deepEqual(portal(other.state),portal(res.state))
  assert.equal(other.events[0].memberId,'m-ben')
 })
 test(name+' ambiguous legacy collision stays unconsumed for human review',()=>{
  const res=step(start(shared),receipt('R7','third@example.test'))
  assert.equal(res.disposition,'held_for_review')
  assert.deepEqual(res.state,api.migrateState(shared))
  assert.equal(res.suggestions[0].requiresUserAction,true)
  for(const k of ['events','alerts','navigation'])assert.deepEqual(res[k],[])
 })
}
test('replay survives 1005 more IDs and JSON reload',()=>{
 let s=step(legacy,b).state
 for(let i=0;i<1005;i++)s=step(s,{...(i%2?a:b),id:'more-'+i}).state
 s=JSON.parse(JSON.stringify(s))
 assert.equal(s.seenObservationIds.length,1007)
 for(const o of [a,b])duplicate(s,o)
})
for(const [own,other] of [[a,b],[b,a]])for(const migrated of [true,false]){
 test('one sign-in, mixed dashboard, expiry '+own.requisitionId+' migrated='+migrated,()=>{
  let s=migrated?api.migrateState(shared):step(step(api.createState(),a).state,b).state
  const saved=structuredClone(role(s,other.requisitionId))
  const untouched=structuredClone(portal(s).accounts[saved.accountId])
  const signedInEmail=own.applicationEmail
  const fixture=(type,payload,i)=>({memberId,employerId,source:'fixture',type,payload,fixtureId:'f'+i,capturedAt:new Date(Date.parse(observedAt)+1000*i).toISOString()})
  const inputs=[fixture('login_result',{result:'success',signedInEmail},1),
   fixture('my_applications',{pageState:'loaded',signedInEmail,activeApplications:[a,b].map(o=>({jobReqId:o.requisitionId,status:'In Review'}))},2),
   fixture('login_result',{result:'expired',signedInEmail},3)]
  const batch=fixturesToObservations(inputs,{configs})
  assert.deepEqual(batch.rejected,[])
  assert.equal(batch.observations.length,3)
  for(const [i,o] of batch.observations.entries()){
   const out=step(s,o);s=out.state
   const r=role(s,own.requisitionId)
   assert.deepEqual(role(s,other.requisitionId),saved)
   assert.deepEqual(portal(s).accounts[saved.accountId],untouched)
   assert.ok(out.events.every(e=>e.requisitionId!==other.requisitionId && e.accountId!==saved.accountId))
   if(i===0){assert.equal(portal(s).accounts[r.accountId].account,'confirmed');assert.notEqual(r.tracking,'connected')}
   if(i===1)assert.equal(r.tracking,'connected')
   if(i===2)assert.equal(r.needsRefresh,true)
  }
 })
}
test('absent, unknown or conflicting login identity cannot confirm either mailbox',()=>{
 const s=api.migrateState(shared)
 for(const email of [undefined,'shared@example.test']){
  const out=step(s,{memberId,employerId,observedAt,kind:'login',result:'success',email})
  assert.deepEqual(portal(out.state).accounts,portal(s).accounts)
  assert.deepEqual(out.state.roles,s.roles)
  assert.equal(out.suggestions[0].requiresUserAction,true)
  assert.deepEqual(out.navigation,[])
 }
 const bad=fixturesToObservations([{memberId,employerId,source:'fixture',fixtureId:'bad',capturedAt:observedAt,type:'login_result',payload:{result:'success',signedInEmail:a.applicationEmail,email:b.applicationEmail}}],{configs})
 assert.equal(bad.observations.length,0)
 assert.equal(bad.rejected[0].reason,'ambiguous_account')
})

const fresh = step(api.createState(), a).state
for (const [label, start, event, expected] of [
  ['fresh mailboxes', fresh, b, ['R5','R6']],
  ['same mailbox replay', legacy, a, ['R5']],
  ['different ID', legacy, {...b,id:'obs-2'}, ['R5','R6']],
  ['explicit migration collision', api.migrateState(legacy), b, ['R5','R6']],
  ['automatic migration collision', legacy, b, ['R5','R6']],
]) {
  test('migration control: '+label, () => {
    const before = structuredClone(start)
    const result = step(start,event)
    assert.deepEqual(start,before)
    assert.deepEqual(Object.values(result.state.roles).map(r=>r.requisitionId).sort(),expected)
    assert.equal(role(result.state,'R5').applicationEmail,a.applicationEmail)
    if(expected.length===2) assert.equal(role(result.state,'R6').applicationEmail,b.applicationEmail)
    duplicate(result.state,event)
  })
}
