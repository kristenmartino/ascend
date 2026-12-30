import {archiveRows} from '../archive.mjs'
import {hash,requireThat as need} from '../review/material.mjs'
import {address,incoming} from './message.mjs'
import {trails,noteKey} from './timeline.mjs'

const fold=t=>String(t||'').normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim()
const phrase=(text,value)=>(' '+text.replace(/[^\p{L}\p{N}]+/gu,' ')+' ').includes(' '+fold(value).replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ')
function classify(text){
  if(/password|verification code|sign.in code|one.time|security code|log.?in code|(?:verify|confirm|activate) (?:your )?(?:account|e-?mail)|account activation|job alert|unsubscribe from alerts|^fwd?:/i.test(text))return
  if(/move forward with other candidates|not (?:be )?(?:moving forward|selected|proceeding)|decided (?:not to proceed|to pursue other)|regret to inform/.test(text))return 'rejection'
  if(/(?:invite|schedule|arrange|availability).{0,55}interview|interview invitation/.test(text))return 'interview'
  if(/(?:invite|complete|take).{0,40}assessment/.test(text))return 'assessment'
  if(/received your application|your application (?:was|has been) received|thank you for applying.{0,140}(?:resume|application) has been received/.test(text))return 'confirmation'
  if(/your (?:application|candidacy)|recruiting|interview|application update/.test(text))return 'response'
}
const byTime=(a,b)=>a.at-b.at||a.id.localeCompare(b.id)

// Build private note proposals from submitted records. The sender directory
// is owner-supplied metadata, never inferred from mail or job descriptions.
// This has no save, approval, status, weekly-credit or reconciliation capability.
export async function reviewInbox({hub,mail,senders,since,until,now=Date.now}){
  need(hub.owner&&hub.owner===mail.owner&&mail.mailbox&&hub.ready===true,'identity')
  need(Number.isSafeInteger(since)&&since<until&&Number.isSafeInteger(until)&&until<=now()+1,'window')
  const rows=archiveRows(hub)
  const notes=new Map(),seen=new Map(),pending=new Map(),review=[]
  const changed=new Set()
  for(const r of rows){
    const {primary:note,linked,changed:stale}=trails(hub,r)
    if(stale)changed.add(r.key)
    for(const trail of [note,linked]){
      for(const event of trail?.events??[]){
        const prior=seen.get(event.id)
        if(prior&&prior!==r.key){changed.add(prior);changed.add(r.key)}
        seen.set(event.id,r.key)
      }
    }
    notes.set(r.key,note?{...note}:{owner:hub.owner,company:r.company,title:r.title,ref:r.ref??null,applied:r.applied,events:[]})
  }
  const messages=await mail.read({since,until})
  need(mail.owner===hub.owner&&hub.ready===true,'identity')
  for(const m of messages){
    const at=Date.parse(m.receivedDateTime)
    if(!incoming(m,mail.mailbox)||!(at>=since&&at<until))continue
    const text=fold([m.subject,m.bodyPreview].join(' ')),kind=classify(text)
    if(!kind)continue
    const id=hash(['mail',mail.owner,mail.mailbox,m.internetMessageId||m.id])
    const refs=[...text.matchAll(/\b(?:requisition|req|job)\s*(?:id|number|no\.?|#)\s*[:#-]?\s*([\w.-]*\d[\w-]*)/g)].map(x=>x[1])
    const candidates=rows.filter(r=>r.title&&r.company&&phrase(text,r.company)&&phrase(text,r.title))
    const row=candidates.length===1?candidates[0]:null
    const reason=!row?'no_unique_role':row.linkConflict||row.actorConflict||changed.has(row.key)||(seen.has(id)&&seen.get(id)!==row.key)?'history_conflict':
      !/^\d{4}-\d{2}-\d{2}$/.test(row.applied)||!(at>=Date.parse(row.applied))?'date':
      refs.some(ref=>ref!==fold(row.job?.reqId||row.ref))?'posting':null
    const senderKnown=row&&senders.get(row.key)?.has(address(m.from))===true
    if(reason||!senderKnown){review.push({id,kind,at,reason:reason||'sender'});if(reason||senders.has(row.key))continue}
    if(seen.has(id))continue
    seen.set(id,row.key)
    const note=notes.get(row.key)
    note.events=[...note.events,{id,kind,at,senderKnown}].sort(byTime)
    need(note.events.length<=500&&noteKey(row).length<=420,'history_full')
    pending.set(noteKey(row),note)
  }
  return {changed:changed.size,privateChanges:[...pending].map(([key,data])=>({key,data})),review}
}
