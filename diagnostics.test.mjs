import test from 'node:test'
import assert from 'node:assert/strict'
import {diagnostic,inspectionCode,rememberCheck,lastCheck} from './diagnostics.mjs'
import {reviewRow} from './daily.mjs'

const job={id:'fictional-id',title:'Example title',company:'Example firm',status:'Approved',versions:[{number:1}],
  url:'https://job-boards.greenhouse.io/example/jobs/111',dispatch:{id:'attempt',state:'manual',reason:'questions'}}
const actor='user@example.invalid',at=1800000000000
function cache(){
  const map=new Map()
  return {map,getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}
}
test('last check is scoped to member, version, attempt and role, and never unlocks delivery',async()=>{
  const db=cache()
  const report={screen:true,digest:'private',questions:[{label:'secret'}],answers:['sensitive'],confirmed:true}
  assert(await rememberCheck(actor,job,report,db,at))
  const read=(patch={},who=actor)=>lastCheck(who,{...job,...patch},db,at)
  assert.deepEqual(await read(),{code:'review',at})
  assert.equal(await read({},'other'),null)
  for(const patch of [{id:'other'},{versions:[{number:2}]},{url:'changed'},{dispatch:{id:'new'}},{updatedAt:'new'}])
    assert.equal(await read(patch),null)
  assert.doesNotMatch(JSON.stringify([...db.map]),/private|secret|sensitive|example|fictional|attempt|answers|digest|confirmed/i)
  assert.equal(reviewRow({jobs:[job]},job,actor).input,null)
  assert.equal(await lastCheck(actor,job,db,at+7*86400000),null)
  assert.equal(db.map.size,0)
})
test('untrusted cache, arbitrary server text and blocked browser storage cannot supply a reason or evidence',async()=>{
  const db=cache()
  assert.equal(inspectionCode({reason:'confirmed'}),'unverified')
  assert.equal(inspectionCode({reason:'__proto__'}),'unverified')
  await rememberCheck(actor,job,{reason:'login',message:'raw details'},db,at)
  const [k,v]=[...db.map][0]
  assert(!v.includes('raw details'))
  db.setItem(k,JSON.stringify({...JSON.parse(v),code:'confirmed'}))
  assert.equal(await lastCheck(actor,job,db,at),null)
  assert.equal(await rememberCheck(actor,job,{},{}),false)
  assert.equal(await lastCheck(actor,job,{}),null)
})
test('batch eligibility and check classification respect saved holds, prior submissions and personal steps',()=>{
  assert(diagnostic(job).canCheck)
  assert.match(diagnostic(job).message,/answers/)
  for(const state of ['running','uncertain','recorded','cleared','confirmed','undelivered'])
    assert(!diagnostic({...job,dispatch:{state}}).canCheck)
  for(const patch of [{status:'Applied'},{historyDuplicate:true},{priorFlag:'possible'},{versions:[]},{dispatch:{state:'manual',reason:'prior'}}])
    assert(!diagnostic({...job,...patch}).canCheck)
  assert.equal(inspectionCode({screen:true,questions:[{personal:true}]}),'consent')
  assert.equal(inspectionCode({screen:true,questions:[{blocked:true}]}),'controls')
  assert.equal(inspectionCode({liveTitle:'do not store'}),'changed')
})
