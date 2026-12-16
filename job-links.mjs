import {blankJob,importSelected,matchJob,safeUrl,scoreJob,today} from './workflow.mjs'
import {capturePosting,pastePosting,publicPosting} from './posting.mjs'
import {batchLimit,candidates} from './daily.mjs'
import {defaultCriteria,linkFit} from './link-fit.mjs'

// One preparation set at a time. Never forward a pasted URL to a generic fetcher.
export const linkLimit=batchLimit
export function splitLinks(text){
  const links=text.trim().split(/(?:\s+|[,;](?=https?:\/\/))/i).filter(Boolean).map(v=>v.replace(/[,;]$/,''))
  if(!links.length||links.length>linkLimit)throw Error('Enter 1–'+linkLimit+' job links at a time.')
  return links
}
function cleanLink(input){
  if(typeof input!=='string'||input.length>2048||!/^https:\/\//i.test(input)||!safeUrl(input))return ''
  const known=publicPosting(input)
  if(known)return known.url
  const u=new URL(input)
  if(u.port||!u.hostname.includes('.')||/^(?:\d+\.){3}\d+$/.test(u.hostname))return ''
  // A fallback is only a reference for a pasted description. Keep simple job IDs
  // but avoid saving session tokens, tracking fields and private fragments.
  const params=new URLSearchParams()
  for(const [k,v] of u.searchParams){
    if(/^(?:job|jobid|job_id|jobNumber|jobReqId|id|jk|gh_jid|reqid|requisitionid|postingid|currentJobId|vacancyId|jobCode|jobPostingId)$/i.test(k)&&/^[\w-]{1,100}$/.test(v))params.set(k,v)
  }
  if(['linkedin.com','www.linkedin.com'].includes(u.hostname)&&/^\/jobs(?:\/|$)/.test(u.pathname)){
    const id=u.searchParams.get('currentJobId')
    return /^\d+$/.test(id||'')?'https://www.linkedin.com/jobs/view/'+id:''
  }
  const route=/^#!?\//.test(u.hash)
  if(route&&!/^#!?\/[a-z0-9_./-]{1,500}$/i.test(u.hash))return ''
  if(!route&&!params.size&&(u.pathname==='/'||/^\/(?:jobs?|openings?|careers?|apply|search)\/?$/i.test(u.pathname)))return ''
  params.sort()
  u.search=params.toString()
  if(!route)u.hash=''
  return u.href
}
function linkKey(input){
  const link=cleanLink(input)
  const src=publicPosting(link)
  if(!src)return link
  if(['builtin','linkedin','nextera','dice','apex','experis','mercor'].includes(src.provider))return src.provider+':'+src.id
  return src.target.toLowerCase()
}
export function orderedCandidates(pool,byFit){
  return byFit?[...pool].sort((a,b)=>(b.score??-1)-(a.score??-1)):pool
}
export function withFit(job,criteria=defaultCriteria){
  const {ratings,reasons}=linkFit(job,criteria)
  return {...job,ratings,unrated:false,autoFit:{reasons}}
}
export function updateCriteria(data,criteria){
  // Only automatically rated opportunities still awaiting preparation follow
  // the shared defaults. Manual overrides and previously prepared work stay put.
  return {...data,linkCriteria:criteria,jobs:data.jobs.map(j=>j.autoFit&&j.status==='Saved'&&!j.versions?.length?withFit(j,criteria):j)}
}
function opportunity(url,fields,manual){
  const take=(v,limit)=>typeof v==='string'&&v.length<=limit&&!v.includes('\0')?v.trim():''
  const company=take(fields.company,260),title=take(fields.title,400)
  if(!company||!title)throw Error('Enter a company and job title.')
  const draft={...blankJob(),url,company,title,location:take(fields.location,500),pay:take(fields.pay,300),
    reqId:take(fields.reqId,160),source:new URL(url).hostname.replace(/^www\./,''),discoveredOn:today(),fromLink:true}
  const description=take(fields.description,80000)
  if(/(?:position|job|posting) (?:has been filled|is no longer available|has expired)|no longer accepting applications/i.test(description))
    throw Error('Check that this posting is still open.')
  if(manual)return pastePosting(draft,description)
  if(!description||!Number.isFinite(Date.parse(fields.checkedAt))||
    (fields.validThrough&&!(Date.parse(fields.validThrough)>Date.now())))throw Error('Unavailable posting')
  return capturePosting(draft,{url:fields.url,company,title,description,checkedAt:fields.checkedAt,validThrough:fields.validThrough})
}

export async function collectLinks(text,{data,history=[],readPosting,signal,progress=(_done,_total)=>{},manual=null}){
  const links=splitLinks(text)
  const known=new Set([...data.jobs,...history].map(j=>linkKey(j.url)).filter(Boolean))
  const seen=new Set()
  const rows=links.map((input,i)=>{
    const url=cleanLink(input),key=linkKey(url)
    if(!url)return {i,kind:'invalid',message:'Use a full HTTPS link to one public job.'}
    if(known.has(key)||seen.has(key))return {i,url,kind:'duplicate',message:known.has(key)?'Already in the pipeline or your history.':'Repeated link in this batch.'}
    seen.add(key)
    return {i,url,kind:'pending'}
  })
  // Limit concurrent requests, then resolve same-title/requisition collisions
  // in input order, independently of network timing.
  let index=0,finished=0
  async function worker(){
    while(index<rows.length){
      signal?.throwIfAborted()
      const row=rows[index++]
      if(row.kind==='pending'){
        const src=publicPosting(row.url)
        try{
          if(!manual&&(!src||!readPosting))throw Error()
          const result=manual||await readPosting(src.url,signal)
          row.job=opportunity(row.url,result,!!manual)
        }catch(e){
          signal?.throwIfAborted()
          if(manual)throw e
          row.kind='fallback'
          row.message=src?'Couldn’t verify this posting. Check it is still open.':'This site needs the full posting text.'
        }
      }
      progress(++finished,rows.length)
    }
  }
  await Promise.all(Array.from({length:Math.min(3,rows.length)},worker))
  signal?.throwIfAborted()
  const existing=[...data.jobs,...history]
  const additions=[]
  for(const row of rows){
    if(!row.job)continue
    const match=matchJob(row.job,existing)
    if(match.kind!=='new'){
      row.kind=match.kind
      row.message=match.kind==='duplicate'?'Already in the pipeline, this batch or your history.':'Same employer and title. Check the existing role before adding another.'
      continue
    }
    row.job=withFit(row.job,data.linkCriteria)
    row.score=scoreJob(row.job,data.weights).score
    row.kind='new'
    existing.push(row.job)
    additions.push(row.job)
  }
  return {rows,additions}
}

// Produce one revision-guarded write. The current set, previously submitted
// versions and the submission pause are never modified by link intake.
export function queueLinks(data,collected,actor){
  let {rows,additions}=collected
  if(!additions.length)return {rows,next:null}
  const next=importSelected(data,additions,actor)
  const eligible=candidates(next)
  const scored=orderedCandidates(eligible.filter(r=>r.score!=null),true)
  const ranks=new Map(scored.map((r,i)=>[r.job.id,i+1]))
  const added=new Map(next.jobs.slice(0,additions.length).map(job=>[job.url,job]))
  rows=rows.map(row=>{
    if(row.kind!=='new')return row
    const job=added.get(row.url)
    const rank=ranks.get(job.id)
    if(!rank)throw Error('One role changed or is no longer eligible. Check your links before retrying.')
    return {...row,job,rank,total:ranks.size,kind:'added'}
  })
  return {next,rows:rows.sort((a,b)=>(a.rank??Infinity)-(b.rank??Infinity))}
}
