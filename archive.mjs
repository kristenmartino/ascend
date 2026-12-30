import {submittedRole} from './career.mjs'
import {safeUrl} from './workflow.mjs'
import {emailIn} from './delivery.mjs'

const fold=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
const validPair=p=>typeof p?.question==='string'&&typeof p.answer==='string'
const lines=pairs=>(Array.isArray(pairs)?pairs:[]).filter(validPair).map(p=>p.question+'\n'+p.answer).join('\n\n')
const name=value=>typeof value==='string'?value.trim():''

// An external recorder can be a different person. Only a confirmed run
// identifies its sender. A previous manual handoff can belong to a helper.
function attribution(job,v,external,receipt){
  if(external)return {appliedBy:v?'':name(external.appliedBy),recordedBy:name(external.recordedBy),actorConflict:!!v}
  const candidates=[v?.submittedBy,receipt?.by,job?.submittedAt&&job.submittedBy].map(name).filter(Boolean)
  const actorConflict=new Set(candidates).size>1
  // A manually verified receipt records two actions. Never borrow the sender
  // or a newer job decision when the original recorder is missing.
  const decision=v?.dispatch
  const receivedDecision=decision?.state==='recorded'&&decision.reason==='received'
  let recordedBy=receipt?'':name(v?.submittedBy)
  if(receivedDecision){
    const matches=name(decision.decisionId)&&Number.isSafeInteger(v.number)&&
      decision.version===v.number&&decision.decidedAt===v.submittedAt
    recordedBy=matches?name(decision.decidedBy):''
  }
  return {appliedBy:actorConflict?'':candidates[0]||'',recordedBy,receivedDecision,actorConflict}
}
const combine=values=>[...new Set(values.filter(Boolean))].join('\n\n')

// Use the version marked submitted, never the latest draft, profile or answer book.
// One private history record may correspond to one tracker ID. Never merge by title.
export function archiveRows(hub){
  const rows=[]
  for(const x of hub.roles){
    if(!submittedRole(x))continue
    const job=x.job,h=job?x.history:x
    const keys=x.history?[x.key,h.key]:[x.key]
    const v=job?.versions?.find(v=>v.submittedAt)
    const external=job?.externalSubmission
    const receipt=v?.dispatch?.state==='confirmed'?v.dispatch:null
    // Both keys can have independent private records, including notes
    // saved before linkage. Keep receipt fields separate from those copies.
    const extras=[...keys.map(k=>hub.get('n:submission:'+k)),h].filter(Boolean)
    const {appliedBy,recordedBy,receivedDecision,actorConflict}=attribution(job,v,external,receipt)
    const approvedBy=name(v?.approvedBy)
    const initiatedBy=!actorConflict&&(receipt||receivedDecision)&&v.dispatch.version===v.number?name(v.dispatch.initiatedBy):''
    const privateReport=combine(keys.map(k=>hub.get('n:reported:'+k)?.text))
    const sharedReport=combine([external?.reportedResponses,v?.reportedResponses])
    const reported=combine([privateReport,sharedReport])
    const recorded=combine(extras.map(e=>e.responseText))
    const pairs=receipt&&Array.isArray(v.responses)?v.responses.filter(validPair).map(({question,answer})=>({question,answer})):[]
    const answers=lines(pairs)
    const contact=lines(receipt&&v.contact)
    const count=pairs.length
    const incomplete=!!receipt&&((receipt.answerCount!=null&&receipt.answerCount!==count)||
      (v.responses!=null&&(!Array.isArray(v.responses)||v.responses.length!==count)))
    const availability=receipt&&/^[0-9a-f]{64}$/.test(job?.privateDraft||'')?'Private draft':answers?(incomplete?'Partial':'Captured'):recorded?'Recovered':reported?'Recorded':
      receipt&&!incomplete&&(receipt.answerCount===0||v.responses?.length===0)?'No screening questions':'Unavailable'
    const evidence=receipt?'Employer receipt confirmed':external?
      'External submission · Applied by '+(appliedBy||'Unknown')+' · Recorded by '+(recordedBy||'Unknown'):
      v?'Recorded manually':extras.find(e=>e.evidence)?.evidence||'Application history'
    const company=v?.company||x.company,title=v?.title||x.title,applied=v?.appliedOn||x.applied
    const ref=v?.reqId||job?.reqId||h?.ref||job?.id
    const url=safeUrl(v?.url||x.url||h?.url)
    const docs=[]
    if(v){
      const from=receipt&&emailIn(v.resume)
      const sent=text=>from&&receipt.email?text.split(from).join(receipt.email):text
      const resume=sent(v.resume||'').trim()
      if(resume)docs.push([receipt?'Résumé sent':'Saved résumé',resume])
      if(v.coverLetter&&(!receipt||receipt.letter))docs.push(receipt?
        ['Cover letter sent',resume.split(/\r?\n/).slice(0,3).join('\n')+'\n\n'+sent(v.coverLetter)]:
        ['Saved cover letter',v.coverLetter])
      if(v.answers)docs.push(['Saved answer notes · submission unverified',v.answers])
    }
    for(const [field,label] of [['resumeName','Résumé filename'],['resumeText','Recovered résumé'],['letterText','Recovered cover letter']]){
      for(const text of new Set(extras.map(e=>e[field]).filter(Boolean)))docs.push([label,text])
    }
    const response=[answers,recorded,reported].filter(Boolean).join('\n')
    const index=fold([company,title,ref,applied,x.source,x.location,x.label,h?.portal,h?.recordId,h?.ref,job?.id,
      contact,response,receipt?.email,approvedBy,initiatedBy,appliedBy,recordedBy,...docs.map(d=>d[1])].join(' '))
    rows.push({key:x.key,historyKey:x.history?.key,linkConflict:x.linkConflict,job,company,title,source:x.source,applied,ref,url,location:x.location,
      status:x.label,version:v?.number,receipt,pairs,availability,evidence,answers,recorded,reported,contact,docs,
      approvedBy,initiatedBy,appliedBy,recordedBy,receivedDecision,actorConflict,incomplete,sharedReport,privateReport,hasAnswers:!!response,response,index})
  }
  return rows.sort((a,b)=>(b.applied||'').localeCompare(a.applied||''))
}
export function findSubmissions(rows,query,filter='',source=''){
  const words=fold(query).split(' ').filter(Boolean)
  // A linked row can contain all three kinds of evidence. Search each
  // category even if the primary badge shows a different one.
  const matches=x=>!filter||x.availability===filter||filter==='With answers'&&x.hasAnswers||
    filter==='Recovered'&&x.recorded||filter==='Recorded'&&x.reported
  return rows.filter(x=>(!source||x.source===source)&&matches(x)&&words.every(w=>x.index.includes(w)))
}
