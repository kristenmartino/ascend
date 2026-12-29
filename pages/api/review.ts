import type {NextApiRequest,NextApiResponse} from 'next'
import {createHmac} from 'node:crypto'
import {connection} from '../../journal-connection.mjs'
import {workspaceStore} from '../../application-service.mjs'
import {requestBudget} from '../../delivery-budget.mjs'
import {matchesRecipient} from '../../signed-materials.mjs'
import {viewerParent} from '../../viewer-state.mjs'
import {media} from '../../completion-view.mjs'
import {completeInView} from '../../completion-server.mjs'
import {attendedSender} from '../../delivery-session.mjs'
import {deliverInBrowser} from '../../browser-delivery.mjs'
import {reviewService} from '../../review/service.mjs'
import {Refused,hash} from '../../review/material.mjs'
import {readContext,hostedTransport} from '../../review/host.mjs'
import {receiptSyncHold} from '../../recovery-policy.mjs'
import {submissionHold} from '../../submission-pause.mjs'

export const config={api:{bodyParser:{sizeLimit:'160kb'}},maxDuration:120}
export default async function handler(req:NextApiRequest,res:NextApiResponse){
  res.setHeader('Cache-Control','private, no-store')
  const deny=(status=403,error='session')=>res.status(status).json({error})
  if(req.method!=='POST')return deny(405)
  const {origin,authorization}=req.headers
  if(origin!==viewerParent||origin!==process.env.ASCEND_APPLICATION_ORIGIN||
     req.headers['sec-fetch-site']!=='same-origin'||req.headers['content-type']!=='application/json')return deny()
  const {action,id,input}=req.body??{}
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const db=process.env.ASCEND_DELIVERY_DB
  if(!authorization||!/^Bearer [A-Za-z0-9_.-]+$/.test(authorization))return deny(401)
  if(!base||!key||!db||db===process.env.ASCEND_RECOVERY_DB||!receiptSyncHold)return deny(503,'held')
  if(action!=='list'&&(typeof id!=='string'||!id||id.length>128))return deny(400,'missing')
  const budget=requestBudget(undefined,true)
  let channel
  try{
    channel=connection(base,'delivery',db)
    const sql={begin:(fn:any)=>channel.begin(fn)}
    const store=workspaceStore(base,key,authorization,fetch,channel,budget)
    const actor=await store.account()
    const owner=store.owner()
    if(!owner||!await matchesRecipient(actor))return deny()
    // The authentication server has already verified this exact bearer.
    const {sub,session_id:sid,exp}=JSON.parse(Buffer.from(authorization.split('.')[1],'base64url').toString())
    if(owner!==sub||!sid||!Number.isSafeInteger(exp)||exp*1000<=Date.now())return deny(401)
    if(action==='list'){
      const ids=await sql.begin(async(tx:any)=>tx`select job_id from application_review.scope where owner_id=${owner}`)
      return res.status(200).json({ids:ids.map((x:any)=>x.job_id)})
    }
    if(action==='submitted'){
      if(!Number.isSafeInteger(input?.revision)||typeof input.digest!=='string')return deny()
      const [copy]=await sql.begin(async(tx:any)=>tx`select m.packet from application_review.material m
        join application_review.intent i using(owner_id,job_id,revision,digest)
        join application_review.projected p on p.intent_id=i.id
        where m.owner_id=${owner} and m.job_id=${id} and m.revision=${input.revision}
          and m.digest=${input.digest}`)
      if(!copy||hash(copy.packet)!==input.digest)return deny()
      return res.status(200).json({resume:copy.packet.files.resume})
    }
    const context=await readContext({owner,sid,expires:exp*1000,actor,store,sql,id})
    const secret=createHmac('sha256',db).update('manual-review-v1:'+sid).digest()
    const service=(transport:any=null)=>reviewService({sql,context,key:secret,transport})
    if(action==='review')return res.status(200).json(await service().review(sid,id))
    if(action==='save')return res.status(200).json(await service().save(sid,id,input))
    if(action!=='approveOnce'||submissionHold||req.headers.accept!==media||input?.confirmed!==true||
       Object.keys(input).sort().join()!=='confirmed,token,until'||typeof input.token!=='string'||
       !Number.isSafeInteger(input.until)||input.until<=Date.now())return deny(423,'held')
    const authorized=async()=>{
      if(res.destroyed||Date.now()>=input.until||await store.account()!==actor)return false
      return sql.begin(async(tx:any)=>{
        const current=await context(tx,sid,id)
        return current.verified&&!current.held&&!current.workspacePaused&&!current.running&&
          current.history.length===0&&Date.now()<input.until
      })
    }
    return await completeInView(res,attendedSender(deliverInBrowser,authorized),async(send:any)=>{
      const result=await service(hostedTransport(send,budget)).approveOnce(sid,id,input)
      return {status:200,reason:result.stage,detail:result.detail}
    })
  }catch(e){
    if(res.headersSent){if(!res.writableEnded)res.end();return}
    return deny(409,e instanceof Refused?e.message:'connection')
  }finally{await channel?.close()}
}
