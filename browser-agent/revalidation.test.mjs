import assert from 'node:assert/strict'
import test from 'node:test'
import {randomUUID} from 'node:crypto'
import {hash} from '../review/material.mjs'
import {historyItems} from '../history/prior.mjs'
import {approvedDraft} from './approval.mjs'

async function fixture(){
 const email='test@example.invalid',owner=randomUUID(),sid=randomUUID(),key=randomUUID()
 const bytes=Buffer.from('%PDF-test')
 const materials={status:'draft',company:'Example',title:'Analyst',reqId:'R1',
   url:'https://fiction.wd2.myworkdayjobs.com/en-US/External/job/Remote/Analyst_R1',
   documents:{resume:{name:'r.pdf',bytes:bytes.length,sha256:hash(bytes)}}}
 const raw=Buffer.from(JSON.stringify({owner:hash(email),materials,answers:[{label:'City',value:'Test'}],
   files:{'r.pdf':bytes.toString('base64')},review:'checked'}))
 const id=hash(raw),ready={state:'ready',shape:hash('form'),email,count:0,account:randomUUID(),generation:randomUUID()}
 const calls=[]
 let clock=Date.now(),issued=false,starts=0
 const workspace={revision:20,data:{applicationEmail:email,automatedSubmissionsPaused:false,jobs:[]}}
 const opts={owner,sid,email,expires:clock+1800000,key,now:()=>clock,signal:new AbortController().signal,
  library:{read:async()=>raw},store:{read:async()=>workspace,history:async()=>historyItems(owner,[],0)},
  channel:{begin:async fn=>fn(async(_s,_who,_sid,_id,_rev,_run,op)=>{
    calls.push(op)
    if(op==='claim'){assert(!issued);issued=true}
    return [{result:op==='check'?issued?{state:'stopped'}:{...ready}:{state:op==='claim'?'claimed':'stopped'}}]
  })},execute:async()=>{starts++}}
 const check=await approvedDraft({id,action:'check'},opts)
 assert.equal(check.state,'ready')
 const send={id,action:'approve-once',ticket:check.ticket}
 return {calls,ready,workspace,opts,send,starts:()=>starts,advance:n=>{clock+=n},run:()=>approvedDraft(send,opts)}
}

for(const ms of [0,300000,360000])test('same-click readiness with unchanged review at '+ms+'ms',async()=>{
 const f=await fixture()
 f.advance(ms)
 assert.deepEqual(f.calls,['check'])
 assert.equal((await f.run()).state,'stopped')
 assert.equal(f.starts(),1)
 assert.equal((await f.run()).state,'stopped')
 assert.equal(f.starts(),1)
 assert.equal(f.calls.filter(op=>op==='claim').length,1)
})
for(const [what,change] of Object.entries({
 session:f=>f.opts.sid=randomUUID(), workspace:f=>f.workspace.revision++,
 account:f=>f.ready.account=randomUUID(), form:f=>f.ready.shape=hash('different'),
 history:f=>f.ready.generation=randomUUID(), stamp:f=>f.send.ticket.until++,
 signature:f=>f.send.ticket.seal='0'.repeat(64), missing:f=>delete f.send.ticket,
 login:f=>f.advance(1500000), duplicate:f=>f.ready.state='history',
 priorStop:f=>f.ready.state='stopped', uncertain:f=>f.ready.state='unknown',
 confirmed:f=>f.ready.state='confirmed', pause:f=>f.ready.state='held',
 newVersion:f=>f.ready.state='changed', unavailable:f=>f.ready.state='unmapped',
 duringHistory:f=>{const old=f.opts.store.history;f.opts.store.history=async()=>{f.ready.shape=hash('replacement');return old()}}
}))test('expired review cannot start after '+what,async()=>{
 const f=await fixture()
 f.advance(360000);change(f)
 const result=await f.run()
 assert(!['ready','claimed'].includes(result.state))
 assert(!f.calls.includes('claim'))
 assert.equal(f.starts(),0)
})
