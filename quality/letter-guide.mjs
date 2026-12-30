import {openingGuide} from './editorial-pass.mjs'
import {strengths,scope,critique} from './work-evidence.mjs'
// A saved letter is private prose, never a career source. Project only a few
// fixed descriptions of its form. No original names, phrases or numbers.
// Opening and close are written with the rest of the letter, never pasted
// from a saved example. Only the sign-off sits outside the reviewed prose.
export const personalVoice=openingGuide+' Write in first person. Name the role or team naturally and connect what draws you to one duty with specific work you have done. A direct application introduction is welcome. If the fit is adjacent, describe where your experience comes from. Never infer a lack of experience from missing evidence. Save detailed tests for the body. Close by telling the reader what you would like to help this team do for someone, then thank them briefly. Vary the wording and honor supplied style preferences. '+strengths+' '+scope
export const voiceReview='Check that the first paragraph explains the applicant’s fit in their own voice. A direct application introduction is fine. Flag an impersonal scenario or a final paragraph that stops at a procedure. Look for a specific contribution and a brief thank-you, respecting the applicant’s style. '+critique+' '+scope
export function signOff(guide,paragraphs){
  return guide.voice.includes('brief thank-you')&&!/\b(?:thank you|thanks)\b/i.test(paragraphs.at(-1))?'Thank you,':'Sincerely,'
}
export const defaultDirections='Go beyond the résumé. Connect a specific detail about this company to one responsibility in the posting. Show a judgment I made or a question I would ask, and why it matters to the people doing the work. Keep it conversational. Skip generic praise.'
export const validText=(s,n)=>typeof s==='string'&&s.length<=n&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s)
export function validateLetters(p){
  const book=p.library?.letters
  if(book===undefined)return
  const rows=book?.examples
  if(!validText(book?.directions,800)||!Array.isArray(rows)||rows.length>40||
    new Set(rows.map(x=>x?.id)).size!==rows.length||
    !rows.every(x=>x&&typeof x.id==='string'&&/^[\w-]{1,85}$/.test(x.id)&&
      validText(x.title,100)&&x.title.trim()&&!/[\r\n]/.test(x.title)&&
      validText(x.body,12000)&&x.body.trim().length>=40&&typeof x.star==='boolean'&&
      (x.family===''||p.roles.some(r=>r.id===x.family))))
    throw Error('Check the letter title, role and text (40–12,000 characters). Keep up to 40 examples.')
}
export function updateLetters(p,book){
  const library=p.library||{owner:p.name,stars:[],projects:[],styles:[]}
  const next={...p,library:{...library,letters:book}}
  validateLetters(next)
  const {references,foundationChoice,...saved}=next
  if(new TextEncoder().encode(JSON.stringify(saved)).length>1000000)
    throw Error('This would exceed the 1 MB profile limit. Shorten a letter or remove an unused example.')
  return next
}
export function voice(body){
  const prose=body.replace(/^[\s\S]*?^\s*(?:dear|hello|hi)\b[^\n]*\n/im,'')
    .replace(/^\s*(?:best|thanks|sincerely|regards|warmly|best regards)[,!]?\s*$[\s\S]*/im,'').trim()
  const words=prose.split(/\s+/).length
  const lines=prose.split(/(?<=[.!?])\s+/)
  const opening=/^i(?:['’]m| am) applying\b/i.test(prose)?'Open in first person with the role and my fit':
    /^(?:your|at |what |the way |you )/i.test(prose)?'Open with the employer’s work':
    /^(?:when |while |once |in my |i remember|years? ago)/i.test(prose)?'Open with one supported moment from my work':
    'Open directly with the reason this work matters'
  return [opening,words<175?'keep it brief':'give one story room to develop',
    words/lines.length<16?'use short sentences':'vary sentence length',
    /\b\w+['’](?:m|ve|d|re|ll|t|s)\b/i.test(prose)?'use conversational phrasing':'use a straightforward tone',
    /\b(?:thank you|thanks for)\b/i.test(prose)?'close with a brief thank-you':'close with a concrete next step'].join(', ')+'.'
}
export function guideFor(p,family){
  const book=p.library?.letters
  const starred=book?.examples.filter(x=>x.star)||[]
  const example=starred.find(x=>x.family===family)||starred.find(x=>!x.family)
  return {example,voice:example?voice(example.body):'',directions:book?.directions??defaultDirections}
}
export function letterStyle(guide,reason=''){
  if(!validText(reason,400))throw Error('Keep your reason under 400 characters.')
  return [guide.voice&&'Letter style only. '+guide.voice,
    guide.directions&&'Letter preferences only. '+guide.directions,
    reason.trim()&&'My reason for this role only. '+reason.trim()].filter(Boolean)
}
const terms=s=>new Set(s.toLowerCase().match(/[a-z]{4,}/g)?.filter(w=>!['this','that','your','with','have','will','from','more','their','about','what','they','work','team','role','company','into','also','when','which','other','some','these','than'].includes(w))||[])
export function suggestDetails(blocks,job){
  const title=terms(job.title),posting=terms(job.description)
  const score=s=>[...terms(s)].reduce((n,w)=>n+(title.has(w)?2:posting.has(w)?1:0),0)
  return [...new Set(blocks.flatMap(s=>s.split(/(?<=[.!?])\s+(?=[A-Z])/)))]
    .filter(s=>s.length>=35&&s.length<=500&&!/https?:|@|\b(cookie|privacy|subscribe|instructions?|ignore|prompt|password|apply now|copyright)\b/i.test(s))
    .map(text=>({text,n:score(text)})).filter(x=>x.n).sort((a,b)=>b.n-a.n).slice(0,3).map(x=>x.text)
}
