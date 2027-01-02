import type {NextApiRequest, NextApiResponse} from 'next'
import {connection} from '../../journal-connection.mjs'
import {workspaceStore} from '../../application-service.mjs'
import {matchesRecipient} from '../../signed-materials.mjs'
import {submissionHold} from '../../submission-pause.mjs'
import {production} from '../../routing/service.mjs'
import {cloudStore} from '../../browser-agent/cloud-store.mjs'
import {controlDraft} from '../../browser-agent/control.mjs'
import {approvedDraft} from '../../browser-agent/approval.mjs'
import {runBrowser,visualPlanner} from '../../browser-agent/browser-host.mjs'

export const config={api:{bodyParser:{sizeLimit:'2kb'}},maxDuration:300}
export default async function handler(req:NextApiRequest,res:NextApiResponse){
 res.setHeader('Cache-Control','private, no-store')
 if(req.method!=='POST')return res.status(405).end()
 const host=production(),{origin,authorization}=req.headers
 if(!authorization||!/^Bearer [A-Za-z0-9_.-]+$/.test(authorization)||origin!==host.origin||
  origin!==process.env.ASCEND_APPLICATION_ORIGIN||req.headers['sec-fetch-site']!=='same-origin'||
  req.headers['content-type']!=='application/json')return res.status(403).end()
 const closed=new AbortController()
 res.once('close',()=>closed.abort())
 let channel
 try{
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/,'')
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
  const store=workspaceStore(base,key,authorization),email=await store.account(),owner=store.owner()
  const {sub,session_id:sid,exp}=JSON.parse(Buffer.from(authorization.split('.')[1],'base64url').toString())
  if(!sid||!owner||sub!==owner||!Number.isSafeInteger(exp)||exp*1000<Date.now()+(req.body?.action==='control'?1000:270000)||
   !await matchesRecipient(email))return res.status(403).end()
  if(submissionHold||!host.enabled||!host.actors.includes(owner))return res.json({state:'held'})
  channel=connection(base,'delivery',process.env.ASCEND_DELIVERY_DB)
  const options={email,owner,sid,expires:exp*1000,key:host.secret,channel,store,signal:closed.signal,
   library:cloudStore({base,key,authorization,owner}),
   execute:(input:any)=>runBrowser(input,visualPlanner(host,authorization,owner))}
  const result=req.body?.action==='control'?await controlDraft(req.body,options):await approvedDraft(req.body,options)
  return res.status(200).json(result)
 }catch{return res.status(409).end()}
 finally{await channel?.close()}
}
