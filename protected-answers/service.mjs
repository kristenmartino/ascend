import {randomUUID,verify} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {submissionHold} from '../submission-pause.mjs'
import {isSubmitted} from '../workflow.mjs'
import {digest, exact, policy, requireAllowed as allow, resolve} from './policy.mjs'

// Server-only, one instance per open editor. No public handlers or default
// repository. transact must reauthorize the session, lock the current private
// role and grants, run decide, then atomically commit only its preference delta.
// A missing, stale or ambiguous registration must fail without initializing it.
export function protectedEditor({repository, authenticate, signer, session, jobId, now=Date.now}){
  allow(typeof authenticate==='function' && typeof repository?.transact==='function' &&
    typeof signer?.sign==='function' && signer.publicKey?.asymmetricKeyType==='ed25519' && typeof jobId==='string' && jobId.trim())
  const actor=structuredClone(authenticate(session))
  allow(typeof actor?.owner==='string' && actor.owner.trim() && actor.actor===actor.owner &&
    typeof actor.sessionId==='string' && actor.sessionId.trim() &&
    Number.isSafeInteger(actor.generation) && actor.generation>=0)
  const {publicKey}=signer
  let closed=false, busy=false, selection, key, expires
  const tickets=new Map()
  function current(){
    allow(!closed && same(actor,authenticate(session)) && (expires===undefined || now()<expires))
  }
  function inspect(state){
    current()
    allow(state?.owner===actor.owner && state.active===true && state.policy===policy &&
      submissionHold && state.automatedSubmissionsPaused===true && state.receiptSyncPaused===true &&
      Number.isSafeInteger(state.revision) && state.revision>=0 &&
      Number.isSafeInteger(state.epoch) && state.epoch>=0 && !isSubmitted(state.job))
    const {job,entries,rolePin}=resolve(state.catalog,actor.owner,jobId)
    allow(same(state.job,job) && Array.isArray(state.preferences))
    const stamp=digest([actor,jobId,state])
    if(key)allow(key===stamp)
    const stored=new Map()
    for(const row of state.preferences){
      allow(row.owner===actor.owner && row.role===jobId && row.id && !stored.has(row.id))
      stored.set(row.id,row)
    }
    const fields=new Map(), seen=new Set()
    for(const e of entries){
      const prior=fields.get(e.question.key)
      allow(!prior || same(prior,e.question))
      fields.set(e.question.key,e.question)
      const variant=digest([e.id,e.value])
      allow(!seen.has(variant))
      seen.add(variant)
      // A preference stores references only. A changed or withdrawn source
      // cannot grant access to an old answer, even with identical wording.
      e.reference={owner:actor.owner,role:jobId,id:e.id,rolePin,pins:e.pins}
      e.saved=same(stored.get(e.id),e.reference)
    }
    const saved=new Map(entries.filter(e=>e.saved).map(e=>[e.id,e]))
    for(const e of entries)e.blocked=stored.has(e.id)&&!saved.has(e.id)
    return {entries,saved,stamp}
  }
  function decide(input,state){
    const {entries,saved,stamp}=inspect(state)
    if(input.op==='choices'||input.op==='restore'){
      exact(input,['op'])
      if(input.op==='restore')return {result:[...saved.values()].map(e=>({
        label:e.question.label,value:e.value,confirmed:false
      }))}
      allow(!key && entries.length<=512)
      key=stamp
      expires=now()+300000
      return {result:entries.map(e=>{
        const token=e.blocked?null:randomUUID()
        if(token)tickets.set(token,digest(e.reference))
        return {label:e.question.label,value:e.value,group:digest(e.id),saved:e.saved,blocked:e.blocked,token}
      })}
    }
    const preview=input.op==='previewAnswers'
    if(input.op==='cancelAnswers'){
      exact(input,['op','token'])
      allow(selection && selection.token===input.token)
      selection=undefined
      return {result:{cancelled:true}}
    }
    allow(key && (preview||input.op==='confirmAnswers'))
    exact(input,preview?['op','tokens','forget']:['op','token'])
    if(!preview)allow(selection && selection.token===input.token)
    const {tokens,forget}=preview?input:selection
    allow(Array.isArray(tokens) && tokens.length && tokens.length<=100 &&
      typeof forget==='boolean' && (!forget || tokens.length===1))
    const byProof=new Map(entries.map(e=>[digest(e.reference),e]))
    const chosen=Array.from(tokens,t=>{
      const e=byProof.get(tickets.get(t))
      allow(e && !e.blocked && e.saved===forget)
      return e
    })
    allow(new Set(chosen.map(e=>e.id)).size===chosen.length)
    const token=preview?randomUUID():selection.token
    const command={
      purpose:forget?'forgetAnswer':'saveAnswers',token,owner:actor.owner,jobId,
      epoch:state.epoch,revision:state.revision,stamp,expires,
      delta:chosen.map(e=>({previous:saved.get(e.id)?.reference??null,next:forget?null:e.reference}))
    }
    // A preview signature must never authenticate a storage command.
    const previewBytes=Buffer.from(digest(['previewAnswers',command]),'hex')
    const proof=preview?signer.sign(previewBytes):selection.proof
    allow(verify(null,previewBytes,publicKey,proof))
    current()
    if(preview){
      selection={tokens,forget,token,proof}
      return {result:{token:selection.token,changes:chosen.map(e=>({
        label:e.question.label,before:saved.get(e.id)?.value??null,after:forget?null:e.value
      }))}}
    }
    const bytes=Buffer.from(digest(command),'hex')
    const signature=signer.sign(bytes)
    allow(verify(null,bytes,publicKey,signature))
    current()
    return {command,signature,result:{saved:true,revision:state.revision+1}}
  }
  function close(){closed=true;tickets.clear();selection=undefined}
  async function request(input){
    allow(!busy)
    busy=true
    try{
      current()
      const copy=structuredClone(input)
      if(copy?.op==='previewAnswers')selection=undefined
      let decided=false, projection
      const result=await repository.transact(structuredClone(actor),jobId,state=>{
        allow(!decided)
        decided=true
        const decision=decide(copy,state)
        projection=structuredClone(decision.result)
        return decision
      },current)
      allow(decided && same(result,projection))
      current()
      if(copy.op==='confirmAnswers'){
        allow(result?.saved===true)
        close()
      }
      return projection
    }catch{
      close()
      allow(false)
    }finally{busy=false}
  }
  return Object.freeze({request,close})
}
