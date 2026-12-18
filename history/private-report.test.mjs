import test from 'node:test'
import assert from 'node:assert/strict'
import {privateReport} from './private-report.mjs'

const request={op:'report',page:0,filter:{month:'',week:'',source:'',query:''}}
const denied={message:'History unavailable. Refresh and review.'}
function fixture(){
  const owner='member',id={uid:owner,sid:'session',role:'candidate',pair:'workspace'}
  const role={company:'Example',title:'Analyst',source:'Board'}
  const state={...id,owner,stamp:'epoch',revision:3,snapshot:'fixed',additions:[],
    records:[{owner,key:'h:past',revision:1,data:{...role,portal:'Submitted',
      recordId:'J',ref:'X',outcome:'Interview completed',created:'2026-01-15'}}],
    jobs:[{...role,owner,id:'J',status:'Applied',appliedOn:'2026-05-10'}],
    privateRows:[{owner,key:'n:a:J',data:{result:'Rejected',reply:'2026-05-20'}},
      {owner,key:'p:contact',data:{logs:[{type:'Sent',date:'2026-05-10'}]}}]}
  const events=['2026-05-11T04:00:00Z']
  const host={id,stamp:state.stamp,read:async()=>state,
    registry:(owner,key,revision)=>({owner,key,revision,confirmed:false,events:key==='a:J'?events:[]})}
  return {state,host,events}
}

test('one linked rejection keeps the verified dispute and interview, without any contact reply',async()=>{
  const f=fixture(),r=await privateReport(f.host,request)
  assert.deepEqual([r.total,r.interviews.n,r.overall.n,r.contacts.d,r.contacts.n,r.responseDays],[1,1,1,1,0,null])
  assert.deepEqual(r.months,[['Undated',1]])
  assert.equal(r.items[0].label,'Rejected')
  f.events.length=0
  assert.deepEqual(r.items[0].time.originals.events,['2026-05-11T04:00:00Z'])
})

test('a normal import and the supported private outcome vocabulary remain readable',async()=>{
  const {state,host}=fixture()
  state.records[0].data.outcome='Not assessed'
  for(const result of ['Unverified','Submitted','Human reply','Screen completed','Interview completed','Offer','Rejected','Closed']){
    state.privateRows[0].data.result=result
    const r=await privateReport(host,request)
    assert.equal(r.items[0].label,result)
    assert.equal(r.overall.n,Number(['Offer','Interview completed'].includes(result)))
  }
})

const changes={
  contact:f=>f.state.privateRows[1].data.logs.push({type:'Reply',date:'2026-05-11'}),
  note:f=>f.state.privateRows[0].data.result='Closed',
  sourceRevision:f=>f.state.records[0].revision++,
  workspaceRevision:f=>f.state.revision++,
  stamp:f=>f.state.stamp='new',
  pair:f=>f.state.pair='new',
  role:f=>f.state.role='helper',
  login:f=>f.state.sid='new',
  renewed:f=>f.state.sid=f.host.id.sid='renewed',
  hostOnly:f=>f.host.id.uid='changed',
  receipt:f=>f.events.push('2026-05-12'),
  sameDayReplacement:f=>f.events[0]='2026-05-11T05:00:00Z',
  receiptFlag:f=>f.host.registry=(owner,key,revision)=>({owner,key,revision,confirmed:true,events:[]})
}
for(const [name,change] of Object.entries(changes)){
  test('withhold after in-place change despite unchanged snapshot · '+name,async()=>{
    const f=fixture()
    let reads=0
    f.host.read=async()=>{
      if(++reads===2)change(f)
      return f.state
    }
    await assert.rejects(privateReport(f.host,request),denied)
    assert.equal(reads,2)
  })
}

test('an independent decision must be stable even when the report itself would be identical',async()=>{
  const {host}=fixture()
  let calls=0
  host.registry=(owner,key,revision)=>({owner,key,revision,confirmed:++calls>2,events:[]})
  await assert.rejects(privateReport(host,request),denied)
  assert.equal(calls,4)
})

test('incomplete source coverage, repeated private keys and invalid receipt types withhold',async()=>{
  for(const change of [f=>delete f.state.privateRows,f=>delete f.state.records,
    f=>delete f.state.jobs,f=>delete f.state.additions,f=>f.state.additions.push({}),
    f=>f.state.privateRows.push(f.state.privateRows[0]),f=>delete f.host.registry,
    f=>f.host.registry=async()=>({}),f=>f.events.push('not a timestamp'),
    f=>f.host.registry=(owner,key,revision)=>({owner,key,revision,confirmed:'false',events:[]}),
    f=>f.host.read=()=>{throw Error('internal details')}]){
    const f=fixture()
    change(f)
    await assert.rejects(privateReport(f.host,request),denied)
  }
})

test('only an exact report request may initiate a private read',async()=>{
  const {host}=fixture()
  let calls=0
  host.read=host.commit=()=>{calls++}
  for(const change of [{op:'open'},{op:'ask'},{op:'confirm'},{op:'export'},{op:'download'},
    {owner:'other'},{page:undefined},{registry:{}},{filter:{...request.filter,uid:'other'}}]){
    await assert.rejects(privateReport(host,{...request,...change}),denied)
  }
  assert.equal(calls,0)
})
