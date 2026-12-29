import test from 'node:test'
import postgres from 'postgres'
import assert from 'node:assert/strict'
import {connection} from './journal-connection.mjs'
import {journal} from './attempt-journal.mjs'
import {randomUUID} from 'node:crypto'
const project='x'.repeat(20),base='https://'+project+'.supabase.co'
const conf=(mode,change={})=>JSON.stringify({project,role:'ascend_'+mode+'_runtime',host:'aws-0-test.pooler.supabase.com',expires:Date.now()+3e5,password:'x'.repeat(43),...change})
function stub(mode,settings={}){
 const seen=[]
 let closed=false
 const channel=connection(base,mode,conf(mode),options=>{
   assert.equal(options.ssl.rejectUnauthorized,true)
   assert.match(options.ssl.ca,/BEGIN CERTIFICATE/)
   assert.equal(options.ssl.servername,options.host)
   assert.equal(options.prepare,false)
   const role='ascend_'+mode+'_runtime'
   const sql=async()=>[{login:role,acting:settings.wrong?'anonymous':role}]
   sql.json=postgres({max:1}).json
   sql.unsafe=async(q,args)=>{
     seen.push({q,args})
     if(settings.fail)return settings.fail()
     return settings.rows??[]
   }
   return {begin:async f=>f(sql),end:async()=>{closed=true}}
 })
 return {channel,seen,closed:()=>closed}
}
test('upload transaction errors stay ambiguous and private, without another call',async()=>{
 const args={member_id:randomUUID(),expected:85,proposed:{jobs:[]},entry:{kind:'start'}}
 for(const [code,label] of [['57014','db_cancelled'],['55P03','db_locked'],['42501','db_access'],
   ['P0001','db_refused'],['private','db_unavailable'],[null,'db_deadline']]){
   const {channel,seen,closed}=stub('delivery',{fail:()=>{
     if(code===null)return new Promise(()=>{})
     throw Object.assign(Error('private'),{code})
   }})
   const marks=[]
   await assert.rejects(channel.call('eighth_start',args,code?200:10,m=>marks.push(m)),/^Error: Receipt storage unavailable$/)
   assert.deepEqual(marks,[label])
   assert.equal(seen.length,1)
   assert(closed())
 }
})
test('role, project, TLS host and expiry are fixed before connection',()=>{
 for(const change of [{role:'ascend_recovery_runtime'},{project:'y'.repeat(20)},{host:'aws-0-test.pooler.supabase.com.invalid'},{expires:Date.now()+1000}])
   assert.throws(()=>connection(base,'delivery',conf('delivery',change)))
})
test('each server calls its own procedures and binds values only',async()=>{
 const member_id=randomUUID(),target='untrusted text'
 for(const mode of ['delivery','recovery']){
   const {channel,seen}=stub(mode)
   const op=mode+'_head'
   await assert.rejects(channel.call(mode==='delivery'?'recovery_head':'delivery_head',{member_id,target},100))
   await assert.rejects(channel.call(op,{member_id,target,extra:true},100))
   await assert.rejects(channel.call('constructor',{member_id,target},100))
   await channel.call(op,{member_id,target},100)
   assert.equal(seen.length,1)
   assert.deepEqual(seen[0].args,[member_id,target])
   assert.ok(!seen[0].q.includes(target))
   assert.ok(seen[0].q.includes('public.'+op+'($1::uuid,$2::text)'))
   await channel.close()
   await assert.rejects(channel.call(op,{member_id,target},100))
 }
})
test('role mismatch or multiple rows stop before acceptance and close the channel',async()=>{
 for(const settings of [{wrong:true},{rows:[{},{}]}]){
   const {channel,seen,closed}=stub('delivery',settings)
   await assert.rejects(channel.call('delivery_pin',{member_id:randomUUID()},100))
   assert.equal(seen.length,settings.wrong?0:1)
   assert.ok(closed())
 }
})
test('recovery cannot reserve or dispatch, native channel never falls back to HTTP',async()=>{
 const owner=randomUUID()
 for(const mode of ['delivery','recovery']){
   const {channel,seen}=stub(mode)
   let requests=0
   const log=journal(base,'fixture',channel,()=>{requests++},()=>500,()=>owner)
   assert.equal(log.recovery(),mode==='recovery')
   if(mode==='recovery')await assert.rejects(log.pin())
   await log.head('https://example.invalid')
   assert.equal(seen.length,1)
   assert.equal(seen[0].args[0],owner)
   assert.equal(requests,0)
   assert.equal(log.canPost(),false)
   await channel.close()
 }
})
test('one-use checks keep single-column RPCs named and private to delivery',async()=>{
 const member_id=randomUUID(),attempt=randomUUID()
 const {channel,seen}=stub('delivery',{rows:[{value:{eligible:true}}]})
 const log=journal(base,'fixture',channel,()=>assert.fail(),()=>500,()=>member_id)
 assert.equal(await log.eligible(attempt),true)
 assert.deepEqual(seen[0].args,[member_id,attempt])
 assert.ok(seen[0].q.includes('from (select * from public.rechecked_current('))
 const recovery=stub('recovery')
 for(const op of ['rechecked_current','reserve_rechecked','confirm_negative','withdraw_negative']){
   await assert.rejects(recovery.channel.call(op,{member_id,attempt},100))
 }
 assert.equal(recovery.seen.length,0)
 await assert.rejects(channel.call('confirm_negative',{member_id,attempt},100))
})

test('the single application operations are parameterized and unavailable to recovery',async()=>{
  const member_id=randomUUID(),test=stub('delivery'),closed=stub('recovery')
  for(const [op,args] of [
    ['single_window',{member_id,job_key:'fictional',commitment:'a'.repeat(64),action:'check'}],
    ['reserve_single',{member_id,expected:64,proposed:{},entry:{},pin:randomUUID()}],
    ['dispatch_single',{member_id,attempt:randomUUID(),evidence:randomUUID()}]
  ]){
    await assert.rejects(closed.channel.call(op,args,100))
    await assert.rejects(test.channel.call(op,{...args,extra:true},100))
    await test.channel.call(op,args,100)
    assert.ok(test.seen.at(-1).q.includes('public.'+op+'('))
    assert.ok(!test.seen.at(-1).q.includes(member_id))
  }
  assert.equal(closed.seen.length,0)
  await test.channel.close()
  await closed.channel.close()
})

test('postgres.js binds workspace and event objects as JSONB once across delivery and recovery',async()=>{
  const member_id=randomUUID(),pin=randomUUID(),evidence=randomUUID(),expected=64
  const entry={payload:{id:'fictional',answers:['quoted "answer"','new\nline','東京'],letter:false,empty:null}}
  const proposed={jobs:[entry.payload],automatedSubmissionsPaused:true}
  for(const [mode,op,body] of [
    ...['reserve_delivery','reserve_rechecked','reserve_single'].map(op=>['delivery',op,{expected,proposed,entry,pin}]),
    ['delivery','delivery_result',{entry}],
    ['delivery','project_reserved',{expected,proposed,evidence}],
    ['recovery','decide_delivery',{expected,entry}],
    ['recovery','project_delivery',{expected,proposed,evidence}]
  ]){
    const {channel,seen}=stub(mode)
    const args={member_id,...body}
    await channel.call(op,args,500)
    for(const key of ['proposed','entry']){
      if(!(key in args))continue
      const i=Object.keys(args).indexOf(key)
      const bound=seen[0].args[i]
      assert.equal(bound.type,3802)
      assert.deepEqual(bound.value,args[key])
      assert.ok(seen[0].q.includes('$'+(i+1)+'::jsonb'))
      for(const invalid of [JSON.stringify(args[key]),[],true,42,null,{toJSON:()=>''}]){
        await assert.rejects(channel.call(op,{...args,[key]:invalid},500))
      }
    }
    assert.equal(seen.length,1)
    await channel.close()
  }
})

test('the deferred path never sends a pin and only the delivery runtime can call it',async()=>{
  const delivery=stub('delivery'),recovery=stub('recovery')
  const member_id=randomUUID()
  for(const [op,input] of [
    ['deferred_window',{job_key:'job',commitment:'a'.repeat(64),action:'prepare',screen_at:Date.now()}],
    ['deferred_start',{expected:68,proposed:{jobs:[]},entry:{kind:'start'}}],
    ['deferred_result',{entry:{kind:'result'}}],
    ['project_deferred',{expected:69,proposed:{jobs:[]},evidence:randomUUID()}]
  ]){
    const args={member_id,...input}
    await assert.rejects(recovery.channel.call(op,args,250))
    await assert.rejects(delivery.channel.call(op,{...args,pin:randomUUID()},250))
    await delivery.channel.call(op,args,250)
  }
  assert.equal(recovery.seen.length,0)
  assert.equal(delivery.seen.length,4)
  assert.match(delivery.seen[0].q,/::bigint/)
  assert.match(delivery.seen[1].q,/deferred_start\(\$1::uuid,\$2::integer,\$3::jsonb,\$4::jsonb\)/)
})
