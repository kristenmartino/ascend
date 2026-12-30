import {readLibrary} from './browser-agent/library.mjs'
import {afterEight} from './release-window.mjs'
import {deliveryLink} from './delivery-link.mjs'
import {focusAction} from './attended-state.mjs'
import {viewCommand} from './reading-state.mjs'
import {browserAction} from './browser-state.mjs'
import {media,readCompletion} from './completion-view.mjs'
import type {Step} from './CompletionView'
import {boundaryReview,reviewedPacket,reviewedAction} from './boundary-review.mjs'
import {canRecover,resolution} from './recovery-policy.mjs'
import {accountHistory} from './history/session.mjs'
import {requireClear,requireReview} from './history-check.mjs'
import {authorizeOnce,reviewAgain,checkAgain} from './rechecked.mjs'
import {requireDraftInspection,requirePriorChecks} from './draft-review.mjs'
import {reviewAccess,protectedChange,outcome} from './reconcile.mjs'
import {readHistory,bindHistory} from './history/prior.mjs'
import {singleApproval} from './delivery.mjs'
import Hosted from './routing/Hosted'
import {sharedRole} from './helper-access.mjs'

import {accountProfile,previewProfile} from './career-profile.mjs'
import {records,localRecords} from './career-store.mjs'
import {otherApplicationsHeld,pauseMessage,submissionsPaused,submissionHold} from './submission-pause.mjs'
import {localDay,remoteDay,localPeriod,remotePeriod} from './planner-store.mjs'
import Head from 'next/head'
import { useEffect, useRef, useState } from 'react'
import { workspace, validateSave } from './workflow.mjs'
import Workspace from './Workspace'
import SignIn from './SignIn'
import SignedMaterials from './SignedMaterials'
import {matchesRecipient} from './signed-materials.mjs'
import {comparePublicForm} from './public-comparison.mjs'
import {privateMaterials} from './signed-materials-store.mjs'

const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '')
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
const configured = Boolean(base && key)
const previewKey = 'ascend.preview.v1'
const isLocal = () => process.env.NODE_ENV === 'development' && !base && !key &&
  ['localhost','127.0.0.1'].includes(location.hostname)

type Session = {access_token:string, refresh_token:string, expires_at:number, user:{email:string,id:string}}
type Snapshot = {data:ReturnType<typeof workspace>, revision:number, actor:string, preview:boolean}

async function sessionFor(grant:'password'|'refresh_token', credentials:object): Promise<Session> {
  const res=await fetch(base+'/auth/v1/token?grant_type='+grant,{
    method:'POST',headers:{apikey:key!,'Content-Type':'application/json'},body:JSON.stringify(credentials),cache:'no-store'
  })
  if (!res.ok) throw Error(grant==='password'?'Could not sign in. Check your email and password.':'Session expired. Copy unsaved edits, then lock the workspace and sign in again.')
  const current=await res.json()
  if (!current.access_token || !current.user?.email || !current.user?.id) throw Error('Could not identify the account. Sign in again.')
  return current
}

// Only the shared pilot row is accessible through this client. Every write must
// match the revision we read. Never silently retry a write against a new revision.
async function shared(session:Session, change?:{data:any,revision:number},strict=false):Promise<Snapshot> {
  const query='/rest/v1/pipeline?id=eq.1&select=data,revision'+(change?'&revision=eq.'+change.revision:'')
  const res=await fetch(base+query,{
    method:change?'PATCH':'GET',cache:'no-store',
    ...(strict?{redirect:'error' as const,signal:AbortSignal.timeout(12000)}:{}),
    headers:{apikey:key!,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json',Prefer:'return=representation'},
    body:change?JSON.stringify({data:change.data,revision:change.revision+1}):undefined
  })
  if (!res.ok) throw Error(res.status===413?'This update is too large. Try a smaller batch.':
    'Could not access the workspace. Check your connection or sign in again.')
  const rows=await res.json()
  if(strict&&(res.status!==200||!Array.isArray(rows)||rows.length!==1||!['0',null].includes(res.headers.get('age'))))throw Error(pauseMessage)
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
  const [prior]=useState(()=>accountHistory(base,key))
  async function checked(auth:Session,next?:{data:any,revision:number}){
    const row=await shared(auth,next)
    if(auth!==session.current)throw Error('Sign in again.')
    return prior.attach(row,auth,()=>session.current===auth)
  }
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
      if(start===generation.current) warn(e instanceof Error ? e.message : 'Could not sync this change. Refresh and try again.')
      return false
    } finally {
      writing.current=false
      setBusy(false)
    }
  }

  async function login(email:string,password:string,pending?:File) {
    return run(async()=>{
      if(!configured) throw Error('Shared workspace configuration is missing.')
      const initial=generation.current
      const auth=await sessionFor('password',{email:email.trim(),password})
      const snapshot=await shared(auth)
      const eligible=await matchesRecipient(auth.user.email)
      const access=await sharedRole({base,key},auth).catch(()=>'member')
      if(pending&&!eligible)throw Error('This private review belongs to another sign-in. Remove it or use the intended account.')
      if(initial!==generation.current)throw Error('Sign in again.')
      session.current=auth
      prior.signIn()
      await prior.attach(snapshot,auth,()=>session.current===auth)
      if(session.current!==auth||initial!==generation.current)throw Error('Sign in again.')
      setRole(eligible?'applicant':access==='helper'?'helper':'member')
      setReviewOwner(eligible?auth.user.id:'')
      setReviewJobs([])
      if(eligible){
        void fetch('/api/review',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
          headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token},
          body:JSON.stringify({action:'list'})}).then(async res=>{
          const result=await res.json()
          if(initial===generation.current&&session.current===auth&&res.ok&&Array.isArray(result.ids))
            setReviewJobs(result.ids)
        }).catch(()=>{})
      }
      setImportIssue(false)
      if(pending&&eligible){
        const start=generation.current
        try{
          await privateMaterials({base,key},auth,()=>session.current===auth&&generation.current===start,'import',pending)
        }catch{setImportIssue(true)}
        window.history.replaceState(null,'',window.location.pathname+'#review')
      }
      return snapshot
    })
  }

  const [role,setRole]=useState('member')
  const [reviewJobs,setReviewJobs]=useState<string[]>([])
  const [reviewOwner,setReviewOwner]=useState('')
  const [importIssue,setImportIssue]=useState(false)
  async function materialsAccess(action:string,change?:any){
    const start=generation.current
    const auth=await activeSession()
    const active=()=>generation.current===start&&session.current===auth&&auth.user.id===reviewOwner
    if(!snapshot||snapshot.preview||!active())throw Error('Reopen your account.')
    if(action==='comparePublicForm'){
      const checkedAt=await comparePublicForm(change,
        ()=>privateMaterials({base,key},auth,active,'read',undefined),
        async url=>{
          if(!active())throw Error('Review changed')
          const res=await fetch('/api/posting',{method:'POST',cache:'no-store',redirect:'error',
            credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000),
            headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token},
            body:JSON.stringify({kind:'blank-form',url})})
          if(!res.ok||!active())throw Error('Form unavailable')
          return res.json()
        })
      if(!active())throw Error('Review changed')
      return {checkedAt}
    }
    const saved=await privateMaterials({base,key},auth,active,action,change)
    if(!active())throw Error('Reopen your account.')
    if(saved)setImportIssue(false)
    return {saved,expires:auth.expires_at*1000}
  }

  const renewing=useRef<Promise<Session>|null>(null)
  async function activeSession(){
    const current=session.current
    if(!current)throw Error('Sign in again.')
    if(!current.expires_at||current.expires_at*1000>=Date.now()+60000)return current
    if(!renewing.current){
      const pending=sessionFor('refresh_token',{refresh_token:current.refresh_token}).then(renewed=>{
        if(renewed.user.id!==current.user.id||session.current!==current)throw Error('Sign in again.')
        session.current=renewed
        return renewed
      }).finally(()=>{if(renewing.current===pending)renewing.current=null})
      renewing.current=pending
    }
    return renewing.current
  }

  async function readPosting(url:string,signal:AbortSignal,kind?:string,company?:string,area?:string){
    const auth=await activeSession()
    const result=await fetch('/api/posting',{
      method:'POST',credentials:'omit',cache:'no-store',signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token},
      body:JSON.stringify(kind==='employer'?{kind,url,company,area}:kind==='company-page'?{url,kind}:{url})
    })
    if(!result.ok)throw Error('Posting unavailable')
    return result.json()
  }

  async function checkForm(id:string,version:number,signal:AbortSignal,privateTab=false,once=false){
    const auth=await activeSession()
    if(!snapshot||snapshot.preview||session.current!==auth)throw Error('Sign in first.')
    const job=snapshot.data.jobs.find(j=>j.id===id)
    const boundary=!submissionsPaused(snapshot.data)&&!once&&!privateTab&&role==='applicant'&&afterEight(snapshot.revision)&&version===2&&boundaryReview(job,auth.user.email,snapshot.revision)
    const fresh=boundary?await renew():null
    const check=()=>{
      if(boundary){
        if(signal.aborted||session.current!==auth)throw Error(pauseMessage)
        reviewedPacket(fresh,fresh.jobs.find(j=>j.id===id),auth.user.email,snapshot.revision)
        return
      }
      if(!once)return requireDraftInspection(snapshot.data,job,auth.user.email,version,privateTab)
      if(privateTab||submissionsPaused(snapshot.data))throw Error(pauseMessage)
      checkAgain(snapshot.data,job,auth.user.email,version)
    }
    check()
    const response=await fetch('/api/check-form',{
      method:'POST',credentials:'omit',cache:'no-store',signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token,...(privateTab?{'X-Ascend-Review':'private'}:{})},
      body:JSON.stringify({id,version,revision:snapshot.revision})
    })
    if(session.current!==auth||signal.aborted)return {reason:'stale'}
    check()
    if(response.status===409)return {reason:'stale'}
    if(!response.ok)return {reason:'unavailable'}
    return response.json()
  }

  async function sendOne(input:any,revision:number,phase?:'check'|'send',progress?:(step:Step)=>void,beforeFetch?:()=>void,live?:()=>boolean) {
    const auth=await activeSession()
    if(!snapshot||snapshot.preview||session.current!==auth)throw Error('Sign in to apply.')
    const link=phase==='send'&&progress&&live?deliveryLink(live,progress):null
    let response
    try{
      const body=JSON.stringify({...input,revision})
      if(new TextEncoder().encode(body).length>4096)throw Error('Request too large.')
      beforeFetch?.()
      response=await fetch('/api/apply',{
        method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token,...(phase==='check'?{'X-Ascend-Review':'check'}:{}),...(link?{Accept:media,'X-Ascend-Browser':'attended-v1'}:{})},
        signal:link?.signal,body
      })
    }catch{link?.close();throw Error('Connection interrupted. Check the application record. Do not resend.')}
    if(link){
      let result
      try{
        if(response.headers.get('content-type')?.split(';')[0]!==media)throw Error('Missing application stream')
        result=await readCompletion(response,link.step,link.ticket,link.retire)
      }finally{link.close()}
      if(result.status===423)throw Error(pauseMessage)
      if(![200,202,422].includes(result.status))throw Error('Check the original application. Do not resend.')
      return result
    }
    if(response.status===401)throw Error('Session expired. Sign in and check the latest application status.')
    if(response.status===423)throw Error(pauseMessage+' Refresh the workspace to see its latest status.')
    if(response.status===202)return {status:202,reason:'pending'}
    if(response.status===422||response.status===200)return {...await response.json(),status:response.status}
    throw Error('Delivery paused. Check your inbox and refresh the workspace. Do not resend. The application status may have changed.')
  }
  async function reviewRequest(action:string,id:string,input:any,show:any,current:()=>boolean){
    const start=generation.current
    const auth=await activeSession()
    const live=()=>current()&&start===generation.current&&auth===session.current&&
      auth.user.id===reviewOwner&&reviewJobs.includes(id)&&role==='applicant'
    if(!live())throw Error('session')
    const link=action==='approveOnce'?deliveryLink(live,show):null
    try{
      const response=await fetch('/api/review',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token,...(link?{Accept:media}:{})},
        signal:link?.signal,body:JSON.stringify({action,id,input})})
      if(link&&response.headers.get('content-type')?.split(';')[0]===media){
        const result:{reason:string,detail?:string,trackingPending?:boolean}=await readCompletion(response,link.step,link.ticket,link.retire)
        return {detail:result.reason==='confirmed'?(result.trackingPending?'tracking':'verified'):result.detail||'receipt'}
      }
      const result=await response.json()
      if(!response.ok||!live()||link)throw Error(result.error||'session')
      return result
    }finally{link?.close()}
  }
  async function practice(body:object,signal:AbortSignal){
    const start=generation.current
    const auth=await activeSession()
    const current=()=>snapshot&&!snapshot.preview&&role==='applicant'&&reviewOwner&&
      auth.user.id===reviewOwner&&session.current===auth&&auth.user.email===snapshot.actor&&
      snapshot.data.automatedSubmissionsPaused===true&&!signal.aborted&&generation.current===start&&!writing.current
    if(!current())throw Error(pauseMessage)
    const response=await fetch('/api/private-rehearsal',{method:'POST',credentials:'omit',cache:'no-store',
      redirect:'error',headers:{Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(118000)])})
    if(!response.ok||!current())throw Error(pauseMessage)
    const result=await response.json()
    if(!current())throw Error(pauseMessage)
    return result
  }
  async function supervisedStatus(id:string,version:number,attemptId:string,inspect:boolean|string|{action:string,frame?:string,direction?:string},signal:AbortSignal){
    const original=snapshot?.data.jobs.find(job=>job.id===id)
    if(signal.aborted||!original?.dispatch?.id||original.dispatch.id!==attemptId||
      original.dispatch.version!==version||original.dispatch.by!==snapshot?.actor)throw Error(pauseMessage)
    const start=generation.current
    const auth=await activeSession()
    const current=()=>!signal.aborted&&snapshot&&!snapshot.preview&&start===generation.current&&session.current===auth&&
      role==='applicant'&&reviewOwner&&auth.user.id===reviewOwner&&auth.user.email===snapshot.actor&&
      snapshot.data.automatedSubmissionsPaused===true&&!writing.current
    if(!current())throw Error(pauseMessage)
    const promptId=typeof inspect==='string'&&focusAction(inspect)?inspect.slice(6):null
    const reading=typeof inspect==='object'?inspect:null
    if(reading&&!viewCommand(reading))throw Error(pauseMessage)
    const action=reading?null:promptId?'attended-focus':inspect===true?'inspect':browserAction(inspect)?inspect:null
    const res=await fetch('/api/supervised-status',{method:'POST',cache:'no-store',redirect:'error',credentials:'omit',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token},
      body:JSON.stringify({id,version,attemptId,revision:snapshot.revision,...(reading||{}),...(action?{action}:{}),...(promptId?{promptId}:{})}),
      signal:AbortSignal.any([signal,AbortSignal.timeout(reading||browserAction(action)?118000:inspect?58000:20000)])})
    if(!res.ok||!current())throw Error(pauseMessage)
    const result=await res.json()
    if(!current())throw Error(pauseMessage)
    return {...result,current:()=>current()===true&&
      (!auth.expires_at||auth.expires_at*1000>Date.now())}
  }
  async function renew(input?:any){
    const current=session.current,start=generation.current
    const active=()=>!!current&&current===session.current&&current.user.id===reviewOwner&&
      generation.current===start&&!writing.current
    if(!snapshot||snapshot.preview||!afterEight(snapshot.revision)||role!=='applicant'||
      submissionsPaused(snapshot.data)||!active()||await activeSession()!==current)throw Error(pauseMessage)
    return prior.recheck(snapshot,current,active,auth=>shared(auth,undefined,true),input)
  }

  async function oneReview(input:any,phase:'check'|'send',progress:(step:Step)=>void,visible:()=>boolean,expected?:string){
    const current=session.current,start=generation.current
    const live=()=>!!current&&current===session.current&&generation.current===start&&!writing.current&&visible()
    const outcome=await reviewedAction({snapshot,input,phase,live,renew,expected,
      request:(body,beforeFetch)=>sendOne(body,snapshot.revision,phase,step=>{
        if(live())progress(step)
      },beforeFetch,live)})
    const result=outcome.result
    if(result&&phase==='send'&&!(result.status===422&&result.preclaim===true)&&current===session.current)await run(()=>checked(current))
    return outcome
  }

  async function recoverAttempt(job:any,choice:string,evidence?:string,date?:string){
    return run(async()=>{
      if(!snapshot||snapshot.preview||!canRecover(snapshot.data))throw Error('Receipt recovery is paused.')
      const auth=await activeSession()
      const current=snapshot.data.jobs.find(j=>j.id===job.id)
      if(!current||current.dispatch?.id!==job.dispatch?.id||auth!==session.current)throw Error('Refresh the original attempt.')
      const input=resolution(current,snapshot.revision,choice,evidence,date)
      const response=await fetch('/api/apply',{method:'POST',cache:'no-store',credentials:'omit',redirect:'error',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token},body:JSON.stringify(input)})
      if(auth!==session.current||response.status!==200)throw Error('No verified update. Check the original attempt. Do not resend.')
      return checked(auth)
    },true)
  }

  async function applyNow(input:any,recheck?:any){
    let reason=''
    const ok=await run(async()=>{
      if(!snapshot||snapshot.preview)throw Error('Sign in to apply.')
      if(submissionsPaused(snapshot.data))throw Error(pauseMessage)
      const job=snapshot.data.jobs.find(j=>j.id===input.id)
      let request
      if(role==='member'||role==='helper'&&recheck)throw Error('Reopen this application as the original reviewer.')
      if(recheck){
        const {input:reviewed}=reviewAgain(snapshot.data,job,snapshot.actor,recheck)
        if(JSON.stringify(input)!==JSON.stringify(reviewed))throw Error('Reopen this review.')
        request=await authorizeOnce(job,snapshot.actor,{...reviewed,revision:snapshot.revision})
        checkAgain(snapshot.data,job,snapshot.actor,input.version)
      }else{
        requireReview(snapshot.data,input,snapshot.revision)
        requireClear(snapshot.data,job,{destination:input.destination})
        request=await singleApproval(job,{...input,revision:snapshot.revision})
        requireClear(snapshot.data,job,{destination:request.destination})
      }
      const response=await sendOne(request,snapshot.revision)
      if(response.status===422)throw Error(response.error)
      reason=response.reason
      return checked(await activeSession())
    })
    return ok?reason:''
  }

  // Bind callbacks to the session that rendered this workspace, including
  // callbacks that finish reading a file after lock or account switching.
  const profileGeneration=generation.current
  const profileOwner=session.current?.user.id
  async function draftAccess(action:string,input:any){
    const auth=await activeSession()
    const active=()=>!!snapshot&&!snapshot.preview&&session.current===auth&&generation.current===profileGeneration&&
      role==='applicant'&&auth.user.id===reviewOwner&&auth.user.id===profileOwner
    if(!active())throw Error('Sign in again.')
    const result=await readLibrary({base,key},auth,action,action==='prepare'?{jobId:input,revision:snapshot!.revision}:input)
    if(!active())throw Error('Sign in again.')
    return result
  }
  async function profileAccess(edit?:any){
    if(snapshot?.preview&&isLocal())return previewProfile(localStorage,edit)
    const auth=await activeSession()
    const active=()=>generation.current===profileGeneration&&session.current===auth&&auth.user.id===profileOwner
    if(!active())throw Error('Sign in again.')
    const result=await accountProfile({base,key},auth,edit)
    if(!active())throw Error('Sign in again.')
    return result
  }

  async function careerAccess(changes?:any[]){
    if(snapshot?.preview&&isLocal())return localRecords(localStorage,changes)
    const auth=await activeSession()
    if(session.current!==auth)throw Error('Sign in again.')
    if(changes?.length)prior.clear()
    const result=await records({base,key},auth,changes)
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

  async function personal(job:any,change?:any){
    const start=generation.current
    const auth=await activeSession()
    const active=()=>start===generation.current&&session.current===auth&&auth.user.email===snapshot?.actor
    if(!active()||!snapshot||snapshot.preview||writing.current||change?.use||
      job&&!snapshot.data.jobs.includes(job))throw Error('Refresh and reopen this role.')
    const record=await reviewAccess({base,key},auth,active,job,change)
    if(!active())throw Error('Sign in again.')
    return record
  }

  async function sync(next?:any,proof?:any) {
    return run(async()=>{
      if(!snapshot) throw Error('Sign in again.')
      if(next) validateSave(snapshot.data,next)
      if(next&&!snapshot.preview){
        const prior=new Map(snapshot.data.jobs.map(j=>[j.id,j.versions?.at(-1)?.approvedAt]))
        for(const j of next.jobs){
          const v=j.versions?.at(-1)
          if(v?.approvedAt&&v.approvedAt!==prior.get(j.id)&&
             (role==='member'||v.approvedBy!==snapshot.actor||role==='helper'&&(!v.reviewedForm||j.dispatch||j.attemptIds?.length)))
            throw Error('Review this shared application with an authorized account.')
        }
      }
      const held=next&&protectedChange(snapshot.data,next,snapshot.actor,proof)
      if(snapshot.preview){
        const previous=local()
        if(!next) return previous
        if(previous.revision!==snapshot.revision) throw Error('Another tab changed this preview. Refresh to see those edits.')
        localStorage.setItem(previewKey,JSON.stringify({...next,previewRevision:snapshot.revision+1}))
        return local()
      }
      const auth=await activeSession()
      if(held){
        const start=generation.current
        const current=()=>start===generation.current&&session.current===auth&&auth.user.email===snapshot.actor
        const fresh=await shared(auth)
        if(!current()||fresh.revision!==snapshot.revision)throw Error('Workspace changed. Refresh and review again.')
        const owner=auth.user.id
        const items=await readHistory(base,key,'Bearer '+auth.access_token,owner)
        bindHistory(fresh.data,{owner,session:crypto.randomUUID(),revision:fresh.revision,items,current,complete:true})
        const job=fresh.data.jobs.find(j=>j.id===held.job.id)
        requirePriorChecks(fresh.data,job,auth.user.email,job.versions.at(-1).number)
        const note=await reviewAccess({base,key},auth,current,job,undefined)
        if(!current()||proof.revision!==note.revision||outcome(note.data)!==(held.approving?'not-received':'received')||
          note.data?.entries.at(-1).at!==proof.at||note.data.entries.at(-1).date!==proof.date)throw Error('Evidence changed. Reopen the draft.')
        protectedChange(snapshot.data,next,snapshot.actor,proof)
        // Spend the review first. An uncertain workspace response cannot open another review.
        if(held.approving)await reviewAccess({base,key},auth,current,job,{revision:proof.revision,use:proof.check.at})
        if(!current())throw Error('Sign in again.')
        protectedChange(snapshot.data,next,snapshot.actor,proof)
      }
      return checked(auth,next?{data:next,revision:snapshot.revision}:undefined)
    }, !next)
  }

  function lock() {
    prior.clear()
    ++generation.current
    const current=session.current
    setRole('member')
    setReviewOwner('')
    setImportIssue(false)
    session.current=null
    renewing.current=null
    show(null)
    warn('')
    if(current) void fetch(base+'/auth/v1/logout?scope=local',{
      method:'POST',headers:{apikey:key!,Authorization:'Bearer '+current.access_token},keepalive:true
    }).catch(()=>{})
    if(isLocal()) location.reload()
  }

  async function outlook(action:string){
    const auth=await activeSession()
    if(!reviewOwner||reviewOwner!==auth.user.id||role!=='applicant'||snapshot?.preview)throw Error('Sign in again.')
    const result=await fetch('/api/outlook',{method:'POST',cache:'no-store',credentials:'same-origin',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.access_token},
      body:JSON.stringify({action})})
    const data=await result.json()
    if(auth!==session.current)throw Error('session')
    if(!result.ok)throw Error(data?.error||'unavailable')
    return data
  }
  const workspaceView=snapshot?<Workspace reviewRole={snapshot.preview?'applicant':role} key={refreshId} data={snapshot.data} actor={snapshot.actor} preview={snapshot.preview}
      practice={submissionHold&&!snapshot.preview&&role==='applicant'&&reviewOwner&&session.current?.user.id===reviewOwner?practice:undefined}
      supervisedStatus={submissionHold&&!snapshot.preview&&role==='applicant'&&reviewOwner&&session.current?.user.id===reviewOwner?supervisedStatus:undefined}
      manualReview={!snapshot.preview&&role==='applicant'&&reviewOwner===session.current?.user.id?
        {ids:reviewJobs,request:reviewRequest,outlook}:undefined}
      privatePanel={!snapshot.preview&&reviewOwner&&session.current?.user.id===reviewOwner?
        (props:any)=><SignedMaterials {...props} key={reviewOwner} access={materialsAccess} issue={importIssue}/>:null}
      draftAccess={!snapshot.preview&&role==='applicant'&&reviewOwner===session.current?.user.id?draftAccess:undefined} profileAccess={profileAccess} careerAccess={careerAccess} studyLinks={studyLinks} planHistory={planHistory} owner={session.current?.user.id||"preview"}
      planAccess={process.env.NEXT_PUBLIC_ASCEND_PLANNER==='0'?undefined:planAccess}
      personal={snapshot.preview||role!=='applicant'?undefined:personal}
      checkForm={snapshot.preview?undefined:checkForm}
      applySelected={undefined}
      recoverAttempt={snapshot.preview||role!=='applicant'?undefined:recoverAttempt}
      applyNow={otherApplicationsHeld||snapshot.preview||role==='member'?undefined:applyNow} readPosting={snapshot.preview?undefined:readPosting} busy={busy} error={error} save={sync} refresh={()=>sync()} lock={lock}/>:null
  return <>
    <Head>
      <title>Ascend · Applications, answer drafts and day planner</title>
      <meta name="theme-color" content="#104c40"/>
      <meta name="robots" content="noindex,nofollow"/>
      <meta name="referrer" content="no-referrer"/>
      <meta name="viewport" content="width=device-width, initial-scale=1"/>
    </Head>
    <style jsx global>{`body{margin:0}`}</style>
    {snapshot ? !snapshot.preview&&process.env.NEXT_PUBLIC_ASCEND_HOSTED==='1'?
      <Hosted autoEnable={role==='applicant'} key={refreshId} session={activeSession} actor={session.current!.user.id}>{workspaceView}</Hosted>:workspaceView
      : <SignIn login={login} busy={busy} error={error} configured={configured}/>}
  </>
}
