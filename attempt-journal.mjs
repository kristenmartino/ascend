import {afterEight} from './release-window.mjs'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {destination,packet,reviewCommitment} from './delivery.mjs'
import {keys,sharedIssue} from './history-check.mjs'
import {currentProof} from './screening.mjs'

const fail=()=>{throw Error('Receipt storage unavailable')}
const key=value=>createHash('sha256').update(value).digest('hex')
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value)
const plain=value=>JSON.parse(JSON.stringify(value))
function sameEvent(saved,entry){
  return saved?.event_id===entry.event_id&&saved.run_id===entry.run_id&&saved.kind===entry.kind&&
    saved.seq===entry.seq&&saved.destination===entry.destination&&saved.payload&&isDeepStrictEqual(plain(saved.payload),plain(entry.payload))
}

// Reconstruct the exact reviewed packet from the proposed job. SQL independently
// compares that entire job and workspace to the locked, already approved version.
async function reviewed(data,{payload:s,destination:url}){
  const {run,version:v,reviewedAnswers:answers,screenAt:at,letter}=s
  const job=data.jobs.find(j=>j.id===s.id)
  const docs=packet(job,run.email)
  const contact={first:docs.first,last:docs.last,email:docs.email,phone:docs.phone}
  if(destination(job)?.url!==url||url!==run.url||sharedIssue(data,job)||
    !isDeepStrictEqual(s.identity,keys(job))||!isDeepStrictEqual(contact,s.contact)||
    !isDeepStrictEqual(job.versions.at(-1),v)||!currentProof({answers,at,digest:run.screenDigest}))return false
  if(run.version!==docs.version)return false
  return s.reviewDigest===await reviewCommitment(job,docs,{digest:run.screenDigest,at,letter,answers},url)
}

// Server only. Per request, first verify the caller and read the workspace and
// full private history under that caller's RLS session. Never accept client events.
export function journal(base,apiKey,token,request=fetch,timeout=()=>4000,member=()=>null){
  // A recovery read or a lost reservation response must never arm a send.
  // The database separately enforces one use across processes.
  // A fresh send needs the full 90s handler budget plus 15s skew margin.
  // Account tokens and result readback retain their separate validity checks.
  const canFinish=(now=Date.now())=>Number.isFinite(expires)&&expires>now+105000
  let pending,clock,expires
  function delivery(member_id){
    if(!apiKey||!token||apiKey===token||!member_id||member_id!==member())fail()
    if(typeof token==='object'){
      if(!uuid(member_id)||!['delivery','recovery'].includes(token.mode)||
         !Number.isSafeInteger(token.expires)||token.expires<=Date.now()||typeof token.call!=='function')fail()
      expires=token.expires
      return token.mode==='delivery'
    }
    // Gateway authenticates the signature. Fail closed on role confusion before transmission.
    let claims
    if(typeof token!=='string'||!/^[-A-Za-z0-9_]+\.[-A-Za-z0-9_]+\.[-A-Za-z0-9_]+$/.test(token))fail()
    try{claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString())}catch{fail()}
    if(!Number.isSafeInteger(claims?.exp)||claims.exp<=Date.now()/1000)fail()
    expires=claims.exp*1000
    if(!Number.isSafeInteger(expires))fail()
    if(claims.role==='ascend_recovery'&&uuid(member_id)&&claims.sub===member_id)return false
    if(claims.role!=='ascend_delivery'||!uuid(member_id)||claims.sub!==member_id)fail()
    return true
  }
  async function call(operation,body,mark){
    delivery(body.member_id)
    try{
      if(typeof token==='object')return await token.call(operation,body,timeout(),mark)
      const response=await request(base+'/rest/v1/rpc/'+operation,{
        method:'POST',cache:'no-store',redirect:'error',
        headers:{apikey:apiKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify(body),signal:AbortSignal.timeout(timeout())
      })
      if(!response.ok)fail()
      const rows=await response.json()
      if(!Array.isArray(rows)||rows.length>1)fail()
      return rows[0]
    }catch{fail()}
  }
  return {
    recovery:()=>!delivery(member()),
    canPost:()=>!!clock&&canFinish(),
    async pin(){
      const member_id=member()
      if(!delivery(member_id)||!canFinish())fail()
      const row=await call('delivery_pin',{member_id})
      if(!uuid(row?.pin))fail()
      return row.pin
    },
    async eligible(attempt){
      const member_id=member()
      if(!delivery(member_id)||typeof token!=='object'||!uuid(attempt)||!canFinish())return false
      return (await call('rechecked_current',{member_id,attempt}))?.eligible===true
    },
    async reserve(member_id,expected,proposed,event,pin,rechecked=false){
      if(!delivery(member_id)||!canFinish()||!uuid(pin)||!Number.isSafeInteger(expected)||event?.kind!=='start')fail()
      try{if(!await reviewed(proposed,event))fail()}catch{fail()}
      const entry={...event,destination:key(event.destination)}
      const row=await call(rechecked?'reserve_rechecked':'reserve_delivery',{member_id,expected,proposed,entry,pin})
      if(!row)return null
      if(!sameEvent(row,entry))fail()
      pending=plain(row)
      return row
    },
    // The applicant-only deferred path receives no reusable pin. All three
    // writes commit together. Failure after entering the RPC is ambiguous.
    async startUpload(member_id,expected,proposed,event,enter,mark=()=>{}){
      if(!delivery(member_id)||!canFinish()||(![68,70,73].includes(expected)&&!(afterEight(expected)&&event.seq===24&&event.payload?.decisionId&&event.payload?.previousResult&&event.payload?.retryOf))||event.kind!=='start'||
        !await reviewed(proposed,event))fail()
      const entry={...event,destination:key(event.destination)}
      if(!canFinish()||!enter())fail()
      const row=await call('deferred_start',{member_id,expected,proposed,entry},mark)
      mark(row===undefined?'declined':'readback')
      if(!sameEvent(row?.reservation,entry)||row?.authorized!==true)fail()
      const ms=row.dispatch_ms, now=Date.now()
      if(!Number.isSafeInteger(ms)||Math.abs(ms-now)>15000||!canFinish(Math.max(now,ms)))fail()
      clock={issued:plain(row.reservation),ms,observed:performance.now()}
      return row.reservation
    },
    async dispatch(start){
      const member_id=member()
      if(!delivery(member_id)||start?.kind!=='start'||!uuid(start.run_id)||!uuid(start.event_id))fail()
      const issued=pending
      pending=undefined
      if(!issued||!sameEvent(start,issued)||!canFinish())return false
      const ids={member_id,attempt:start.run_id,evidence:start.event_id}
      const row=await call('authorize_delivery',ids)
      const observed=performance.now()
      const ms=row?.dispatch_ms, now=Date.now()
      if(row?.authorized!==true||!Number.isSafeInteger(ms)||
        Math.abs(ms-now)>15000||!canFinish(Math.max(now,ms))||!Number.isFinite(Date.parse(issued.payload.run.at)))return false
      // Capture once at acknowledgment. The monotonic clock cannot be displaced
      // by a worker wall-clock correction after dispatch.
      clock={issued,ms,observed}
      return true
    },
    resultTime(start){
      if(!clock||!sameEvent(start,clock.issued))fail()
      const {ms,observed}=clock
      clock=undefined
      const elapsed=Math.floor(performance.now()-observed)
      if(!Number.isSafeInteger(elapsed)||elapsed<0)fail()
      const workerAt=new Date().toISOString()
      const at=new Date(ms+elapsed).toISOString()
      return {at,workerAt,dispatchMs:ms}
    },
    async project(member_id,expected,proposed,evidence){
      const op=delivery(member_id)?'project_reserved':'project_delivery'
      const row=await call(op,{member_id,expected,proposed,evidence})
      return row?.revision===expected+1
    },
    async head(url){
      const member_id=member()
      return call(delivery(member_id)?'delivery_head':'recovery_head',{member_id,target:key(url)})
    },
    async start(attempt){
      const member_id=member()
      return call(delivery(member_id)?'delivery_start':'recovery_start',{member_id,attempt})
    },
    async insert(event,expected){
      const entry={...event,destination:key(event.destination)}
      const member_id=member()
      if(delivery(member_id)){
        if(event.kind!=='result')fail()
        const row=await call('delivery_result',{member_id,entry})
        if(row&&!sameEvent(row,entry))fail()
        return row
      }
      // Recovery may read server receipts and record decisions, never create receipts.
      if(event.kind!=='decision'||!Number.isInteger(expected))fail()
      return (await call('decide_delivery',{member_id,expected,entry}))??null
    }
  }
}
export async function append(log,previous,run,kind,payload,expected){
  const event={destination:run.url,seq:(previous?.seq??0)+1,event_id:crypto.randomUUID(),
    run_id:run.id,kind,payload}
  const ours=saved=>sameEvent(saved,event)||sameEvent(saved,{...event,destination:key(run.url)})
  for(let n=0;n<3;n++){
    try{
      const saved=await log.insert(event,expected)
      if(kind==='decision'&&saved===null)return null
      if(ours(saved))return saved
      // A temporary empty result must not exhaust all three writes in one
      // instant. Retry only storage of the same immutable outcome, never Apply.
      if(!saved&&kind==='result'&&payload.dispatchMs!=null&&n<2){
        await new Promise(resolve=>setTimeout(resolve,n===0?40:120))
      }
    }catch{
      // A lost HTTP response can mean commit succeeded. Only accept our own event.
      try{
        const saved=await log.head(run.url)
        if(ours(saved))return saved
        if(saved?.seq>=event.seq)break
      }catch{}
    }
  }
  throw Error('Receipt storage unavailable')
}
