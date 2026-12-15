import type {NextApiRequest,NextApiResponse} from 'next'
import {submissionHold,pauseMessage} from '../../submission-pause.mjs'
import {deliver,workspaceStore} from '../../application-service.mjs'
import {submitApplication} from '../../employer-browser.mjs'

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
  if(req.headers['sec-fetch-site']==='cross-site'||!req.headers['content-type']?.startsWith('application/json')||
     req.body?.intent!=='apply-now'||typeof req.body.id!=='string')return res.status(400).end()
  // Only new sends are blocked. Keep future receipt recovery separate.
  if(submissionHold)return res.status(423).json({error:pauseMessage})
  const store=workspaceStore(base,key,auth)
  let actor
  try{actor=await store.account()}catch{return res.status(401).end()}
  try{
    const result=await deliver(store,req.body,actor,submitApplication)
    return res.status(result.status).json(result)
  }catch{
    return res.status(503).end()
  }
}
