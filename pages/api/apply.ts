import {receiptSyncHold,canRecover} from '../../recovery-policy.mjs'
import type {NextApiRequest,NextApiResponse} from 'next'
import {submissionHold,pauseMessage,workspacePaused} from '../../submission-pause.mjs'
import {deliverSingle,reconcile,workspaceStore} from '../../application-service.mjs'
import {requestBudget} from '../../delivery-budget.mjs'
import {submitApplication,inspectDirect} from '../../employer-browser.mjs'

import {sharedStore} from '../../shared-service.mjs'
import {connection} from '../../journal-connection.mjs'
import {matchesRecipient} from '../../signed-materials.mjs'

export const config={api:{bodyParser:{sizeLimit:'4kb'}},maxDuration:90}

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

  // No network, authentication lookup, reconciliation or reservation under the release hold.
  if(submissionHold||recovery&&receiptSyncHold)return res.status(423).json({error:pauseMessage})
  const origin=process.env.ASCEND_APPLICATION_ORIGIN
  if(!origin||!origin.startsWith('https://')||req.headers.origin!==origin||
     req.headers['sec-fetch-site']!=='same-origin')return res.status(403).end()
  const delivery=process.env.ASCEND_DELIVERY_DB, recoveryDb=process.env.ASCEND_RECOVERY_DB
  if(!delivery||!recoveryDb||delivery===recoveryDb)return res.status(503).end()
  const budget=requestBudget()
  let channel
  try{
    channel=connection(base,recovery?'recovery':'delivery',recovery?recoveryDb:delivery)
    const store=workspaceStore(base,key,auth,fetch,channel,budget)
    let actor
    try{actor=await store.account()}catch{return res.status(401).end()}
    const self=await matchesRecipient(actor)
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
