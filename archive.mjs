import {submittedRole} from './career.mjs'
import {safeUrl} from './workflow.mjs'
import {emailIn} from './delivery.mjs'

const fold=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
const lines=pairs=>(Array.isArray(pairs)?pairs:[]).map(p=>p.question+'\n'+p.answer).join('\n\n')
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
    const reported=combine([...keys.map(k=>hub.get('n:reported:'+k)?.text),external?.reportedResponses,v?.reportedResponses])
    const recorded=combine(extras.map(e=>e.responseText))
    const answers=lines(receipt&&v.responses)
    const contact=lines(receipt&&v.contact)
    const availability=answers?'Captured':recorded?'Recovered':reported?'Recorded':
      receipt&&(receipt.answerCount===0||v.responses?.length===0)?'No screening questions':'Unavailable'
    const evidence=receipt?'Employer receipt confirmed':external?
      'External submission · Applied by '+external.appliedBy+' · Recorded by '+external.recordedBy:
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
      contact,response,receipt?.email,external?.appliedBy,external?.recordedBy,...docs.map(d=>d[1])].join(' '))
    rows.push({key:x.key,historyKey:x.history?.key,linkConflict:x.linkConflict,job,company,title,source:x.source,applied,ref,url,location:x.location,
      status:x.label,version:v?.number,receipt,availability,evidence,answers,recorded,reported,contact,docs,
      hasAnswers:!!response,response,index})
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
