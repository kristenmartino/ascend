import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {examples,setup} from '../answer-benchmark.mjs'
import {configs,hash,pilot,scale,units} from './plan.mjs'
import {openSession,stagePlan} from './session.mjs'
import {demo,html,review} from './review.mjs'

const first=stagePlan('pilot'), rest=stagePlan('remaining')
function session(t){
  const db=openSession(':memory:')
  t.after(()=>db.close())
  return db
}

// Two orderings of the same scripted, supported clauses. Simulated counters
// exercise all three formats without inferring anything about model quality.
function fixture({config,caseId},input=500,output=config.expected){
  const {paragraphs}=setup(examples[caseId-1])
  if(configs.indexOf(config)%2)paragraphs.reverse()
  const text=JSON.stringify({paragraphs}),content=[{type:'text',text}]
  const {model,provider}=config
  const usage={input_tokens:input,output_tokens:output}
  if(provider==='openai')return {model,status:'completed',usage,
    output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text}]}]}
  if(provider==='anthropic')return {model,role:'assistant',stop_reason:'end_turn',usage,content}
  return {model,status:'completed',steps:[{type:'model_output',content}],
    usage:{total_input_tokens:input,total_output_tokens:100,total_thought_tokens:output-100,total_tokens:input+output}}
}

test('15 priced configurations use distinct stage approvals and cover all cases once',async t=>{
  assert.equal(configs.length,15)
  assert.equal(new Set(configs.map(c=>c.model)).size,11)
  assert.equal(first.tasks.length,60)
  assert.equal(rest.tasks.length,420)
  assert.equal(new Set([...first.tasks,...rest.tasks].map(task=>task.key)).size,480)
  assert.deepEqual([...new Set(first.tasks.map(task=>task.caseId))],pilot)
  assert.equal(first.cap,5*scale)
  assert.equal(rest.cap,50*scale)
  assert.notEqual(first.consent,rest.consent)
  assert.equal(first.consent,stagePlan('pilot').consent)
  assert.throws(()=>stagePlan('all'))
  assert.throws(()=>units({...configs[0],priceOut:0},1,1))
  assert.throws(()=>units(configs[0],1,0))
  const db=session(t)
  await assert.rejects(db.run('pilot',rest.consent,assert.fail),/preview/)
  await assert.rejects(db.run('remaining',rest.consent,assert.fail),/pilot/)
  assert.deepEqual(db.snapshot(),{pending:[],spent:0,rows:[]})
})

test('60 pilot and 420 further mock calls yield one result per case and configuration without repeat calls',async t=>{
  const db=session(t),seen=new Set()
  function send(task){
    assert.ok(!seen.has(task.key))
    seen.add(task.key)
    return fixture(task)
  }
  const before=await db.run('pilot',first.consent,send)
  assert.equal(seen.size,60)
  assert.equal(before.spent,3.7828*scale)
  assert.equal(before.rows.length,60)
  assert.deepEqual(await db.run('pilot',first.consent,assert.fail),before)
  const calibration=review(before.rows)
  assert.equal(calibration.mode,'Pilot')
  assert.equal(calibration.pairs.length,4)
  assert.throws(()=>review(before.rows.slice(1)))
  assert.throws(()=>review([...before.rows.slice(1),before.rows[1]]))
  assert.throws(()=>review(before.rows.map(row=>({...row,text:'same'}))))
  const skipped=review(before.rows.map(row=>row.caseId===pilot[0]?{...row,eligible:false}:row))
  assert.deepEqual(skipped.skipped,[pilot[0]])
  const full=await db.run('remaining',rest.consent,send)
  assert.equal(full.spent,30.2624*scale)
  assert.deepEqual(full.pending,[])
  assert.equal(seen.size,480)
  assert.equal(full.rows.length,480)
  assert.deepEqual(full.rows.slice(0,60),before.rows)
  assert.deepEqual(await db.run('remaining',rest.consent,assert.fail),full)
  const packet=review(full.rows)
  assert.equal(packet.mode,'Finalists')
  assert.equal(packet.summary.length,15)
  assert.ok(packet.summary.every(s=>s.total===32&&s.passed===32&&s.hits===s.possible))
  assert.equal(new Set(packet.pairs.map(p=>p.id)).size,32)
  assert.ok(packet.pairs.every(p=>p.answers.length===2&&p.answers[0].text!==p.answers[1].text))
  assert.ok(new Set(packet.pairs.flatMap(p=>p.answers.map(a=>a.config))).size<=4)
})

test('review progress is bound to the exact packet and embedded text cannot close the script',()=>{
  const packet=demo()
  assert.equal(packet.mode,'Practice')
  assert.equal(packet.pairs.length,4)
  const key=hash(packet)
  assert.ok(html(packet).includes(key))
  packet.pairs[0].answers[0].text='</script><script>alert(1)</script>'
  const page=html(packet)
  assert.ok(page.includes(hash(packet))&&!page.includes(key))
  assert.ok(!page.includes('</script><script>alert(1)')&&!page.includes('/*PACKET*/null'))
})

for(const [stage,plan] of [['pilot',first],['remaining',rest]]){
  test(stage+' stops before the next reservation would breach the cumulative cap',async t=>{
    const db=session(t)
    if(stage==='remaining')await db.run('pilot',first.consent,fixture)
    const prior=db.snapshot().spent
    let sent=0
    await assert.rejects(db.run(stage,plan.consent,task=>{
      sent++
      return fixture(task,4096,task.config.maxOut)
    }),/Budget reached/)
    const {pending,spent}=db.snapshot()
    assert.deepEqual(pending,[])
    assert.ok(sent>0&&sent<plan.tasks.length)
    assert.equal(spent,plan.tasks.slice(0,sent).reduce((n,r)=>n+r.reserve,prior))
    assert.ok(spent<=plan.cap&&spent+plan.tasks[sent].reserve>plan.cap)
    await assert.rejects(db.run(stage,plan.consent,assert.fail),/Budget reached/)
  })
}

test('concurrent and restarted sessions preserve completed work and reserve an uncertain request once',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'ascend-fixture-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'fixture.sqlite')
  const a=openSession(file), b=openSession(file)
  let calls=0, blocked=false
  try{
    await assert.rejects(a.run('pilot',first.consent,async task=>{
      if(++calls===1)return fixture(task)
      await assert.rejects(b.run('pilot',first.consent,assert.fail),/uncertain/)
      blocked=true
      throw Error('Simulated interruption')
    }),/no retry/)
    assert.equal(calls,2)
    assert.equal(blocked,true)
    assert.deepEqual(a.snapshot(),b.snapshot())
  }finally{a.close();b.close()}
  const resumed=openSession(file)
  try{
    const saved=resumed.snapshot(), [done,pending]=first.tasks
    assert.equal(saved.rows.length,1)
    assert.deepEqual(saved.pending,[pending.key])
    assert.equal(saved.spent,units(done.config,500,done.config.expected)+pending.reserve)
    await assert.rejects(resumed.run('pilot',first.consent,assert.fail),/uncertain/)
    assert.deepEqual(resumed.snapshot(),saved)
  }finally{resumed.close()}
})

test('over-limit or malformed usage never releases the pending reservation',async t=>{
  for(const send of [task=>fixture(task,4097),task=>fixture(task,500,task.config.maxOut+1),()=>({})]){
    const db=session(t)
    await assert.rejects(db.run('pilot',first.consent,send),/no retry/)
    const [task]=first.tasks
    assert.deepEqual(db.snapshot(),{pending:[task.key],spent:task.reserve,rows:[]})
  }
})
