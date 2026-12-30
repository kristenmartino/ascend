import {prepare,rates} from '../routing/packet.mjs'
import {checkWireSize} from '../routing/gateway.mjs'
import {postingExcerpt} from '../quality/project-bullets.mjs'
import {packageBoundary,protocol} from '../quality/hosted-strategy.mjs'
import {contributionReview} from '../quality/contribution.mjs'

// Each reviewer sees the same first draft and evidence, never a colleague's
// recommendations. Assign a different decision and unit of text to each.
const panel=Object.freeze({
 recruiter:'Recruiter. Own the first ten seconds of the résumé. Which job requirement should a screener see in the first two lines? Recommend one concrete cut, reorder or rewrite for the summary and explain the signal it restores.',
 manager:'Hiring manager. Decide what earns an interview for the central duty. Compare two employment examples and choose one to foreground. Identify a documented decision or deliverable and where to place it. Separate transferable experience from direct experience.',
 peer:'Future teammate. Trace one workflow in an experience bullet from action to check or exception. Find an ambiguous term or missing technical step. Give a precise, source-supported alternative a practitioner would trust. Leave headline and skill-list screening to others.',
 leadership:'Leader of the hiring function. Examine judgment, ownership and impact in the experience section. Find a contribution weakened by hedging or an inflated claim. Rewrite it at the strongest defensible level. Keep only metrics that explain a consequential decision. '+contributionReview,
 customer:'Lead of a team or client depending on this role. Identify the recipient from the posting. Read the cover letter from their perspective. What would they need to know or do next? Propose a sharper sentence about the handoff or decision. Keep hypothetical scenarios prospective and never invent their process.'
})
export function reviewerPrompt(role){
 if(!Object.hasOwn(panel,role))throw Error('Unknown reviewer')
 return packageBoundary+panel[role]+' Review only this assignment. Give one specific recommendation or explain what to keep. Identify the passage and supporting evidence ID or posting duty. Protect credit and factual limits. A separate auditor checks all claims. Mention a factual problem only if it changes your recommendation. No general checklist or preamble. Plain text, at most 55 words and 420 characters.'
}
export const reviewers=Object.freeze(Object.keys(panel))
export function selectReviewers(job){
 const named=/\b(?:provide|prepare|distribute|develop|deliver|support|serve|partner|produce)\w*\b[^.\n]{0,125}\b(?:clients?|customers?|(?:internal |external )?(?:teams?|business partners|users?|stakeholders?|partners?)|(?:account|sales|finance|operations|engineering|clinical|support|product) (?:teams?|managers?|directors?|leads?)|plan sponsors?)\b/i
 return named.test(job.description)?reviewers:reviewers.slice(0,4)
}
export function panelSpec(packet,role){
 if(role==='audit'){
  // Shorten repeated posting excerpts only. Keep every claim and citation.
  try {prepare(packet)} catch(e) {
   if(e.code!=='HOSTED_SIZE')throw e
   packet={...packet,input:{...packet.input,units:packet.input.units.map(u=>u.duties&&u.part!=='letter'?{...u,duties:postingExcerpt({title:u.title,company:u.company,description:u.duties},490,u.text)}:u)}}
  }
 }
 const spec=prepare(packet)
 if(spec.route.model!=='gpt-6.3-astra'||packet.task!=='package'||(packet.persona==='critic'?!reviewers.includes(role):role!==packet.persona))throw Error('Wrong review lane')
 const body=JSON.parse(spec.wire)
 const route={...spec.route,effort:'high',label:'Astra High'}
 body.reasoning.effort='high'
 if(reviewers.includes(role)){
   if(packet.input.version!==protocol)throw Error('Expected coordinated review')
   // Replace the general-purpose critic brief after packet validation. Appending
   // a specialty to an exhaustive common checklist gives five duplicate audits.
   body.input[0].content=reviewerPrompt(role)
 }else if(role==='revision'){
   body.input[0].content+=' Apply distinct, supported feedback once. Keep exact citations and job boundaries. Use leadership verbs only if present in the source. Cut incidental who-helped-when qualifiers, retain real limits. Keep the letter distinct from the résumé.'
 }else if(role==='writer'){
   body.input[0].content+=' Lead with the closest documented work, concrete decisions and customer consequences. Keep voice natural and direct. Do not presume industry experience, clients or production use. Avoid semicolons and generic contrast formulas.'
 }
 const wire=JSON.stringify(body),bytes=Buffer.byteLength(wire)
 checkWireSize(route,bytes)
 const [a,b]=rates[route.model],maxInput=bytes+1024
 const reserve=maxInput*a+body.max_output_tokens*b
 if(reserve>5000000||body.store!==false)throw Error('Review request exceeds its budget')
 return {...spec,route,wire,maxInput,reserve}
}
export async function panelReview(packet,send){
 const comments=[]
 for(const role of selectReviewers(packet.input.brief.role)){
  const text=await send(role,panelSpec(packet,role))
  if(typeof text!=='string'||!text.trim()||text.length>1200)throw Error('Invalid critique')
  comments.push([role,text.trim().split(/\s+(?=\d+[.)] )/).map(x=>x.replace(/^\d+[.)] /,''))])
 }
 return digestComments(comments)
}
export function digestComments(comments){
 const rows=comments.map(([role,notes])=>role+': '+notes[0])
 const size=r=>Buffer.byteLength(JSON.stringify(r.join('\n')))
 if(size(rows)>2460)throw Error('Review recommendations too long')
 for(let i=1;i<3;i++)comments.forEach(([,notes],j)=>{
   if(!notes[i])return
   const candidate=rows.slice()
   candidate[j]+=' '+notes[i]
   if(size(candidate)<=2460)rows[j]=candidate[j]
 })
 return rows.join('\n')
}
