import {records,localRecords} from './career-store.mjs'
import {pauseMessage} from './submission-pause.mjs'
import {sendInOrder} from './daily.mjs'
import {localDay,remoteDay,localPeriod,remotePeriod} from './planner-store.mjs'
import Head from 'next/head'
import { useEffect, useRef, useState } from 'react'
import { workspace, validateSave } from './workflow.mjs'
import Workspace from './Workspace'
import SignIn from './SignIn'

const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '')
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
const configured = Boolean(base && key)
const previewKey = 'ascend.preview.v1'
const isLocal = () => process.env.NODE_ENV === 'development' && !base && !key &&
  ['localhost','127.0.0.1'].includes(location.hostname)

type Session = {access_token:string, refresh_token:string, expires_at:number, user:{email:string,id:string}}
type Snapshot = {data:ReturnType<typeof workspace>, revision:number, actor:string, preview:boolean}

class WorkspaceAccessDenied extends Error {}

async function sessionFor(grant:'password'|'refresh_token', credentials:object): Promise<Session> {
  const res=await fetch(base+'/auth/v1/token?grant_type='+grant,{
    method:'POST',headers:{apikey:key!,'Content-Type':'application/json'},body:JSON.stringify(credentials),cache:'no-store'
  })
  if(grant==='refresh_token'&&[400,401,403].includes(res.status))
    throw new WorkspaceAccessDenied('Your session expired. Sign in again.')
  if (!res.ok) throw Error(grant==='password'?'Could not sign in. Check your email and password.':'Session expired. Copy unsaved edits, then lock the workspace and sign in again.')
  const current=await res.json()
  if (!current.access_token || !current.user?.email || !current.user?.id) throw Error('Could not identify the account. Sign in again.')
  return current
}

// Only the shared pilot row is accessible through this client. Every write must
// match the revision we read. Never silently retry a write against a new revision.
async function shared(session:Session, change?:{data:any,revision:number}):Promise<Snapshot> {
  const query='/rest/v1/pipeline?id=eq.1&select=data,revision'+(change?'&revision=eq.'+change.revision:'')
  const res=await fetch(base+query,{
    method:change?'PATCH':'GET',cache:'no-store',
    headers:{apikey:key!,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json',Prefer:'return=representation'},
    body:change?JSON.stringify({data:change.data,revision:change.revision+1}):undefined
  })
  // A denied read or an empty RLS result invalidates the displayed membership.
  // An empty revision-filtered write is an edit conflict and must retain edits.
  if([401,403].includes(res.status))
    throw new WorkspaceAccessDenied('Workspace access could not be verified. Sign in again.')
  if (!res.ok) throw Error(res.status===413?'This update is too large. Try a smaller batch.':
    'Could not access the workspace. Check your connection or sign in again.')
  const rows=await res.json()
  if(!change && Array.isArray(rows) && rows.length===0)
    throw new WorkspaceAccessDenied('This account does not have workspace access.')
  const [row]=rows
  if (!row) throw Error(change?'The workspace changed. Copy your edits, close this window and refresh the pipeline before retrying.':'This account does not have workspace access.')
  if (!Number.isInteger(row.revision) || (change && row.revision!==change.revision+1)) throw Error('Refresh to verify the workspace revision.')
  return {data:workspace(row.data),actor:session.user.email,preview:false,revision:row.revision}
}

function local(): Snapshot {
  const stored=JSON.parse(localStorage.getItem(previewKey) || 'null')
  return {data:workspace(stored),actor:'Local preview',preview:true,revision:stored?.previewRevision||0}
}

export default function Home() {
  const session=useRef<Session|null>(null)
  const [snapshot,show]=useState<Snapshot|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,warn]=useState('')
  const writing=useRef(false)
  const generation=useRef(0)
  const [refreshId,bump]=useState(0)
  useEffect(()=>{
    if(isLocal()) {
      try {show(local())} catch {warn('Could not open local preview data. Your previous data has been left in place.')}
    }
  },[])

  async function run(fn:()=>Promise<Snapshot>,reset=false) {
    if(writing.current) return false
    const start=generation.current
    writing.current=true
    setBusy(true)
    warn('')
    try {
      const next=await fn()
      if(start!==generation.current) return false
      show(next)
      if(reset) bump(n=>n+1)
      return true
    } catch(e) {
      if(start===generation.current && session.current && e instanceof WorkspaceAccessDenied){
        lock()
        warn(e.message)
      }else if(start===generation.current) warn(e instanceof Error ? e.message : 'Could not sync this change. Refresh and try again.')
      return false
    } finally {
      writing.current=false
      setBusy(false)
    }
  }

  async function login(email:string,password:string) {
    return run(async()=>{
      if(!configured) throw Error('Shared workspace configuration is missing.')
      const auth=await sessionFor('password',{email:email.trim(),password})
      const snapshot=await shared(auth)
      session.current=auth
      return snapshot
    })
  }

  const renewing=useRef<Promise<Session>|null>(null)
  async function activeSession(){
    const current=session.current
    if(!current)throw Error('Sign in again.')
    if(!current.expires_at||current.expires_at*1000>=Date.now()+60000)return current
    if(!renewing.current){
      const pending=sessionFor('refresh_token',{refresh_token:current.refresh_token}).then(renewed=>{
        if(session.current!==current)throw Error('Sign in again.')
        if(renewed.user.id!==current.user.id)throw new WorkspaceAccessDenied('Account changed. Sign in again.')
        session.current=renewed
        return renewed
      }).catch(e=>{
        if(e instanceof WorkspaceAccessDenied&&session.current===current){
          lock()
          warn(e.message)
        }
        throw e
      }).finally(()=>{if(renewing.current===pending)renewing.current=null})
      renewing.current=pending
    }
    return renewing.current
  }

  async function readPosting(url:string,signal:AbortSignal){
    const auth=await activeSession()
    const result=await fetch('/api/posting',{
      method:'POST',credentials:'omit',cache:'no-store',signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token},
      body:JSON.stringify({url})
    })
    if(!result.ok)throw Error('Posting unavailable')
    return result.json()
  }

  async function checkForm(id:string,version:number,signal:AbortSignal){
    const auth=await activeSession()
    if(!snapshot||snapshot.preview||session.current!==auth)throw Error('Sign in first.')
    const response=await fetch('/api/check-form',{
      method:'POST',credentials:'omit',cache:'no-store',signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token},
      body:JSON.stringify({id,version,revision:snapshot.revision})
    })
    if(response.status===409)return {reason:'stale'}
    if(!response.ok)return {reason:'unavailable'}
    return response.json()
  }

  async function sendOne(input:any,revision:number) {
    const auth=await activeSession()
    if(!snapshot||snapshot.preview||session.current!==auth)throw Error('Sign in to apply.')
    let response
    try{
      response=await fetch('/api/apply',{
        method:'POST',credentials:'omit',cache:'no-store',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token},
        body:JSON.stringify({...input,revision})
      })
    }catch{throw Error('Connection interrupted. Refresh and check the application record before trying again.')}
    if(response.status===401)throw Error('Session expired. Sign in and check the latest application status.')
    if(response.status===423)throw Error(pauseMessage+' Refresh the workspace to see its latest status.')
    if(response.status===422||response.status===200)return {...await response.json(),status:response.status}
    throw Error('Delivery paused. Check your inbox and refresh the workspace before retrying. The application status may have changed.')
  }
  async function applyNow(input:any){
    let reason=''
    const ok=await run(async()=>{
      if(!snapshot||snapshot.preview)throw Error('Sign in to apply.')
      const response=await sendOne(input,snapshot.revision)
      if(response.status===422)throw Error(response.error)
      reason=response.reason
      return shared(await activeSession())
    })
    return ok?reason:''
  }

  async function applySelected(rows:any[],controls:any){
    return run(async()=>{
      if(!snapshot||snapshot.preview)throw Error('Sign in to apply.')
      const current=generation.current
      return sendInOrder(snapshot,rows,sendOne,async()=>{
        const fresh=await shared(await activeSession())
        if(current!==generation.current)throw Error('Sign in again.')
        show(fresh)
        return fresh
      },controls)
    })
  }

  async function careerAccess(changes?:any[]){
    if(snapshot?.preview&&isLocal())return localRecords(localStorage,changes)
    const auth=await activeSession()
    if(session.current!==auth)throw Error('Sign in again.')
    const result=await records({base,key},auth,changes,async(url,options)=>{
      if(session.current!==auth)throw Error('Sign in again.')
      const response=await fetch(url,options)
      if(session.current!==auth)throw Error('Sign in again.')
      if([401,403].includes(response.status)){
        lock()
        warn('Workspace access could not be verified. Sign in again.')
        throw new WorkspaceAccessDenied()
      }
      return response
    })
    if(session.current!==auth)throw Error('Sign in again.')
    return result
  }

  async function planAccess(date:string,change?:any) {
    if(snapshot?.preview && isLocal())return localDay(localStorage,date,change)
    const auth=await activeSession()
    if(session.current!==auth)throw Error('Sign in again.')
    return remoteDay({base,key},auth,date,change)
  }

  async function studyLinks(){
    if(snapshot?.preview&&isLocal())return {}
    const auth=await activeSession()
    const res=await fetch('/api/study',{headers:{Authorization:'Bearer '+auth.access_token},cache:'no-store',credentials:'omit'})
    if(!res.ok||session.current!==auth)throw Error('Reload Ascend to reconnect your study links.')
    return res.json()
  }
  async function planHistory(dates:string[]){
    if(snapshot?.preview&&isLocal())return localPeriod(localStorage,dates)
    const auth=await activeSession()
    const history=await remotePeriod({base,key},auth,dates)
    if(session.current!==auth)throw Error('Sign in again.')
    return history
  }

  async function sync(next?:any) {
    return run(async()=>{
      if(!snapshot) throw Error('Sign in again.')
      if(next) validateSave(snapshot.data,next)
      if(snapshot.preview){
        const previous=local()
        if(!next) return previous
        if(previous.revision!==snapshot.revision) throw Error('Another tab changed this preview. Refresh to see those edits.')
        localStorage.setItem(previewKey,JSON.stringify({...next,previewRevision:snapshot.revision+1}))
        return local()
      }
      const auth=await activeSession()
      return shared(auth,next?{data:next,revision:snapshot.revision}:undefined)
    }, !next)
  }

  function lock() {
    ++generation.current
    const current=session.current
    session.current=null
    renewing.current=null
    show(null)
    warn('')
    if(current) void fetch(base+'/auth/v1/logout?scope=local',{
      method:'POST',headers:{apikey:key!,Authorization:'Bearer '+current.access_token},keepalive:true
    }).catch(()=>{})
    if(isLocal()) location.reload()
  }

  return <>
    <Head>
      <title>Ascend · Applications, answer drafts and day planner</title>
      <meta name="theme-color" content="#104c40"/>
      <meta name="robots" content="noindex,nofollow"/>
      <meta name="referrer" content="no-referrer"/>
      <meta name="viewport" content="width=device-width, initial-scale=1"/>
    </Head>
    <style jsx global>{`body{margin:0}`}</style>
    {snapshot ? <Workspace key={refreshId} data={snapshot.data} actor={snapshot.actor} preview={snapshot.preview}
      careerAccess={careerAccess} studyLinks={studyLinks} planHistory={planHistory} owner={session.current?.user.id||"preview"}
      planAccess={process.env.NEXT_PUBLIC_ASCEND_PLANNER==='0'?undefined:planAccess}
      checkForm={snapshot.preview?undefined:checkForm}
      applySelected={snapshot.preview?undefined:applySelected}
      applyNow={snapshot.preview?undefined:applyNow} readPosting={snapshot.preview?undefined:readPosting} busy={busy} error={error} save={sync} refresh={()=>sync()} lock={lock}/>
      : <SignIn login={login} busy={busy} error={error} configured={configured}/>}
  </>
}
