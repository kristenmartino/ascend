import {randomUUID,createHmac} from 'node:crypto'
import {material,snapshot,destination,deliveryCard,hash,Refused,requireThat as need} from './material.mjs'
import {historyIssue,sharedIssue} from '../history/prior.mjs'
import {isSubmitted} from '../workflow.mjs'
import {submissionHold,otherApplicationsHeld} from '../submission-pause.mjs'

// context(tx, session, jobId) authenticates and reads the existing private
// records under lock. Never accept a history, clearance or flag via HTTP.
export const evidenceKey=c=>hash([c.owner,c.job.id,destination(c.job.url),c.job.dispatch??null,c.job.attemptIds??[],c.job.versions??[],c.history])
export function eligible(c,saved,prior,now){
  const {job,form,history}=c
  need(c.held===false&&c.workspacePaused===false&&c.permitted===true,'held')
  need(c.complete===true&&Array.isArray(history)&&Array.isArray(c.jobs)&&Array.isArray(c.archive)&&c.running===false,'history')
  // Every transition, including the last guard, reuses the original
  // workspace veto. An empty private archive cannot clear an imported flag.
  need(!job.priorFlag&&!job.historyDuplicate&&!isSubmitted(job),'duplicate')
  need(!c.priorIssue,'history')
  need(!historyIssue(job,c.archive)&&!sharedIssue({jobs:c.jobs},job)&&!job.externalSubmission&&
    c.duplicate===false&&c.receipt===false&&!job.appliedOn&&job.status!=='Applied','duplicate')
  need(!job.versions?.some(v=>v.submittedAt||v.externalSubmission||v.dispatch||v.attemptIds?.length),'duplicate')
  need(job.versions.every(v=>v.number<saved.revision),'stale')
  need(!form.blocked&&form.screen===true&&Number.isSafeInteger(form.at)&&form.at<=now&&now-form.at<300000,'form')
  need(hash(snapshot(c))===hash(saved.packet.record),'changed')
  if(history.length||job.dispatch||job.attemptIds?.length){
    need(c.resolution?.outcome==='no-delivery'&&c.resolution.source&&
      c.resolution.evidence===evidenceKey(c)&&history.every(h=>h.final_permission===false&&h.intact===true&&
      h.same_owner===true&&h.sealed===true&&Number.isSafeInteger(h.start)&&Number.isSafeInteger(h.result)&&h.result>h.start)&&
      history.every((h,i)=>h.start>(history[i-1]?.result??0))&&new Set(job.attemptIds).size===history.length&&history.length===job.attemptIds?.length,'history')
  }
  need(c.live===true,'closed')
  need(c.verified===true,'session')
  if(c.supported)need(c.supported(saved),'unsupported')
  // A crash after an intent commits is never equivalent to an empty history.
  for(const row of prior){
    need(row.stage!=='confirmed','recorded')
    need(row.stage==='stopped'&&!row.sent&&Array.isArray(c.resolution?.stopped)&&c.resolution.stopped.includes(row.id),'locked')
    need(row.revision!==saved.revision,'stale')
  }
}
export function reviewService({sql,context,transport,key,clock=Date.now}){
  need(Buffer.isBuffer(key)&&key.length>=32,'configuration')
  const seal=v=>createHmac('sha256',key).update(hash(v)).digest('hex')
  async function transaction(session,id,action){
    return sql.begin(async tx=>{
      const c=await context(tx,session,id)
      need(c?.owner&&c.owner===c.member&&c.session&&c.expires>clock()&&c.job?.id===id,'session')
      const owner=c.owner
      // One lock for competing tabs and alias job ids owned by this applicant.
      await tx`select pg_advisory_xact_lock(hashtextextended(${owner},0))`
      const [saved]=await tx`select revision,digest,packet from application_review.material
        where owner_id=${owner} and job_id=${id} order by revision desc limit 1`
      if(saved)need(hash(saved.packet)===saved.digest,'integrity')
      need(c.expires>clock(),'session')
      return action(tx,c,saved)
    })
  }
  const save=(session,id,input)=>transaction(session,id,async(tx,c,saved)=>{
    if(c.manual===true)need(Buffer.byteLength(JSON.stringify(input))<140000,'document')
    const base=Math.max(saved?.revision??0,...(c.job.versions??[]).map(v=>v.number),0)
    need(input.base===base,'stale')
    const packet=material(c,input),digest=hash(packet),revision=base+1
    await tx`insert into application_review.material (owner_id,job_id,revision,digest,packet)
      values (${c.owner},${id},${revision},${digest},${tx.json(packet)})`
    return {revision,digest}
  })
  async function inspect(tx,c,saved,exclude=null){
    need(saved,'missing')
    const prior=await tx`select i.id,i.revision,
      (select stage from application_review.event where intent_id=i.id order by seq desc limit 1) as stage,
      exists(select from application_review.event where intent_id=i.id and stage='final') as sent
      from application_review.intent i where owner_id=${c.owner} and (job_id=${c.job.id} or destination=${destination(c.job.url)})
      and i.id is distinct from ${exclude}::uuid order by i.reviewed_at,i.id`
    need(!submissionHold&&(!otherApplicationsHeld||c.manual===true),'held')
    eligible(c,saved,prior,clock())
    const [pending]=await tx`select 1 from application_review.intent i where i.owner_id=${c.owner}
      and i.id is distinct from ${exclude}::uuid and not exists(select from application_review.event
        where intent_id=i.id and stage in ('confirmed','stopped','unknown')) limit 1`
    need(!pending,'locked')
    return hash([c.revision??null,c.epoch??null,c.session,c.owner,c.job.id,saved.digest,saved.revision,evidenceKey(c),c.resolution??null,prior])
  }
  const review=(session,id)=>transaction(session,id,async(tx,c,saved)=>{
    if(!saved)return {base:Math.max(0,...c.job.versions.map(v=>v.number)),questions:c.form.questions,letter:c.form.letter,blocked:'missing'}
    try{
      const binding=await inspect(tx,c,saved)
      const until=Math.min(c.expires,clock()+120000,c.form.at+300000)
      return {...saved,until,token:seal([binding,until])}
    }catch(e){
      if(!(e instanceof Refused))throw e
      return {...saved,blocked:e.message}
    }
  })
  async function approveOnce(session,id,{until,token}){
    const intent=randomUUID()
    const {binding,card,manual}=await transaction(session,id,async(tx,c,saved)=>{
      const binding=await inspect(tx,c,saved)
      need(Number.isSafeInteger(until)&&until>clock()&&until<=c.expires,'expired')
      need(token===seal([binding,until]),'stale')
      const card=deliveryCard(saved.packet,saved.revision,c.form.at)
      await tx`insert into application_review.intent (id,owner_id,job_id,destination,revision,digest,binding)
        values (${intent},${c.owner},${id},${destination(c.job.url)},${saved.revision},${saved.digest},${binding})`
      return {binding,card,manual:c.manual===true}
    })
    const approvedCard=hash(card)
    let active=true,problem
    const event=(tx,stage,detail)=>tx`insert into application_review.event(intent_id,stage,detail)
      values(${intent},${stage},${detail})`
    async function boundary(stage){
      try{
        return await transaction(session,id,async(tx,c,saved)=>{
          need(active&&!problem&&clock()<until,'expired')
          need(hash(card)===approvedCard,'changed')
          need(await inspect(tx,c,saved,intent)===binding,'changed')
          await tx`select pg_advisory_xact_lock(hashtextextended(${intent},1))`
          const rows=await tx`select stage from application_review.event where intent_id=${intent} order by seq`
          need(active&&clock()<until&&rows.map(r=>r.stage).join() === (stage==='final'?'upload':''),'locked')
          if(stage)await event(tx,stage,'allowed')
          return true
        })
      }catch(e){problem=e instanceof Refused?e.message:'connection';return false}
    }
    let result
    try{
      result=await transport({card,check:()=>boundary(),upload:()=>boundary('upload'),final:()=>boundary('final')})
    }catch{problem??='connection'}
    finally{active=false}
    // Terminal evidence must survive expiry or loss of the client. Never infer
    // receipt from an upload, submit event, 2xx, or a closed browser.
    const outcome=await sql.begin(async tx=>{
      await tx`select pg_advisory_xact_lock(hashtextextended(${intent},1))`
      const rows=await tx`select stage from application_review.event where intent_id=${intent} order by seq`
      const sent=rows.map(r=>r.stage).join()==='upload,final'
      const ok=sent&&result?.reason==='confirmed'&&result.receiptVerified===true&&
        hash(card)===approvedCard&&result.letter===card.target.screen.letter&&hash(result.responses?.map(r=>r.answer)??[])===hash(card.target.screen.answers)
      const stage=ok?'confirmed':sent?'unknown':'stopped'
      const detail=ok?'verified':sent?'receipt':problem??failure(result)
      await event(tx,stage,detail)
      return {stage,detail}
    })
    // A tracker failure must not erase receipt evidence or permit replay.
    if(manual&&outcome.stage==='confirmed'){
      try{
        const rows=await sql.begin(async tx=>tx`select 1 from application_review.projected where intent_id=${intent}`)
        if(rows.length===1)return outcome
      }catch{}
      return {...outcome,detail:'tracking'}
    }
    return outcome
  }
  return {save,review,approveOnce}
}

function failure(result){
  if(result?.stop?.startsWith('attachment_'))return 'upload'
  if(result?.stop==='employer_verification')return 'verification'
  if(['changed','questions','verification','closed','prior'].includes(result?.reason))return result.reason
  if(['before_city_lookup','form_answers','city_response','city_selection'].includes(result?.stop))return 'form'
  if(result?.stop==='application_button_moving')return 'moving'
  return 'connection'
}
