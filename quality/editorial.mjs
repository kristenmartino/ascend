import {checkPassage} from './factual.mjs'
import {decisionScenario} from './decisions.mjs'
import {focusOf} from './selection.mjs'

// These are prospective exercises, never evidence of past performance.
// Require both a suitable role and signals from the supplied posting.
export function scenario(role){
  const decision=decisionScenario(role)
  if(decision)return decision
  const text=role.description,kind=focusOf(role)
  if(kind==='rollout'&&/\b(?:clinic|practice)s?\b/i.test(text)&&/\b(?:communications?|reminders?|messaging)\b/i.test(text)){
    return [
      'Before go-live, I would ask someone at the front desk to walk me through a missed appointment reminder. Where would they look first, and how would they know whether to call the client?',
      'I would use the same example to test the configuration and the training. If the reminder goes out but the team cannot tell, the next step is to make the status easier to find. If it never goes out, I would trace the setup and agree on a time to report back to the practice.'
    ]
  }
  if(kind==='backlog'&&/\b(?:safety|compliance|incident)\b/i.test(text)&&/\b(?:configur\w+|permissions?|access|roles?)\b/i.test(text)){
    return [
      'If a supervisor cannot find a safety report, I would start by asking who filed it and who should be able to see it. A missing report and a permissions issue can look identical to the person waiting for an answer.',
      'I would bring two cases to refinement. The supervisor who needs to act should see the report, and someone outside the review group should not. That gives Engineering and QA a way to reproduce the problem and check that the fix preserves access boundaries.'
    ]
  }
  if(kind==='reporting'&&/\baudiences?\b/i.test(text)&&/\bcampaigns?\b/i.test(text)&&/\bCRM\b/i.test(text)){
    return [
      'When a campaign report and a CRM export disagree on audience size, the most useful thing I can show the campaign owner is which records account for the difference.',
      'I would compare the lists by customer, separate intentional exclusions from unexplained losses and check the remaining records against the campaign rules. If eligible customers disappear during transfer, I would flag the affected segment before the next send.'
    ]
  }
}

// Flag repeated prose for editing without penalizing source-faithful
// wording, shared job terminology or the reviewed résumé bullets.
function repeatedProse(letter,answer){
  const words=s=>s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
  const a=words(answer),b=words(letter)
  if(a.length<12||b.length<12)return false
  const spans=new Set()
  for(let i=0;i+12<=b.length;i++)spans.add(b.slice(i,i+12).join(' '))
  for(let i=0;i+12<=a.length;i++)if(spans.has(a.slice(i,i+12).join(' ')))return true
  return false
}
export function coverageNote(label,text,letter=''){
  if(!text)return ''
  const checks=[]
  if(letter&&repeatedProse(letter,text))
    checks.push('This answer repeats a passage from the letter. Consider using the letter for a decision and the answer for the method.')
  if(/\bhow\b/i.test(label)&&/\b(?:defin\w*|calculat\w*|measur\w*)\b/i.test(label)&&
      /\b(?:metrics?|rates?|retention|churn|conversion|kpis?)\b/i.test(label))
    checks.push('Check the definition method. Naming a metric or a tool alone does not explain how it was defined. Leave any unsupported formula or time window out.')
  if(/\b(?:outcome|result|completion)\b/i.test(label)&&!(/\b(?:completed|resolved|recovered|reduced|increased|prevented|saved|enabled|went live|resulted|improved|delivered|restored)\b/i.test(text)))
    checks.push('Check the outcome separately. Scope and activity alone do not show what changed.')
  if(/competing priorit|balancing|trade.?off/i.test(label))
    checks.push('Check which priority changed, how you tracked the decision and what happened for the customer.')
  if(/business problem|decision/i.test(label))
    checks.push('Check who used this work and which decision it informed.')
  return checks.join(' ')
}

export function narrative(ctx,source){
  // A report description can contain unrelated executive findings in a
  // separate sentence. Use the complete planning sentence when it stands alone.
  const text=source.firstPerson
  const first=text.split(/(?<=\.) /)[0]
  if(focusOf(ctx.role)==='reporting'&&/^I built .*reports? for /i.test(first)&&
      /\. Developed .*reports? and presented /i.test(text)&&!checkPassage(ctx,first,[source.id]).issues.length)return first
  return text
}

// The answer keeps the full example. In the letter, highlight one complete
// decision or result only when the other sentence is independent context.
export function letterProof(ctx,id,text,answers){
  if(!decisionScenario(ctx.role)||!answers.some(a=>a.id===id&&a.text===text))return text
  const item=ctx.evidence.find(e=>e.id===id)
  if(item?.contribution!=='personal'||/\b(?:only|except|unless|but|however|without|no|not|never|planned|pilot|test|synthetic|simulated|estimated|partial|jointly|team effort|shared responsibility)\b|[%$\d]/i.test(text))return text
  // The preview can add the verified company name. Preserve it on any
  // excerpt and leave every other introductory qualifier intact.
  const name=item.employer?.replace(/, Inc\.$/,'')
  const prefix=name&&text.startsWith('At '+name+', I ')?'At '+name+', ':''
  const lines=text.slice(prefix.length).split(/(?<=\.) /)
  if(lines.length!==2||!lines.every(l=>/^I [^.!?;]+\.$/.test(l)))return text
  const [work,detail]=lines
  let excerpt
  const outcome=/\b(?:gave|enabled|allowed|allowing|prevented|resolved|restored)\b/i
  // Only omit a standalone technical method or project introduction.
  // Unknown scope, location, partner and timing phrases stay in place.
  const method=/^I (?:defined (?:cross-system )?data mappings, )?wrote SQL(?: to (?:map|check|compare) (?:accounts|records)|,? and specified (?:Power BI )?reporting)?\.$/
  if(outcome.test(work)&&method.test(detail))excerpt=work
  const transition=/^I (?:led|managed|coordinated) a project to (?:move|transition) (?:customer )?accounts to (?:approved )?payment providers(?:, coordinating with (?:sales|account|representatives|leadership|operations|and|[ /,])+ on (?:requirements|transition plans|requirements and transition plans))?\.$/i
  if(transition.test(work)&&/^I managed .*exceptions for /i.test(detail)&&outcome.test(detail)&&
    !/\b(?:it|the project|this|these|those|their|that work|the same|also)\b/i.test(detail))excerpt=detail
  const candidate=excerpt&&prefix+excerpt
  return candidate&&!checkPassage(ctx,candidate,[id]).issues.length?candidate:text
}

// The provider may append the internal division of labor to an otherwise
// complete answer. Accept no approximation of that note. In particular,
// changing who built even one artifact must leave the original flag intact.
function matchesCreditNote(source,tail){
  if(typeof source.others!=='string'||source.others.length>300||
    source.limits?.some(s=>/\b(?:must|include|disclose|credit|attribute|mention|required|always|state|explain)\b/i.test(s)))return false
  const credit=/^([A-Z][A-Za-z -]+) built (?:the )?([A-Za-z -]+); ([a-z -]+) specified by (?:her|him|them), built by others\.$/.exec(source.others)
  if(!credit||/\b(?:I|we|my|our|me|us)\b/i.test(credit[1]))return false
  const [,who,work,deliverables]=credit
  return tail===who+' built the '+work+'. Others built the '+deliverables+' I specified.'
}

// A second example can follow a complete source in the same paragraph.
// Keep the additional sentence intact. Abstain on dependencies, scope
// qualifications, missing citations or an ambiguous source.
function separateAction(suffix,source,request,ids){
  if(!/^ I (?:also|separately) (?:defined|analyzed|reviewed|reconciled|validated|tracked) [a-z ,'-]+\.$/i.test(suffix)||
    /\b(?:for|on|in|at|from|by|before|after|when|while|during|until|since|with|without|only|except|but|if|unless|not|never|no|pilot|test|project|same|these|those|this|that|their|its|them|it|which|both|such|resulting)\b/i.test(suffix))return false
  const terms=s=>s.toLowerCase().match(/[a-z]+/g)||[]
  const actions=terms(suffix).filter(t=>!['i','also','separately','the','and','used','to'].includes(t))
  return request.evidence.filter(e=>e.id!==source.id&&ids.includes(e.id)&&e.job===source.job&&
    e.contribution==='personal'&&actions.length>=3&&actions.every(t=>terms(e.text).includes(t)||
      t==='analyze'&&/\banalysis\b/i.test(e.text))).length===1
}

// Coordinate only complete, already checked source wording. Never
// shorten an explicit request for team credit or a scoped method.
export function coordinateProof(ctx,draft,request,review){
  if(review.flags.length!==review.repairs.length||!draft.notes?.letterIds?.length)return
  const paragraphs=draft.coverLetter.split('\n\n')
  for(const [i,question] of ctx.strategy.questions.entries()){
    const part='answer '+(i+1)
    if(review.repairs.some(r=>r.part!==part))continue
    if(!/^Describe a project (?:where|in which) you used SQL (?:for|to) [a-z ,.-]+[.?]$/i.test(question.label)||
      /\b(?:who|other|team|ownership|role|contribut\w*|collaborat\w*|responsib\w*|implement\w*|build\w*|built|else|and (?:how|describe|explain|what|why|which))\b/i.test(question.label))continue
    const ids=draft.notes.answerIds[i]
    if(ids.length!==1||!draft.notes.letterIds.includes(ids[0]))continue
    const e=request.evidence.find(s=>s.id===ids[0])
    const full=e?.firstPerson
    if(!full||full.length>900||e.contribution!=='personal')continue
    const matches=paragraphs.filter(p=>p.startsWith(full))
    if(matches.length!==1)continue
    const suffix=matches[0].slice(full.length)
    if(suffix&&(review.flags.length||!separateAction(suffix,e,request,draft.notes.letterIds)))continue
    const answer=draft.answers[i]
    if(!answer.startsWith(full))continue
    const tail=answer.slice(full.length)
    if(tail&&(!/^\s/.test(tail)||!matchesCreditNote(e,tail.trim())))continue
    const proof=letterProof(ctx,e.id,full,[{id:e.id,text:full}])
    if(proof===full||!full.startsWith(proof+' I '))continue
    const project=/^I managed (a (?:[A-Z]+-sponsored )?project) that gave ([A-Z][A-Za-z ,&-]+) (a (?:consistent|shared) view of [a-z ,&-]+)\.$/.exec(proof)
    if(!project||/\b(?:only|excluding|except|rather|before|after|during|under|limited|pending|subject|assuming|until|if|when|might|could|may|proposed|intended|potential)\b/i.test(proof))continue
    const [,scope,audience,result]=project
    const method=full.slice(proof.length+1)
    if(!/\bwrote SQL\b/.test(method)||tail&&!/\bspecified (?:Power BI )?reporting\./.test(method))continue
    const revised='On '+scope+' I managed, '+method+' The result was '+result+' for '+audience+'.'
    if(revised.length>question.limit||checkPassage(ctx,revised,ids).issues.length)continue
    paragraphs[paragraphs.indexOf(matches[0])]=proof+suffix
    draft.coverLetter=paragraphs.join('\n\n')
    draft.answers[i]=revised
    return {part,omittedAttribution:!!tail}
  }
}
