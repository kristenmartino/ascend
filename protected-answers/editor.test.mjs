import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture} from './fixture.mjs'
import {digest} from './policy.mjs'
import {protectedEditor} from './service.mjs'

const list=e=>e.request({op:'choices'})
const restore=e=>e.request({op:'restore'})
const preview=(e,rows,forget=false)=>e.request({op:'previewAnswers',tokens:rows.map(r=>r.token),forget})
const confirm=(e,{token})=>e.request({op:'confirmAnswers',token})
const deny=p=>assert.rejects(p,/Unavailable or stale/)
async function change(f,indices,forget=false){
  const e=f.open(),rows=await list(e)
  const review=await preview(e,indices.map(i=>rows[i]),forget)
  return {review,save:()=>confirm(e,review)}
}

test('Bulk preview, corrected wording, explicit restore, forget, reload and resave',async()=>{
  const f=fixture()
  const first=await change(f,[0,1])
  assert.equal(first.review.changes.length,2)
  assert.deepEqual(await restore(f.open()),[])
  await first.save()
  assert.equal((await restore(f.open())).length,2)
  await deny(first.save())
  const old=await change(f,[0],true)
  const correction=await change(f,[2])
  assert.deepEqual(correction.review.changes,[{label:'Describe a project',
    before:'Built a reporting dashboard.',after:'Created a dashboard for three teams.'}])
  await correction.save()
  await deny(old.save())
  const answers=await restore(f.open())
  assert.equal(answers[0].confirmed,false)
  assert.ok(answers.some(a=>a.value==='Created a dashboard for three teams.'))
  assert.ok(!JSON.stringify(f.state.preferences).includes('dashboard'))
  await (await change(f,[2],true)).save()
  assert.deepEqual(await restore(f.open()),[{label:'Expected salary',value:'75000',confirmed:false}])
  await (await change(f,[0])).save()
  assert.equal(f.audit.length,4)
  assert.deepEqual(f.outside,{archive:['Original wording'],confirmed:false,answerBook:['Shared value']})
})

test('No repository fallback, helper, peer, posted answer, direct save or conflicting selection',async()=>{
  assert.throws(()=>protectedEditor({}))
  const f=fixture()
  f.session.actor='helper'
  assert.throws(f.open)
  f.session.actor='owner'
  for(const bad of [
    (e,[a,b,c])=>preview(e,[a,b,c]), (e,[a])=>preview(e,[a,a]),
    (e,[a])=>preview(e,[a],true),(e,[a])=>preview(e,[a,{token:'unknown'}]),
    (e,[a])=>e.request({op:'saveAnswers',tokens:[a.token]}),
    async(e,[a])=>e.request({op:'confirmAnswers',token:(await preview(e,[a])).token,value:'forged'}),
    (e,[a])=>confirm(e,a), (e,[a])=>preview(f.open(),[a])
  ]){
    const e=f.open()
    await deny(bad(e,await list(e)))
  }
  f.session.actor=f.session.owner='peer'
  await deny(list(f.open()))
  assert.deepEqual(f.audit,[])
})

test('Expiry, revoked proofs, owner, role, approval, session and hold changes invalidate the entire diff',async()=>{
  for(const forget of [false,true])for(const mutate of [
    f=>f.controls.time+=300000, f=>f.session.generation++, f=>f.session.actor='other',
    f=>f.state.epoch++, f=>f.state.revision++, f=>f.state.active=false,
    f=>f.state.job.status='Applied', f=>f.state.job.title='Changed',
    f=>f.state.catalog[1].active=false, f=>f.state.catalog[2].uses=[],
    f=>f.state.catalog[2].review='changed', f=>f.state.owner='peer',
    f=>f.state.automatedSubmissionsPaused=false,f=>f.state.receiptSyncPaused=false
  ]){
    const f=fixture()
    await (await change(f,[0])).save()
    const edit=await change(f,forget?[0]:[1,2],forget)
    mutate(f)
    await deny(edit.save())
    assert.equal(f.audit.length,1)
  }
})

test('Concurrent writers, authority loss inside commit, invalid signature and ambiguous response',async()=>{
  const f=fixture()
  const a=await change(f,[0]),b=await change(f,[2])
  const results=await Promise.allSettled([a.save(),b.save()])
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(f.audit.length,1)
  for(const beforeCommit of [g=>g.state.epoch++,g=>g.session.generation++,g=>g.state.catalog[1].active=false]){
    const g=fixture()
    g.controls.beforeCommit=()=>beforeCommit(g)
    await deny((await change(g,[0])).save())
    assert.deepEqual(g.audit,[])
  }
  const h=fixture()
  h.signer.sign=()=>Buffer.alloc(64)
  await deny(change(h,[0]))
  const g=fixture(),edit=await change(g,[0])
  g.controls.lostReply=true
  await deny(edit.save())
  await deny(edit.save())
  assert.equal(g.audit.length,1)
  assert.equal((await restore(g.open())).length,1)
})

test('Only independently reviewed, purpose-bound owner variants. No cross-role or U.S. fallback',async()=>{
  for(const location of ['','Canada','United States']){
    const f=fixture()
    f.state.job.location=f.state.catalog[0].body.location=location
    f.state.catalog[0].digest=digest(f.state.job)
    for(const label of ['Do you need sponsorship?','Are you authorized to work in the US?',
      'Do you require visa sponsorship now or in the future?', 'Are you a U.S. citizen?', 'Consent','LinkedIn URL']){
      f.variant(label,label,label,'Yes')
    }
    assert.equal((await list(f.open())).length,3)
  }
  for(const change of [
    (a,b)=>b.origin='history', (a,b)=>b.parents=['old'], a=>a.owner='peer',
    a=>a.role='another', a=>a.origin='generated', a=>a.body.scope='common',
    a=>a.body.audience='helper',a=>a.body.value='Invented',a=>a.uses=['draft']
  ]){
    const f=fixture(),a=f.state.catalog[2]
    change(a,f.state.catalog[1])
    a.digest=digest(a.body)
    assert.equal((await list(f.open())).length,2)
  }
})

test('Quarantine unsupported saved references and ambiguous keys without exposing old values',async()=>{
  const f=fixture()
  await (await change(f,[0])).save()
  f.state.preferences[0].pins[0].proof='unsupported'
  const choices=await list(f.open())
  assert.equal(choices[0].blocked,true)
  assert.equal(choices[2].token,null)
  assert.deepEqual(await restore(f.open()),[])
  f.state.preferences.push(f.state.preferences[0])
  await deny(list(f.open()))
  const g=fixture()
  g.variant('D','pay','Different question','100')
  await deny(list(g.open()))
})

test('Back cancels the server preview. Superseded, cross-editor and closed tickets are unusable',async()=>{
  for(const mode of ['cancel','supersede','another','close']){
    const f=fixture()
    const e=f.open(),[first,,alt]=await list(e)
    const diff=await preview(e,[first])
    if(mode==='cancel')assert.deepEqual(await e.request({op:'cancelAnswers',token:diff.token}),{cancelled:true})
    if(mode==='supersede')await preview(e,[alt])
    if(mode==='close')e.close()
    const receiver=mode==='another'?f.open():e
    if(receiver!==e)await list(receiver)
    await deny(confirm(receiver,diff))
    assert.deepEqual(f.audit,[])
  }
})

test('A preview signature is not a storage signature. Loss during signing denies the change',async()=>{
  for(const action of ['reuse','logout']){
    const f=fixture(),sign=f.signer.sign
    let signature
    f.signer.sign=bytes=>{
      if(!signature)return signature=sign(bytes)
      if(action==='logout'){f.session.generation++;return sign(bytes)}
      return signature
    }
    const changeSet=await change(f,[0])
    await deny(changeSet.save())
    assert.deepEqual(f.audit,[])
  }
})

test('An interrupted read cannot return old choices, private data or a false save',async()=>{
  for(const interrupt of ['peer','close','mixed','old']){
    const f=fixture(),e=f.open()
    f.controls.afterRead=result=>{
      if(interrupt==='peer')f.session.actor='peer'
      if(interrupt==='close')e.close()
      if(interrupt==='mixed')return {...result,catalog:f.state.catalog}
      if(interrupt==='old')return {saved:true,revision:99}
      return result
    }
    await deny(list(e))
    assert.deepEqual(f.audit,[])
  }
})

test('A duplicate grant cannot replace an original, even if both describe the same answer',async()=>{
  const f=fixture()
  f.state.catalog.push(structuredClone(f.state.catalog[2]))
  await deny(list(f.open()))
  assert.deepEqual(f.audit,[])
})
