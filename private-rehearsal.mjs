import {createHash} from 'node:crypto'
import {command,validPractice} from './rehearsal-state.mjs'
import {sessionForBrowser} from './browser-owner.mjs'
import {matchesRecipient} from './signed-materials.mjs'
import {receiptSyncHold} from './recovery-policy.mjs'
import {submissionHold} from './submission-pause.mjs'

const stop=()=>{throw Error('Rehearsal unavailable')}

async function identity(project,key,auth,request,eligible){
  const get=async path=>{
    const r=await request(project+path,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',
      headers:{apikey:key,Authorization:auth},signal:AbortSignal.timeout(5500)})
    if(r.status!==200)return stop()
    return r.json()
  }
  const user=await get('/auth/v1/user')
  if(!user?.id||!user.email_confirmed_at||!await eligible(user.email))return stop()
  const session=sessionForBrowser(project,user.id,auth)
  const [members,workspace]=await Promise.all([
    get('/rest/v1/members?select=id&id=eq.'+encodeURIComponent(user.id)),
    get('/rest/v1/pipeline?id=eq.1&select=paused:data->automatedSubmissionsPaused')
  ])
  if(!Array.isArray(members)||members.length!==1||members[0]?.id!==user.id||
     !Array.isArray(workspace)||workspace.length!==1||workspace[0]?.paused!==true)return stop()
  return createHash('sha256').update(JSON.stringify(['ascend.practice.v1',session])).digest('hex')
}

export function rehearsalHandler({run,request=fetch,eligible=matchesRecipient}){
  return async function handler(req,res){
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    const {method,headers,body}=req
    if(method!=='POST')return res.status(405).end()
    const origin=process.env.ASCEND_APPLICATION_ORIGIN
    if(!origin?.startsWith('https://')||headers.origin!==origin||
      headers['sec-fetch-site']!=='same-origin'||headers['content-type']!=='application/json')return res.status(403).end()
    const base=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')
    const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    const auth=headers.authorization
    if(!base||!key||typeof auth!=='string'||!/^Bearer [^\s]+$/.test(auth))return res.status(401).end()
    if(!submissionHold||!receiptSyncHold||!command(body))return res.status(423).end()
    const check=()=>identity(base,key,auth,request,eligible)
    let cleanup
    try{
      const binding=await check()
      if(req.aborted||res.destroyed)return stop()
      if(body.mode==='open')cleanup=()=>run({mode:'close',binding})
      const state=await run({...body,binding})
      if(!validPractice(state,body.mode)||body.mode==='click'&&state.frame===body.frame||
        await check()!==binding||req.aborted||res.destroyed)return stop()
      cleanup=null
      return res.status(200).json(state)
    }catch{return res.status(403).end()}
    finally{
      if(cleanup)try{await cleanup()}catch{/* The original VM also expires unconditionally. */}
    }
  }
}
export default rehearsalHandler({run:async options=>(await import('./private-browser.mjs')).privateBrowser(options)})
