import {requestBudget} from '../../delivery-budget.mjs'
import type {NextApiRequest,NextApiResponse} from 'next'
import {deliver,reconcile,workspaceStore} from '../../application-service.mjs'
import {submitApplication} from '../../employer-browser.mjs'

export const config={api:{bodyParser:{sizeLimit:'4kb'}},maxDuration:90}

export default async function handler(req:NextApiRequest,res:NextApiResponse){
  const budget=requestBudget()
  res.setHeader('Cache-Control','private, no-store')
  if(req.method!=='POST'){
    const budget=requestBudget()
  res.setHeader('Allow','POST')
    return res.status(405).end()
  }
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const auth=req.headers.authorization
  if(!base||!key||!auth||!/^Bearer [A-Za-z0-9_.-]+$/.test(auth))return res.status(401).end()
  if(req.headers['sec-fetch-site']==='cross-site'||!req.headers['content-type']?.startsWith('application/json')||
     !['apply-now','sync-receipt','resolve-attempt'].includes(req.body?.intent)||typeof req.body.id!=='string')return res.status(400).end()
  const store=workspaceStore(base,key,auth,fetch,process.env.SUPABASE_SERVICE_ROLE_KEY,budget)
  let actor
  try{actor=await store.account()}catch{return res.status(401).end()}
  try{
    const result=req.body.intent!=='apply-now'?await reconcile(store,req.body,actor):await deliver(store,req.body,actor,submitApplication,budget)
    return res.status(result.status).json(result)
  }catch{
    return res.status(503).end()
  }
}
