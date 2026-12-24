// Server only. The actual caller remains the account used for membership
// and shared reads. Only the pinned applicant owns history and receipts.
import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {journal} from './attempt-journal.mjs'
import {historyItems} from './history-check.mjs'
import {packet} from './delivery.mjs'
import {hasAttempt} from './attempt-hold.mjs'
const stop=()=>{throw Error('Shared review unavailable')}
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s)
export const contactKey=({first,last,email,phone})=>createHash('sha256')
  .update([first,last,email,phone].map(x=>x.trim().toLowerCase()).join('\u001f')).digest('hex')
export async function sharedStore(store,input,actor,channel,budget){
  if(store.held||channel?.mode!=='delivery'||input?.scope!=='single'||input.intent!=='apply-now'||
     typeof input.id!=='string'||!input.id||input.id.length>128||!Number.isSafeInteger(input.revision))stop()
  const caller=store.owner()
  if(!uuid(caller)||!store.candidate(caller)||await store.account()!==actor)stop()
  const args={member_id:caller,job_key:input.id,expected:input.revision}
  const timeout=()=>budget.timeout(4000)
  const resolve=async()=>channel.call('shared_delivery_context',args,timeout())
  const authority=await resolve()
  if(!uuid(authority?.applicant_id)||!uuid(authority.assignment)||authority.initiator!==actor||
     !authority.approver||!authority.applicant||!authority.seal||
     (authority.applicant_id===caller)!==(actor===authority.applicant))stop()
  const owner=authority.applicant_id
  const candidate=id=>id===owner&&store.candidate(caller)
  const log=journal('','server',channel,fetch,timeout,()=>candidate(owner)?owner:null)
  async function current(){
    if(!candidate(owner)||!isDeepStrictEqual(authority,await resolve()))stop()
  }
  return {
    get held(){return store.held},owner:()=>owner,candidate,log,
    shared:{applicant:authority.applicant,initiator:actor,approver:authority.approver,
      accepts(job){
        const v=job?.versions?.at(-1)
        if(!v?.reviewedForm||job.id!==input.id||job.status!=='Approved'||hasAttempt(job)||
          job.versions.some(x=>x.attemptIds?.length||x.dispatch||x.submittedAt||x.appliedOn||x.externalSubmission)||
          v.approvedBy!==authority.approver||input.email!==authority.applicant)return false
        return contactKey(packet(job,input.email))===authority.contact_key
      }},
    async account(){
      const email=await store.account()
      if(email!==actor)stop()
      await current()
      return email
    },
    read:()=>store.read(),
    async history(){
      await current()
      if(owner===caller)return store.history()
      // The narrow server-only projection contains only duplicate identifiers.
      // It never travels through the helper's browser or their private records.
      const result=await channel.call('shared_delivery_prior',args,timeout())
      if(result?.applicant_id!==owner||result.seal!==authority.seal||!Number.isSafeInteger(result.total))stop()
      return historyItems(owner,result.items,result.total)
    },
    async reserveStart(revision,data,event,pin,once){
      if(once||revision!==input.revision||event.payload.run.initiatedBy!==actor||store.held)stop()
      await current()
      return log.reserve(owner,revision,data,event,pin,false)
    },
    write:(rev,data,evidence)=>log.project(owner,rev,data,evidence)
  }
}
