import {isSubmitted,safeUrl} from './workflow.mjs'
import {emailIn} from './delivery.mjs'

const fold=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
const lines=pairs=>(Array.isArray(pairs)?pairs:[]).map(p=>p.question+'\n'+p.answer).join('\n\n')
const imported=x=>x.applied&&!/\b(?:pending|identified|draft|not (?:applied|submitted)|prepared)\b/i.test(x.portal||'')

// Use the version marked submitted, never the latest draft, profile or answer book.
// One private history record may correspond to one tracker ID. Never merge by title.
export function archiveRows(hub){
  const history=new Map(hub.archive.filter(x=>x.recordId&&imported(x)).map(x=>[x.source+'|'+x.recordId,x]))
  const seen=new Set(),rows=[]
  for(const x of hub.roles){
    const job=x.job
    if(job?!isSubmitted(job):!imported(x))continue
    const h=job?history.get(x.source+'|'+job.id):x
    if(!job&&seen.has(x.key))continue
    if(h)seen.add(h.key)
    const v=job?.versions?.find(v=>v.submittedAt)
    const external=job?.externalSubmission
    const receipt=v?.dispatch?.state==='confirmed'?v.dispatch:null
    const extra=hub.get('n:submission:'+x.key)||h||{}
    const privateReported=hub.get('n:reported:'+x.key)?.text
    const reported=external?[...new Set([external.reportedResponses,privateReported].filter(Boolean))].join('\n\n'):
      privateReported||v?.reportedResponses||''
    const recorded=extra.responseText||''
    const answers=lines(receipt&&v.responses)
    const contact=lines(receipt&&v.contact)
    const availability=answers?'Captured':recorded?'Recovered':reported?'Recorded':
      receipt&&(receipt.answerCount===0||v.responses?.length===0)?'No screening questions':'Unavailable'
    const evidence=receipt?'Employer receipt confirmed':external?'External submission · Applied by '+external.appliedBy+' · Recorded by '+external.recordedBy:v?'Recorded manually':extra.evidence||'Application history'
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
    if(extra.resumeName)docs.push(['Résumé filename',extra.resumeName])
    if(extra.resumeText)docs.push(['Recovered résumé',extra.resumeText])
    if(extra.letterText)docs.push(['Recovered cover letter',extra.letterText])
    const response=[answers,recorded,reported].filter(Boolean).join('\n')
    const index=fold([company,title,ref,applied,x.source,x.location,x.label,h?.portal,h?.recordId,job?.id,
      contact,response,receipt?.email,external?.appliedBy,external?.recordedBy,...docs.map(d=>d[1])].join(' '))
    rows.push({key:x.key,job,company,title,source:x.source,applied,ref,url,location:x.location,
      status:x.label,version:v?.number,receipt,availability,evidence,answers,recorded,reported,contact,docs,
      hasAnswers:!!response,response,index})
  }
  return rows.sort((a,b)=>(b.applied||'').localeCompare(a.applied||''))
}
export function findSubmissions(rows,query,filter='',source=''){
  const words=fold(query).split(' ').filter(Boolean)
  return rows.filter(x=>(!source||x.source===source)&&(!filter||(filter==='With answers'?x.hasAnswers:x.availability===filter))&&
    words.every(w=>x.index.includes(w)))
}
