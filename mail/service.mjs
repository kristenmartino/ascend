import {requireThat as need} from '../review/material.mjs'
import {joinCareer} from '../career.mjs'
import {readHistoryRows,historyItems} from '../history/prior.mjs'
import {workspaceStore} from '../application-service.mjs'
import {reviewInbox} from './history.mjs'
import {matchesRecipient} from '../signed-materials.mjs'
import {viewerParent} from '../viewer-state.mjs'
import {vault} from './vault.mjs'
import {delegated} from './delegated.mjs'

export const callback=viewerParent+'/api/outlook'
const cookieName='__Host-ascend-mail'
const cookie=(value,seconds)=>cookieName+'='+value+'; Secure; HttpOnly; SameSite=None; Path=/; Max-Age='+seconds

export async function applicant(config,auth){
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  need(base&&key&&typeof auth==='string'&&/^Bearer [\w.-]+$/.test(auth),'identity')
  const store=workspaceStore(base,key,auth)
  const email=await store.account()
  need(store.owner()===config.owner&&await matchesRecipient(email),'identity')
  return async(trace=()=>{})=>{
    trace('history')
    const history=await readHistoryRows(base,key,auth,config.owner)
    historyItems(config.owner,history,history.length)
    trace('workspace')
    const {data}=await store.read()
    need(data.applicationEmail?.toLowerCase()===config.mailbox,'identity')
    trace('archive')
    const records=history.map(r=>({key:r.record_key,rev:r.revision,data:JSON.parse(r.payload)}))
    return joinCareer(records,data.jobs,data.weights,new Date().toISOString().slice(0,10))
  }
}

export async function inspectMail({config,hub,reader,record,now=Date.now()}){
  const notes=record.notes??{}
  const authorized=new Map(Object.entries(config.senders??{}).map(([k,v])=>[k,new Set(v)]))
  const since=Math.max(now-30*86400000,(record.scanned??now-7*86400000)-3600000)
  const result=await reviewInbox({hub:{...hub,ready:true,owner:config.owner,get:k=>notes[k]??hub.get(k)},
    mail:reader,senders:authorized,since,until:now})
  for(const {key,data} of result.privateChanges)notes[key]=data
  record.changed=result.changed
  record.notes=notes
  record.scanned=now
  // Keep unresolved messages across incremental reads, including overlaps.
  const queue=new Map((record.queue||[]).filter(item=>item.at>=now-30*86400000).map(item=>[item.id,item]))
  for(const item of result.review)queue.set(item.id,item)
  record.queue=[...queue.values()].sort((a,b)=>b.at-a.at).slice(0,500)
  record.review=record.queue.length
}

// The callback accepts only Microsoft's form post bound to the initiating
// browser. The cookie and authorization code are never returned to the app.
export async function service(req,config,{authorize=applicant,transaction=vault,provider=delegated,trace=()=>{}}={}){
  need(req.method==='POST'&&config?.redirectUri===callback&&config.owner&&config.mailbox,'session')
  const type=req.headers['content-type']?.split(';')[0]
  if(type==='application/x-www-form-urlencoded'){
    need(req.headers.origin==='https://login.microsoftonline.com','origin')
    const {state,code}=req.body
    const binding=req.cookies?.[cookieName]
    need(binding&&code&&state,'session')
    await transaction(config,record=>provider({config}).finish(record,{state,code,cookie:binding}))
    return {cookie:cookie('',0),finished:true}
  }
  need(type==='application/json'&&req.headers.origin===viewerParent&&req.headers['sec-fetch-site']==='same-origin','origin')
  const action=req.body?.action
  need(['connect','check','status','disconnect','pause','resume'].includes(action),'action')
  trace('account')
  const load=await authorize(config,req.headers.authorization)
  trace('history')
  const hub=action==='check'?await load(trace):null
  trace('storage')
  return transaction(config,async record=>{
    if(action==='disconnect'){
      for(const key of Object.keys(record))delete record[key]
      return {cookie:cookie('',0),data:{connected:false}}
    }
    if(action==='connect'){
      const start=await provider({config}).start(record)
      return {cookie:cookie(start.cookie,600),data:{url:start.url}}
    }
    if(action==='pause'||action==='resume'){
      need(record.cache,'sign_in_required')
      record.paused=action==='pause'
    }
    if(action==='check'){
      // Deliberately verify renewal on the first independent read after consent.
      trace('reader')
      const reader=await provider({config,trace}).reader(record,!record.scanned)
      trace('matching')
      await inspectMail({config,hub,reader,record})
      delete record.problem
      trace('save')
    }
    return {data:{connected:!!record.cache,paused:!!record.paused,automatic:record.automatic,problem:record.problem,scanned:record.scanned,changed:record.changed,review:record.review,unassigned:record.queue?.filter(x=>x.reason!=='sender').map(({at,kind})=>({at,kind})),notes:record.notes??{}}}
  })
}
