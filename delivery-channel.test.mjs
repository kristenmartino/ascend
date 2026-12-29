import {test} from 'node:test'
import assert from 'node:assert/strict'
import {coordinate} from './delivery-channel.mjs'

// No VM, network, real approvals, packet or receipt. The script emulates
// only the worker side of the private management channel.
const run='1'.repeat(48)
const normal=['ready','attached','form','fill','answers','attachedFile','checking','application']
const accepted={reason:'confirmed',contact:Array(4).fill({}),responses:Array(6).fill({}),receiptVerified:true,letter:false}
async function play(steps,mode,log,terminal=accepted,tick=null){
  let n=0,active=true,reserved=false,expiry=Infinity
  const live=()=>active&&(!tick||tick.now<expiry)
  const packet={fiction:true}
  const guard=Object.assign(async()=>{log.push('transfer')},{
    preparing:()=>!reserved,
    budget:{canSend:()=>reserved},
    beforeFill:async()=>{log.push('fill');return mode!=='changed'},
    beforeUpload:async(live,refresh,mark)=>{
      if(tick)tick.now+=10500
      if(mode==='revoke')active=false
      if(mode!=='skip'){
        if(!live()||!await refresh())throw Error()
        if(mode==='repeat')await refresh()
        if(tick)tick.now+=mode==='late'?23000:3600
      }
      if(mode==='db'||mode==='untrusted'){
        mark(mode==='db'?'db_locked':'secret error')
        throw Error('not for client')
      }
      if(mode==='lost')active=false
      reserved=true
      log.push('reserve')
      return true
    },
    beforeApplication:async()=>{log.push('application');return mode!=='blocked'}
  })
  const box={
    readFileToBuffer:async({path})=>{
      assert(path.endsWith('-event'))
      const type=steps[n]||'result'
      const value=type==='result'?terminal:mode==='payload'&&type==='answers'?true:null
      return Buffer.from(JSON.stringify({run,n:n+1,type,value,id:String(n+1).padStart(48,'0'),at:Date.now()}))
    },
    writeFiles:async rows=>{
      const {id,n:seq,value}=JSON.parse(rows[0].content)
      assert.equal(seq,n+1)
      assert.equal(id,String(seq).padStart(48,'0'))
      assert(rows[0].path.endsWith('decision-'+id))
      if(steps[n]==='attached')assert.deepEqual(value,packet)
      else assert.equal(value,true)
      if(tick&&steps[n]==='fill')tick.now+=8200
      if(steps[n]==='answers'){
        assert(reserved)
        log.push('ack')
      }
      n++
    }
  }
  return coordinate({box,run,packet,guard,viewer:async()=>{
      if(mode==='renewal refused'&&log.includes('ticket'))return false
      if(tick)expiry=tick.now+22000
      log.push('ticket')
      return true
    },progress:async stage=>{log.push(stage);return true},grant:async()=>({}),current:live,signal:AbortSignal.timeout(2000)})
}
test('slow revalidation renews only a living viewer before reservation and never replays a write',async t=>{
  const tick={now:100}
  t.mock.method(performance,'now',()=>tick.now)
  const log=[]
  assert.deepEqual(await play(normal,'ok',log,accepted,tick),accepted)
  assert.deepEqual(log,['ticket','transfer','form','fill','answers','ticket','reserve','ack','attached','checking','application'])
  for(const mode of ['revoke','renewal refused','late']){
    const denied=[]
    await assert.rejects(play(normal,mode,denied,accepted,tick))
    assert(!denied.includes('ack')&&!denied.includes('application'))
  }
})
test('only allowlisted reservation failures reach the log, never the viewer',async t=>{
  const warnings=[]
  t.mock.method(console,'warn',(...args)=>warnings.push(args))
  for(const [mode,stage] of [['db','upload_db_locked'],['untrusted','review_viewer'],['lost','review_acknowledgement']]){
    const log=[]
    await assert.rejects(play(normal,mode,log))
    assert.deepEqual(warnings.splice(0),[['Greenhouse delivery stopped',stage]])
    assert(!log.includes('ack')&&!log.includes('application'))
  }
})
test('the answers reply reserves one attempt before attachment with no second upload exchange',async()=>{
  const log=[]
  assert.deepEqual(await play(normal,'ok',log),accepted)
  assert.deepEqual(log,['ticket','transfer','form','fill','answers','reserve','ack','attached','checking','application'])
})
for(const mode of ['changed','payload','lost','skip','repeat','blocked','early','order']){
  test('private sender denies '+mode,async()=>{
    const log=[]
    await assert.rejects(play(mode==='early'?normal.slice(0,2):mode==='order'?['ready','upload']:normal,mode,log),/Delivery stopped/)
    if(mode!=='blocked')assert(!log.includes('ack'))
    if(mode==='order')assert(!log.includes('transfer'))
  })
}

test('only a fixed stop code reaches the service log and no diagnostics go to the viewer',async t=>{
  const records=[]
  t.mock.method(console,'warn',(...args)=>records.push(args))
  for(const stop of ['attachment_network','resource_timeout','application_authorization_timeout',
    'application_button_scrolling','application_hover_lost','application_target_timeout',
    'application_button_moving','application_button_blocked','application_button_disabled',
    'application_click_off_target','application_click_multiple',
    'unknown private data',{raw:'sensitive'},['attachment_network'],null]){
    const result=await play(normal.slice(0,5),'ok',[],{reason:'uncertain',stop})
    assert.deepEqual(result,{reason:'uncertain'})
  }
  await assert.rejects(play(normal,'lost',[]))
  assert.deepEqual(records,[
    'attachment_network','resource_timeout','application_authorization_timeout',
    'application_button_scrolling','application_hover_lost','application_target_timeout',
    'application_button_moving','application_button_blocked','application_button_disabled',
    'application_click_off_target','application_click_multiple',
    'review_attachment','review_attachment','review_attachment','review_attachment',
    'review_acknowledgement'
  ].map(s=>['Greenhouse delivery stopped',s]))
})

test('legacy upload, repeated reservation and skipped review never reach submission',async()=>{
  for(const steps of [normal.toSpliced(5,0,'upload'),normal.toSpliced(5,0,'answers'),normal.toSpliced(4,1)]){
    const log=[]
    await assert.rejects(play(steps,'ok',log),/Delivery stopped/)
    assert(log.filter(x=>x==='ack').length<=1)
    assert(!log.includes('application'))
  }
})
