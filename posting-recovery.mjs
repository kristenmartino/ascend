import {publicPosting,capturePosting,descriptionKind} from './posting.mjs'
import {isSubmitted,matchJob} from './workflow.mjs'

export const recoveryLimit=20

function available(job){
  return ['Saved','Preparing'].includes(job.status)&&!isSubmitted(job)&&!job.dispatch&&
    !job.externalSubmission&&!job.versions?.some(v=>v.approvedAt||v.submittedAt)&&
    ['empty','summary','short'].includes(descriptionKind(job))&&
    !['edited','pasted'].includes(job.postingInfo?.kind)
}

export function recoveryRows(data){
  const links=new Map()
  for(const job of data.jobs){
    const url=publicPosting(job.url)?.url
    if(url)links.set(url,(links.get(url)||0)+1)
  }
  return data.jobs.filter(available).map(job=>{
    const url=publicPosting(job.url)?.url
    let issue=''
    if(!url)issue='Paste the full posting in Role.'
    else if(links.get(url)!==1||matchJob(job,data.jobs).kind!=='new')issue='Review possible duplicates and history first.'
    else if(job.postingInfo?.validThrough&&Date.parse(job.postingInfo.validThrough)<Date.now())issue='Check the expired posting in Role.'
    return {job,url,issue}
  })
}

function selected(data,ids){
  const wanted=new Set(ids)
  const rows=recoveryRows(data).filter(r=>wanted.has(r.job.id))
  if(!ids.length||ids.length>recoveryLimit||wanted.size!==ids.length||rows.length!==ids.length||rows.some(r=>r.issue))
    throw Error('Selection changed. Review the roles again.')
  return rows
}

function verify(job,result){
  if(!Number.isFinite(Date.parse(result?.checkedAt))||
    (result.validThrough&&!(Date.parse(result.validThrough)>=Date.now()))||
    result.description.length>80000||/\0|(?:\.\.\.|…)\s*$/.test(result.description)||
    (job.reqId&&result.reqId&&String(result.reqId)!==String(job.reqId)))
    throw Error('Check the original posting.')
  return capturePosting(job,result)
}

// Send only normalized public links. Retain previews in this tab until explicit save.
export async function previewPostings(data,ids,readPosting,signal){
  const rows=selected(data,ids)
  let index=0
  const results=new Array(rows.length)
  async function worker(){
    while(index<rows.length){
      signal.throwIfAborted()
      const i=index++,{job,url}=rows[i]
      try{
        const result=await readPosting(url,signal)
        verify(job,result)
        results[i]={job,result}
      }catch{
        results[i]={job,issue:'Could not verify this posting. Check the employer, title and link in Role, then paste the full text.'}
      }
      signal.throwIfAborted()
    }
  }
  await Promise.all(Array.from({length:Math.min(3,rows.length)},worker))
  return results
}

export function recoverPostings(data,previews,ids,actor){
  if(!actor)throw Error('Sign in again.')
  const updates=new Map()
  const at=new Date().toISOString()
  for(const {job} of selected(data,ids)){
    const preview=previews.find(row=>row.job.id===job.id)
    if(!preview?.result||preview.job!==job)throw Error('A role changed. Preview it again before saving.')
    const next=verify(job,preview.result)
    updates.set(job.id,{...next,updatedBy:actor,updatedAt:at})
  }
  return {...data,jobs:data.jobs.map(job=>updates.get(job.id)||job)}
}
