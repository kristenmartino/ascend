import {receiptSyncHold,canRecover} from '../../recovery-policy.mjs'
import type {NextApiRequest,NextApiResponse} from 'next'
import {submissionHold,pauseMessage,workspacePaused} from '../../submission-pause.mjs'
import {deliverSingle,reconcile,workspaceStore} from '../../application-service.mjs'
import {requestBudget} from '../../delivery-budget.mjs'
import {submitApplication,inspectDirect} from '../../employer-browser.mjs'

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
  const secret=recovery?process.env.ASCEND_RECOVERY_TOKEN:process.env.ASCEND_DELIVERY_TOKEN
  if(!secret||secret===key||'Bearer '+secret===auth||
     process.env.ASCEND_RECOVERY_TOKEN===process.env.ASCEND_DELIVERY_TOKEN)return res.status(503).end()
  const budget=requestBudget()
  const store=workspaceStore(base,key,auth,fetch,secret,budget)
  let actor
  try{actor=await store.account()}catch{return res.status(401).end()}
  try{
    const data=(await store.read())?.data
    if(recovery?!canRecover(data):workspacePaused(data))return res.status(423).json({error:pauseMessage})
    // Reconciliation gets no browser or sender. Every call checks the original authenticated owner.
    const result=recovery?await reconcile(store,req.body,actor):
      await deliverSingle(store,req.body,actor,submitApplication,budget,store.owner(),inspectDirect)
    return res.status(result.status).json(result)
  }catch{
    return res.status(503).end()
  }
}
