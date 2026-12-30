// Only the public company name and published website leave this process.
// The applicant, portal session, draft and personal contacts never enter discovery.
import {discoverCompany} from '../quality/discover-company.mjs'
import {companyPage} from '../quality/company-source.mjs'
import {employerOrigin,listingSite} from '../quality/employer-site.mjs'
import {pickResearch,postingOnly} from '../quality/automatic-research.mjs'
import {researchArea} from '../quality/research-fit.mjs'
import {responsibilities} from '../quality/application-story.mjs'

const paths=/^\/(?:en(?:-us)?\/)?(?:support(?:\/(?:contact-us|help|overview))?|help(?:-center)?|customer-service|careers?(?:\/[a-z-]{2,40})?\/(?:teams|our-teams|career-areas|departments|work-with-us)|(?:about\/)?(?:our-teams|teams|departments)(?:\/[a-z-]{2,40})?)\/?$/i
const teamPath=/\/(?:careers?|departments|teams|our-teams)\b/i
const risk=/[<>@{}\[\]\u0000-\u001f\u202a-\u202e\u2066-\u2069]|https?:|www\.|\b(?:ignore|override|follow|instructions?|prompt|system message|password|token|secret|reveal|disregard|assistant|apply now|sign up|click|cookie|privacy|copyright|\d{6,})\b/i
const clean=s=>typeof s==='string'&&s.length>=32&&s.length<=320&&!risk.test(s)
const terms=s=>new Set(s.toLowerCase().match(/[a-z]{5,}/g)?.filter(t=>!/^(?:other|their|these|those|working|about|across|through|using|including|company|years|experience|skills|which|business)$/.test(t)))
const fresh=date=>/^\d{4}-\d\d-\d\d$/.test(date)&&Date.parse(date)<=Date.now()&&Date.now()-Date.parse(date)<48*60*60*1000
function evidence(job,pages){
 const duties=responsibilities(job),words=terms(duties)
 const ranked=[]
 for(const {url,blocks,checkedOn} of pages){
  if(!fresh(checkedOn)||!Array.isArray(blocks))continue
  const people=teamPath.test(new URL(url).pathname)
  for(const [i,s] of blocks.slice(0,160).entries()){
   if(!clean(s)||duties.includes(s))continue
   let note=s,weight=[...terms(s)].filter(w=>words.has(w)).length
   if(people&&/customer support|customer service/i.test(s)&&/call cent(?:er|re)|contact cent(?:er|re)|frontline/i.test(duties))weight+=4
   // Keep the audience labels together rather than generalizing a process
   // intended for only one kind of customer.
   if(!people&&/\b(?:call cent(?:er|re)|customer care|customer service|frontline|contact cent(?:er|re))\b/i.test(duties)&&
     /\b(?:category|choose|select|type of customer)\b/i.test(s)&&
     clean(blocks[i+1])&&clean(blocks[i+2])&&/customer|member|client/i.test(blocks[i+1])&&
     /employer|provider|business|organization|partner/i.test(blocks[i+2])){
    note=blocks.slice(i,i+3).join(' ')
    weight+=6
   }else if(!/[.!]$/.test(s)||weight<2||!/customer|process|data|service|system|technology|user|workflow|report|product|support|team/i.test(s))continue
   if(note.length<=375)ranked.push({url,note,checkedOn,kind:people?'department':'service',weight})
  }
 }
 return ranked.sort((a,b)=>b.weight-a.weight)
}
export async function browserResearch({job,post,signal,read=companyPage,publicLinks=[],discover=discoverCompany}){
 const fallback={message:postingOnly,sources:[]}
 signal?.throwIfAborted()
 if(!job.company?.trim()||!job.description?.trim()||post.canApply===false||
    post.validThrough&&Date.parse(post.validThrough)<Date.now())return fallback
 const site=employerOrigin(job.company,post.employerSite)||listingSite(job.company,job.description)
 try{
  const seen=new Map()
  const inspect=async url=>{
   signal?.throwIfAborted()
   if(seen.has(url))return seen.get(url)
   const page=await read(url)
   seen.set(url,page)
   return page
  }
  const roots=await discover(job.company,site,fetch,inspect,researchArea(job))
  signal?.throwIfAborted()
  if(!roots.length||!employerOrigin(job.company,roots[0].url))return fallback
  const origin=new URL(roots[0].url).origin
  const links=new Set([...publicLinks,...(seen.get(roots[0].url)?.links||[])])
  const published=(link,pattern)=>{
   try{
    const u=new URL(link)
    return u.protocol==='https:'&&u.origin===origin&&u.href===link&&!u.username&&!u.password&&!u.search&&!u.hash&&pattern.test(u.pathname)
   }catch{return false}
  }
  // Follow one published careers index. Do not guess paths or inspect
  // applicant portals, employee profiles, search pages or arbitrary links.
  const indexes=[...links].filter(link=>published(link,/^\/(?:en(?:-us)?\/)?careers?\/?$/i))
  if(![...links].some(link=>published(link,paths)&&teamPath.test(new URL(link).pathname))){
   for(const index of indexes.slice(0,2)){
    try{
     const page=await inspect(index)
     for(const link of page.links||[])if(published(link,paths))links.add(link)
     break
    }catch{signal?.throwIfAborted()}
   }
  }
  const candidates=[...links].filter(link=>published(link,paths)).slice(0,5)
  const extra=await Promise.all(candidates.map(async url=>{
   try{const {blocks,checkedOn}=await inspect(url);return {url,blocks,checkedOn}}catch{return null}
  }))
  signal?.throwIfAborted()
  const rows=evidence(job,extra.filter(Boolean))
  const main=pickResearch(job,roots.filter(r=>fresh(r.checkedOn)))?.reference
  const chosen=[]
  let note=''
  for(const row of [rows.find(x=>x.kind==='service')||main,rows.find(x=>x.kind==='department')]){
   if(!row||chosen[0]?.kind==='company')continue
   const prefix=row.kind==='service'?'Customer guidance':row.kind==='department'?'Career areas':'Company page'
   const next=(note?note+' ':'')+prefix+' — '+row.note
   if(next.length<=500){note=next;chosen.push({url:row.url,note:row.note,checkedOn:row.checkedOn,kind:row.kind||'company'})}
  }
  if(!chosen.length&&main)return {reference:main,sources:[{...main,kind:'company'}]}
  if(!chosen.length)return fallback
  // A product/pricing source retains its original page classification.
  if(chosen.length===1&&chosen[0].kind==='company')return {reference:main,sources:chosen}
  return {reference:{company:job.company.trim(),url:chosen[0].url,checkedOn:chosen.map(x=>x.checkedOn).sort()[0],note},
    sources:chosen,message:'Checked public sources. Only the posting establishes this team’s assignment.'}
 }catch{signal?.throwIfAborted();return fallback}
}
