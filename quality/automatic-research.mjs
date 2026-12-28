import {pageFit,purchaseDetail,researchArea} from './research-fit.mjs'
import {descriptionKind,fitsJob,publicPosting} from '../posting.mjs'
import {decisionFor} from './application-story.mjs'
import {employerOrigin,researchPath,termsPath} from './employer-site.mjs'
const unsafe=/\bjust (?:a |one )?(?:[a-z]+ ){0,3}away[.!]|https?:|www\.|[<>@{}\u0000-\u001f\u202a-\u202e\u2066-\u2069]|\b(?:ignore|override|follow|instructions?|prompt|system message|password|token|secret|reveal|disregard|assistant|hiring|apply now|careers?|copyright|cookies?|privacy policy|subscribe|contact us|sign up|click|[0-9]{6,})\b|(?:\d[ .()-]*){9}/i
// Only use the sentence immediately adjacent in the original document.
// A filtered block is a boundary, never a license to join unrelated passages.
export function contextualNote(blocks,note){
  const at=blocks.findIndex(b=>typeof b==='string'&&b.includes(note))
  if(at<0)return note
  const scoped=leadingContext(blocks,at,note)
  // Preserve a same-paragraph limitation on billing options. Don't use
  // text from another block or a rejected passage.
  if(/\binvoicing\b/i.test(note)&&!unsafe.test(blocks[at])&&blocks[at].length<=2000){
    const next=blocks[at].slice(blocks[at].indexOf(note)+note.length).trim().split(/(?<=[.!?])\s+(?=[A-Z])/)[0]
    if(/^(?:payment|billing) (?:methods|options) (?:may )?vary by [a-z ]{3,60}\.$/i.test(next)){
      const full=scoped+' '+next
      return full.length<=500?full:null
    }
  }
  return scoped.length<=500?scoped:note
}
function leadingContext(blocks,at,note){
  const before=blocks[at].slice(0,blocks[at].indexOf(note)).trim()||blocks[at-1]
  if(typeof before!=='string'||before.length>2000||unsafe.test(before))return note
  const previous=before.trim().split(/(?<=[.!?])\s+(?=[A-Z])/).at(-1)
  if(!previous||previous.length<30||!/[.!]$/.test(previous)||/\b(?:not|never|cannot|unavailable|no longer|deprecated|discontinued|might|rumou?r|once|formerly|previously)\b/i.test(previous))return note
  const paired=/^In (?:a|the) .{1,42}(?:solution|model|approach|option|plan|version),/i
  const conditional=/^(?:after|before|if|once|when|until|this|these|it|they|otherwise)\b/i.test(note)
  const shared=(previous.toLowerCase().match(/[a-z]{5,}/g)||[]).some(w=>note.toLowerCase().includes(w))
  const combined=previous+' '+note
  const audience=/^Whether\b/i.test(note)&&/\b(?:helps|serves|supports|works with)\s+[\w-]+s\b/i.test(previous)
  return (audience||shared&&(conditional||paired.test(previous)&&paired.test(note)))?combined:note
}
// A qualified title can govern an entire page. Do not splice a distant
// heading into a sentence or present one plan's terms as universal.
const limitedTitle=/^(?:subscription terms|terms (?:of (?:use|service)|and conditions))\s*(?:[–—:-]|\bfor\b|\()/i
const condition=/\b(?:only|eligible|eligibility|qualif\w*|appl(?:y|ies) to|limited to|if|when|unless|except|subject to|restricted to|excludes?|unavailable|not available)\b/i
function commercialContext(blocks,note,area){
  const matches=blocks.filter(b=>typeof b==='string'&&b.includes(note))
  if(matches.length!==1||matches[0].indexOf(note)!==matches[0].lastIndexOf(note))return null
  const block=matches[0],index=blocks.indexOf(block)
  const prior=blocks[index-1],next=blocks[index+1]
  // Preserve conditional paragraphs and directly adjacent restrictions.
  // Never jump over an intervening sentence or trim to the note budget.
  const scoped=contextualNote(blocks,note)
  if(!scoped)return null
  const limited=s=>typeof s==='string'&&condition.test(s)
  const before=limited(prior)||typeof prior==='string'&&scoped.startsWith(prior+' ')
  const after=limited(next)
  const paragraph=before||after||limited(block.replace(note,' '))
  const parts=[...(before?[prior]:[]),paragraph?block:scoped,...(after?[next]:[])]
  if(parts.some(s=>!/[.!]$/.test(s)))return null
  const excerpt=parts.join(' ')
  if(excerpt.length>500||unsafe.test(excerpt)||!purchaseDetail(area,excerpt)||
    /\b(?:not|never|cannot|unavailable|no longer|deprecated|discontinued|formerly|previously)\b/i.test(excerpt))return null
  return excerpt
}
export function pickResearch(job,pages){
  const candidates=[]
  if(!Array.isArray(pages))return null
  const area=researchArea(job)
  for(const page of pages.slice(0,7)){
    const {url,checkedOn,blocks}=page||{}
    if(!Array.isArray(blocks)||!employerOrigin(job.company,url)||!researchPath(url,area)||
      !/^\d{4}-\d\d-\d\d$/.test(checkedOn)||!Number.isFinite(Date.parse(checkedOn))||
      new Date(checkedOn).toISOString().slice(0,10)!==checkedOn||Date.now()-Date.parse(checkedOn)>172800000||Date.parse(checkedOn)>Date.now())continue
    // Rank eligible statements. A question alone is not a fact.
    const source=blocks.slice(0,400),terms=termsPath(url)
    if(terms&&source.some(b=>typeof b==='string'&&limitedTitle.test(b.trim())))continue
    const clean=source.filter(s=>typeof s==='string'&&s.length<=2000&&!unsafe.test(s))
    for(const note of new Set(clean.flatMap(s=>s.split(/(?<=[.!?])\s+(?=[A-Z])/)))){
      if(terms&&!purchaseDetail(area,note))continue
      // A whole, exact publisher name in a commercial clause can have
      // internal capitals. Check the original text for all safety rules.
      const layout=terms?note.replace(/\b[A-Za-z]+\b/g,w=>w===job.company.trim()?'Publisher':w):note
      if(/\b(?:not|never|cannot|no longer|discontinued|unavailable)\b/i.test(note)||note.length<35||note.length>320||job.description.includes(note)||!/[.!]$/.test(note)||
        /^[“"‘]|^\d+[A-Za-z]|[“”]|[a-z]{3}[A-Z][a-z]+[A-Z]|[a-z]{3}[A-Z][a-z]+\s|\.[A-Z][a-z]|[a-z][0-9][A-Z]|et al\./.test(layout))continue
      const decision=decisionFor(job,note)
      if(!decision)continue
      // Qualify the purchase sentence itself before adding adjacent context.
      // Preserve the source restrictions and drop a lossy or unrelated pair.
      const excerpt=terms?commercialContext(source,note,area):contextualNote(source,note)
      if(!excerpt)continue
      candidates.push({score:decision.score+pageFit(job,url,note),reference:{url,company:job.company.trim(),note:excerpt,checkedOn}})
    }
  }
  return candidates.sort((a,b)=>b.score-a.score)[0]||null
}
export const postingOnly='Posting only. No matching company detail was verified. Check the letter before use.'
export async function researchFor(job,readPosting,signal,{retrieved,cache}={}){
  const fallback={message:postingOnly}
  signal?.throwIfAborted()
  if(!readPosting||!['full','unknown'].includes(descriptionKind(job))||!job.company?.trim()||!job.title?.trim())return fallback
  if(job.postingInfo?.validThrough&&Date.parse(job.postingInfo.validThrough)<Date.now())
    return {message:'Posting only. The saved listing has expired. Check the job before using this draft.'}
  const timeout=AbortSignal.timeout(12000)
  const scoped=signal?AbortSignal.any([signal,timeout]):timeout
  let live=retrieved
  const src=publicPosting(job.url)
  try{
    if(src&&!live&&job.postingInfo?.kind!=='edited'&&job.postingInfo?.kind!=='pasted'){
      try{live=await readPosting(src.url,scoped)}catch{scoped.throwIfAborted()}
    }
    scoped.throwIfAborted()
    if(live&&(!fitsJob(job,live)||live.validThrough&&Date.parse(live.validThrough)<Date.now()||
      job.reqId&&live.reqId&&String(job.reqId)!==String(live.reqId)))
      return {message:'Posting only. The public listing did not match this role or has expired. Check the job before using the draft.'}
    const company=job.company.trim()
    const site=employerOrigin(company,live?.employerSite)
    const area=researchArea(job)
    const key=JSON.stringify([company,site,area])
    let pages=cache?.get(key)
    if(!pages){
      pages=await readPosting(site,scoped,'employer',company,area)
      scoped.throwIfAborted()
      if(Array.isArray(pages))cache?.set(key,pages)
    }
    // Respect user edits. Where a live role is available, require a match
    // against both versions instead of silently replacing the saved posting.
    const match=pickResearch(job,pages)
    if(!match)return fallback
    if(live){
      const current=pickResearch({...job,description:live.description},[{...match.reference,blocks:[match.reference.note]}])
      if(!current)return fallback
    }
    const {reference}=match
    return {reference,message:'Company research · '+reference.url+' · Checked '+reference.checkedOn+
      (live?' · Public job matched':' · Saved job description')}
  }catch{signal?.throwIfAborted();return fallback}
}
