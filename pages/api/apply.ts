import {attendedSender} from '../../delivery-session.mjs'
import {deliverInBrowser} from '../../browser-delivery.mjs'
import {viewerParent} from '../../viewer-state.mjs'
import {completeInView} from '../../completion-server.mjs'
import {media} from '../../completion-view.mjs'
import {receiptSyncHold,canRecover} from '../../recovery-policy.mjs'
import type {NextApiRequest,NextApiResponse} from 'next'
import {otherApplicationsHeld,submissionHold,pauseMessage,workspacePaused} from '../../submission-pause.mjs'
import {deliverSingle,reconcile,workspaceStore} from '../../application-service.mjs'
import {requestBudget} from '../../delivery-budget.mjs'
import {submitApplication,inspectDirect,inspectAttended} from '../../employer-browser.mjs'

import {releaseStore,windowRequest} from '../../release-service.mjs'
import {sharedStore} from '../../shared-service.mjs'
import {connection} from '../../journal-connection.mjs'
import {matchesRecipient} from '../../signed-materials.mjs'

export const config={api:{bodyParser:{sizeLimit:'4kb'}},maxDuration:120}

export default async function handler(req:NextApiRequest,res:NextApiResponse){
  res.setHeader('Cache-Control','private, no-store')
  if(req.method!=='POST'){
    res.setHeader('Allow','POST')
    return res.status(405).end()
  }
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const auth=req.headers.authorization
  if(!base||!key||!auth||!/^Bearer [A-Za-z0-9_.-]+$/.test(auth))return res.status(401).end()
  const recovery=['sync-receipt','resolve-attempt'].includes(req.body?.intent)
  if(req.headers['sec-fetch-site']==='cross-site'||req.headers['content-type']?.split(';')[0].trim()!=='application/json'||
     (!recovery&&req.body?.intent!=='apply-now')||typeof req.body.id!=='string')return res.status(400).end()

  // Retire the exception route, even for stale clients. No inspection
  // header can fall through to a write, including when it is malformed.
  if(submissionHold||recovery&&receiptSyncHold||req.headers['x-ascend-one']!==undefined)
    return res.status(423).json({error:pauseMessage})
  const review=req.headers['x-ascend-review']
  const browser=req.headers['x-ascend-browser']
  const phase=review==='check'?'check':'send'
  const scoped=!recovery&&windowRequest(req.body,phase)
  if(review!==undefined&&(!scoped||review!=='check'||browser!==undefined)||
     browser!==undefined&&!scoped||scoped&&phase==='send'&&
       (req.headers.accept!==media||browser!=='attended-v1'||req.headers.origin!==viewerParent))
    return res.status(409).end()
  if(!recovery&&(req.body.approval!=='approve-and-apply'||!['single','rechecked'].includes(req.body.scope)))
    return res.status(400).end()
  const origin=process.env.ASCEND_APPLICATION_ORIGIN
  if(!origin||!origin.startsWith('https://')||req.headers.origin!==origin||
     req.headers['sec-fetch-site']!=='same-origin')return res.status(403).end()
  // Other destinations and legacy sends remain on hold, even on a stale client.
  if(otherApplicationsHeld&&!recovery&&!scoped)return res.status(423).json({error:'This application is on hold.'})
  const delivery=process.env.ASCEND_DELIVERY_DB, recoveryDb=process.env.ASCEND_RECOVERY_DB
  if(!delivery||!recoveryDb||delivery===recoveryDb)return res.status(503).end()
  const budget=requestBudget(undefined,scoped)
  let channel
  try{
    channel=connection(base,recovery?'recovery':'delivery',recovery?recoveryDb:delivery)
    const store=workspaceStore(base,key,auth,fetch,channel,budget)
    let actor
    try{actor=await store.account()}catch{return res.status(401).end()}
    const self=await matchesRecipient(actor)
    if(scoped){
      if(!self||req.body.email!==actor)return res.status(403).end()
      try{
        const claim=await releaseStore(store,req.body,phase,actor,channel,budget)
        if(phase==='check')return res.status(200).json({ready:claim.ready===true})
        const submit=attendedSender(deliverInBrowser,claim.viewerOwner)
        return await completeInView(res,submit,(send:any)=>
          deliverSingle(claim,req.body,actor,send,budget,store.owner(),inspectAttended))
      }catch{return res.status(409).end()}
    }
    if(!self&&(recovery||req.body.scope!=='single'))return res.status(403).end()
    const data=(await store.read())?.data
    if(recovery?!canRecover(data):workspacePaused(data))return res.status(423).json({error:pauseMessage})
    const original=data?.jobs?.find(job=>job.id===req.body.id)
    if(!recovery&&req.body.scope==='single'&&(!self||original?.versions?.at(-1)?.approvedBy!==actor)){
      try{
        const delegated=await sharedStore(store,req.body,actor,channel,budget)
        if(!await matchesRecipient(delegated.shared.applicant))return res.status(403).end()
        const result=await deliverSingle(delegated,req.body,actor,submitApplication,budget,delegated.owner(),inspectDirect)
        return res.status(result.status).json(result)
      }catch{return res.status(409).end()}
    }
    // Reconciliation gets no browser or sender. Every call checks the original authenticated owner.
    const result=recovery?await reconcile(store,req.body,actor):
      await deliverSingle(store,req.body,actor,submitApplication,budget,store.owner(),inspectDirect)
    return res.status(result.status).json(result)
  }catch{
    return res.status(503).end()
  }finally{await channel?.close()}
}
