// An applicant can read only the journal entry for the current saved attempt.
// Blank sessions are separate. A trusted attended host may focus an existing
// prompt on a running attempt, never an uncertain or completed attempt.
import {viewerParent,viewerReply} from './viewer-state.mjs'
import {frameKey,viewMode,viewCommand,viewReply} from './reading-state.mjs'
import {sessionForBrowser} from './browser-owner.mjs'
import {attendedBinding} from './attended-window.mjs'
import {promptKey,validWindow} from './attended-state.mjs'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {submissionHold} from './submission-pause.mjs'
import {receiptSyncHold} from './recovery-policy.mjs'
import {destination,packet,reviewCommitment} from './delivery.mjs'
import {matchesRecipient} from './signed-materials.mjs'
import {workspaceStore,validReceipt} from './application-service.mjs'
import {keys} from './history-check.mjs'
import {requestBudget} from './delivery-budget.mjs'
import {connection} from './journal-connection.mjs'
import {boardMatches,reviewedQuestions} from './greenhouse-menus.mjs'
import {inspectHeldBoard} from './supervised-inspection.mjs'

import {browserAction,browserModes,browserResult} from './browser-state.mjs'

const closed={status:423},denied={status:403}
function allowed(input){
  if(!input||typeof input.id!=='string'||!input.id||input.id.length>128||
    typeof input.attemptId!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(input.attemptId)||
    input.version!==2||!Number.isSafeInteger(input.revision)||input.revision<0)return false
  if(viewMode(input.action)){
    const {id,attemptId,version,revision,...command}=input
    return viewCommand(command)
  }
  if(input.action==='attended-focus')return promptKey(input.promptId)&&
    Object.keys(input).sort().join()==='action,attemptId,id,promptId,revision,version'
  return Object.keys(input).sort().join()===(
    input.action==='inspect'||browserAction(input.action)?'action,attemptId,id,revision,version':'attemptId,id,revision,version')
}

async function readAttempt(job,actor,log,pin){
  const v=job.versions?.at(-1),form=v?.reviewedForm,r=job.dispatch
  const target=destination(job)
  if(!r?.id||r.by!==actor||r.email!==actor||'initiatedBy' in r||r.version!==2||
    job.status!=='Approved'||v?.number!==2||v.approvedBy!==actor||!v.approvedAt||
    target?.provider!=='greenhouse'||target.url!==r.url||job.url!==r.url||
    !Array.isArray(job.attemptIds)||job.attemptIds.at(-1)!==r.id||
    new Set(job.attemptIds).size!==job.attemptIds.length||form?.jobId!==job.id||
    form.version!==v.number||form.letter!==false||form.digest!==reviewedQuestions||
    r.screenDigest!==form.digest||r.answerCount!==6||!Array.isArray(form.answers)||form.answers.length!==6||
    !['running','uncertain','manual'].includes(r.state)||log.recovery()!==true)return
  const docs=packet(job,r.email)
  const start=await log.start(r.id)
  const dest=createHash('sha256').update(r.url).digest('hex')
  const s=start?.payload
  const {state,reason,letter,finishedAt,...original}=r
  if(start?.kind!=='start'||start.run_id!==r.id||!start.event_id||start.destination!==dest||
    !Number.isSafeInteger(start.seq)||start.seq<1||s?.id!==job.id||!same(s.run,{...original,state:'running'})||
    !same(s.version,v)||!same(s.identity,keys(job))||s.description!==job.description||
    s.descriptionKind!==job.descriptionKind||!same(s.reviewedAnswers,form.answers)||s.letter!==false||
    !same(s.contact,{first:docs.first,last:docs.last,email:docs.email,phone:docs.phone})||
    s.reviewDigest!==await reviewCommitment(job,docs,{digest:form.digest,answers:form.answers,
      letter:false,at:s.screenAt},r.url))return
  const event=await log.head(r.url)
  if(!event?.event_id||event.run_id!==r.id||event.destination!==dest)return
  if(event.kind==='start'){
    if(!same(start,event)||state!=='running')return
    if(pin){pin.start=start.event_id;pin.digest=s.reviewDigest}
    return 'waiting'
  }
  if(event.kind==='decision')return 'unverified'
  if(event.kind!=='result'||event.event_id===start.event_id||event.seq!==start.seq+1)return
  const p=event.payload,o=p?.outcome
  if(!o?.reason||!Number.isFinite(Date.parse(p.at)))return
  if(state!=='running'&&(p.at!==finishedAt||o.reason!==reason||o.letter!==letter))return
  if(pin&&o.reason==='uncertain'&&state==='uncertain'){
    pin.start=start.event_id
    pin.head=event.event_id
    pin.digest=s.reviewDigest
  }
  if(o.reason!=='confirmed')return 'unverified'
  // Only the server's durable, verified result is affirmative. The journal
  // stores answer pairs, not the employer HTML, challenge or raw receipt.
  // The worker timestamps are observations only. The recovery channel
  // returns the committed database start and result. Order dispatch and
  // the anchored result exclusively against those records, in milliseconds.
  const recorded=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(value)
    ?Date.parse(value):NaN
  const begin=recorded(start.recorded_at),end=recorded(event.recorded_at),resultAt=recorded(p.at)
  if(state!=='running'||!Number.isFinite(recorded(r.at))||!Number.isFinite(recorded(p.workerAt))||
    !Number.isSafeInteger(p.dispatchMs)||!(begin<=p.dispatchMs&&p.dispatchMs<=resultAt&&resultAt<=end)||
    o.contact?.length!==4||!Array.isArray(o.responses)||
    !validReceipt(o,s,o.responses.map(pair=>pair?.question)))return 'unverified'
  return 'confirmed'
}

export async function statusOnly(input,store,applicant=matchesRecipient,inspect=inspectHeldBoard,host=null){
  if(!submissionHold||!receiptSyncHold||store.held!==true||!allowed(input))return closed
  let cleanup
  try{
    const actor=await store.account(),owner=store.owner()
    if(!owner||!actor||!store.candidate(owner)||!await applicant(actor))return denied
    const row=await store.read()
    if(row?.revision!==input.revision||row.data?.automatedSubmissionsPaused!==true)return closed
    const jobs=row.data.jobs.filter(j=>j.id===input.id)
    if(jobs.length!==1)return closed
    const job=jobs[0]
    // The viewer identifies the attempt it originally opened. Read the ID only
    // from the authenticated workspace and stop on a stale or replaced record.
    if(job.dispatch?.id!==input.attemptId)return closed
    const reading=viewMode(input.action)
    const viewer=!!reading&&input.action.startsWith('viewer-')
    const live=!!reading&&input.action.startsWith('live-')
    const mode=reading||(browserAction(input.action)?browserModes[input.action]:null)
    let session
    const focus=input.action==='attended-focus'
    const attached=!!host?.project&&typeof host.attended==='function'&&
      boardMatches(job.url,host.board)&&job.dispatch.state==='running'&&!mode&&input.action!=='inspect'
    if(focus&&!attached)return closed
    const inspecting=input.action==='inspect'
    const pin=mode||attached||inspecting?{}:null
    const tracking=await readAttempt(job,actor,store.log,pin)
    if(!tracking)return closed
    const result={status:200,held:true,receiptPaused:true,prior:true}
    if(attached&&tracking==='waiting'){
      const binding=attendedBinding({project:host.project,owner,id:input.id,revision:input.revision,
        version:input.version,attemptId:input.attemptId,...pin})
      const view=await host.attended({binding,...(focus?{promptId:input.promptId}:{})})
      if(view!==null){
        if(!validWindow(view))return closed
        result.attended=view.stage==='prompt'?{stage:'prompt',promptId:view.promptId}:{stage:view.stage}
      }
    }else if(focus)return closed
    else if(mode){
      const probe=viewer&&mode==='check'
      const operation=probe?host?.proof:viewer?host?.viewer:live?host?.live:reading?host?.view:host?.run
      if(!host?.project||!pin.start||!pin.head||tracking!=='unverified'||job.dispatch.state!=='uncertain'||
        !boardMatches(job.url,host.board)||typeof operation!=='function')return closed
      const {url,title,company,reqId}=job
      if(![url,title,company,reqId].every(x=>typeof x==='string'&&x.trim()))return closed
      if(reading){
        session=host.sessionBinding()
        if(!frameKey(session)||host.disconnected?.())return closed
      }
      const scope=viewer?['ascend.viewer.v1',session]:live?['ascend.live-blank.v1',session]:reading?['ascend.sealed-form.v1',session]:['ascend.blank.v1']
      const binding=createHash('sha256').update(JSON.stringify([...scope,host.project,owner,
        input.id,input.revision,input.version,input.attemptId,pin.start,pin.head,pin.digest])).digest('hex')
      const invoke=mode=>{
        const options={mode,binding,job:{url,title,company,reqId}}
        if(probe)return operation.call(host,{binding,job:options.job})
        const command=mode==='scroll'?{...options,frame:input.frame,direction:input.direction}:options
        return operation.call(host,command)
      }
      // Compensate for a failed open or ticket renewal using the original
      // binding. Never close a different session after an account switch.
      if(mode==='open'||viewer&&mode==='renew')cleanup=()=>invoke('close')
      const value=await invoke(mode)
      if(probe){
        // No access renewal, material transfer or fallback to opening a browser.
        // Keep the document nonce and all worker diagnostics off the client.
        if(value?.state==='attached'&&frameKey(value.documentId)&&
           Object.keys(value).sort().join()==='documentId,origin,state'){
          result.viewer={state:'held',origin:value.origin}
        }else if(value?.state==='unavailable'&&Object.keys(value).join()==='state'){
          result.viewer={state:'unavailable'}
        }else return closed
        if(!viewerReply(result.viewer,mode))return closed
      }else if(viewer){
        if(!viewerReply(value,mode))return closed
        result.viewer=value
      }else if(reading){
        if(!viewReply(value,mode,input.frame,live))return closed
        if(live)result.live=value
        else result.view=value
      }else{
        if(!browserResult(input.action,value))return closed
        result.browser=value
      }
    }else if(inspecting){
      if(!pin.start||!pin.head||tracking!=='unverified'||job.dispatch.state!=='uncertain')return closed
      const {url,title,company,reqId}=job
      const value=await inspect({url,title,company,reqId})
      if(!['matched','changed','unavailable','verification','human','email','login'].includes(value))return closed
      result.inspection=value
    }
    if(await store.account()!==actor||store.owner()!==owner||!store.candidate(owner))return denied
    const latest=await store.read()
    if(latest?.revision!==input.revision||latest.data?.automatedSubmissionsPaused!==true||
      !same(latest.data.jobs.filter(j=>j.id===input.id),jobs))return closed
    if(mode||inspecting||attached&&tracking==='waiting'){
      const latestPin={}
      const latestTracking=await readAttempt(job,actor,store.log,latestPin)
      if(attached&&tracking==='waiting'&&['confirmed','unverified'].includes(latestTracking)){
        delete result.attended
        return {...result,tracking:latestTracking}
      }
      if(latestTracking!==tracking||!same(pin,latestPin)||
        reading&&(host.sessionBinding()!==session||host.disconnected?.()))return closed
      cleanup=null
    }
    return {...result,tracking}
  }catch{return closed}
  finally{
    if(cleanup)try{await cleanup()}catch{/* The isolated page also has a hard lifetime. */}
  }
}

// The channel's only capabilities here are the two member-bound reads.
export function readChannel(get){
  return {mode:'recovery',get expires(){return get().expires},call(op,...args){
    if(op!=='recovery_start'&&op!=='recovery_head')throw Error('Read only')
    return get().call(op,...args)
  }}
}
// The host can read or focus a running window only for its original sign-in.
export function statusHandler(attachedForRequest){
  return async (req,res)=>serve(req,res,attachedForRequest)
}
export default statusHandler(async command=>(await import('./private-attended.mjs')).readAttended(command))
async function serve(req,res,attachedForRequest){
  res.setHeader('Cache-Control','private, no-store')
  if(req.method!=='POST')return res.status(405).end()
  const origin=process.env.ASCEND_APPLICATION_ORIGIN
  if(!origin?.startsWith('https://')||req.headers.origin!==origin||
    req.headers['sec-fetch-site']!=='same-origin'||req.headers['content-type']!=='application/json')return res.status(403).end()
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const auth=req.headers.authorization
  if(!base||!key||!/^Bearer [^\s]+$/.test(auth||''))return res.status(401).end()
  if(!allowed(req.body))return res.status(423).json(closed)
  if(req.body.action?.startsWith('viewer-')&&origin!==viewerParent)return res.status(403).end()
  let channel
  try{
    const reader=readChannel(()=>{
      const config=process.env.ASCEND_RECOVERY_DB
      if(!config||config===process.env.ASCEND_DELIVERY_DB)throw Error('Unavailable')
      return channel??=connection(base,'recovery',config)
    })
    const store=workspaceStore(base,key,auth,fetch,reader,requestBudget(undefined,browserAction(req.body?.action)||!!viewMode(req.body?.action)))
    const host={
      project:base,
      sessionBinding:()=>sessionForBrowser(base,store.owner(),auth),
      disconnected:()=>req.aborted||res.destroyed,
      proof:async options=>(await import('./viewer-delivery.mjs')).viewerProof(options),
      viewer:async options=>(await import('./viewer-browser.mjs')).viewerBrowser(options),
      live:async options=>(await import('./live-browser.mjs')).liveBrowser(options),
      view:async options=>(await import('./readonly-browser.mjs')).readOnlyBrowser(options),
      // Resolve only inside the verified, running, original-owner branch.
      attended:attachedForRequest?async command=>{
        const sessionBinding=sessionForBrowser(base,store.owner(),auth)
        return attachedForRequest({...command,sessionBinding})
      }:undefined,
      run:async options=>(await import('./hosted-browser.mjs')).heldBrowser(options)
    }
    const result=await statusOnly(req.body,store,matchesRecipient,inspectHeldBoard,host)
    return res.status(result.status).json(result)
  }catch{return res.status(403).end()}
  finally{await channel?.close()}
}
