import {test} from 'node:test'
import assert from 'node:assert/strict'
import {coordinate} from './delivery-channel.mjs'

// No VM, network, real approvals, packet or receipt. The script emulates
// only the worker side of the private management channel.
const run='1'.repeat(48)
const normal=['ready','attached','form','fill','answers','upload','attachedFile','checking','application']
const accepted={reason:'confirmed',contact:Array(4).fill({}),responses:Array(6).fill({}),receiptVerified:true,letter:false}
async function play(steps,mode,log,terminal=accepted){
  let n=0,verified=false,active=true,uploaded=false,proof=null
  const packet={fiction:true}
  const guard=Object.assign(async()=>{log.push('transfer')},{
    preparing:()=>!uploaded,
    budget:{canSend:()=>uploaded},
    beforeFill:async()=>{log.push('fill');return mode!=='changed'},
    beforeUpload:async(live,verify)=>{
      if(mode!=='skip'){
        if(!live()||!await verify())throw Error()
        if(mode==='repeat')await verify()
      }
      if(mode==='lost')active=false
      uploaded=true
      return true
    },
    beforeApplication:async()=>{log.push('application');return mode!=='blocked'}
  })
  const box={
    readFileToBuffer:async({path})=>{
      if(path.includes('verified-'))return Buffer.from(JSON.stringify(proof))
      const type=steps[n]||'result'
      const value=type==='result'?terminal:null
      return Buffer.from(JSON.stringify({run,n:n+1,type,value,id:String(n+1).padStart(48,'0'),at:Date.now()}))
    },
    writeFiles:async rows=>{
      const {id,n:seq,value}=JSON.parse(rows[0].content)
      assert.equal(seq,n+1)
      assert.equal(id,String(seq).padStart(48,'0'))
      if(value==='verify'){
        proof={run,n:seq,id:mode==='wrongProof'?'2'.repeat(48):id,at:Date.now()}
        verified=true
        log.push('proof')
        return
      }
      if(steps[n]==='attached')assert.deepEqual(value,packet)
      else assert.equal(value,true)
      if(steps[n]==='upload'){
        assert(verified)
        assert(rows[0].path.endsWith('-final'))
        log.push('upload')
      }
      n++
    }
  }
  return coordinate({box,run,packet,guard,viewer:async()=>{log.push('ticket');return true},
    progress:async stage=>{log.push(stage);return true},grant:async()=>({}),current:()=>active,signal:AbortSignal.timeout(2000)})
}
test('private sender checks original upload twice and gates the receipt',async()=>{
  const log=[]
  assert.deepEqual(await play(normal,'ok',log),accepted)
  assert.deepEqual(log,['ticket','transfer','form','fill','answers','proof','upload','attached','checking','application'])
})
for(const mode of ['changed','wrongProof','lost','skip','repeat','blocked','early','order']){
  test('private sender denies '+mode,async()=>{
    const log=[]
    await assert.rejects(play(mode==='early'?normal.slice(0,2):mode==='order'?['ready','upload']:normal,mode,log),/Delivery stopped/)
    if(mode!=='blocked')assert(!log.includes('upload'))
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
    const result=await play(normal.slice(0,6),'ok',[],{reason:'uncertain',stop})
    assert.deepEqual(result,{reason:'uncertain'})
  }
  await assert.rejects(play(normal,'lost',[]))
  assert.deepEqual(records,[
    'attachment_network','resource_timeout','application_authorization_timeout',
    'application_button_scrolling','application_hover_lost','application_target_timeout',
    'application_button_moving','application_button_blocked','application_button_disabled',
    'application_click_off_target','application_click_multiple',
    'channel_after_upload','channel_after_upload','channel_after_upload','channel_after_upload',
    'channel_upload_reply'
  ].map(s=>['Greenhouse delivery stopped',s]))
})
