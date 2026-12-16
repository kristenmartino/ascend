import type {NextApiRequest,NextApiResponse} from 'next'
import {hosted} from '../../hosted-answer.mjs'
import {workspaceStore} from '../../application-service.mjs'

export const config={api:{bodyParser:{sizeLimit:'16kb'},maxDuration:60}}
export default async function handler(req:NextApiRequest,res:NextApiResponse){
  res.setHeader('Cache-Control','private, no-store')
  if(req.method!=='POST')return res.status(405).end()
  const auth=req.headers.authorization
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if(!auth||!/^Bearer [\w.-]+$/.test(auth)||!base||!key)return res.status(401).end()
  if(req.headers['sec-fetch-site']!=='same-origin'||!req.headers['content-type']?.startsWith('application/json')||
    req.body?.consent!==true)return res.status(403).end()
  if(process.env.ASCEND_HOSTED!=='enabled')return res.status(503).end()
  try{
    const actor=await workspaceStore(base,key,auth).account()
    const check=await fetch(base+'/rest/v1/pipeline?id=eq.1&select=revision',{headers:{apikey:key,Authorization:auth},
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)})
    if(!check.ok||!(await check.json())?.[0])return res.status(403).end()
    // Keep live use locked until Core supplies an atomic cross-request reservation.
    const reserve=async()=>false
    const result=await hosted({actor,env:process.env,input:req.body.input,consent:true,reserve,request:fetch,signal:undefined})
    return res.status(200).json(result)
  }catch{return res.status(503).end()}
}
