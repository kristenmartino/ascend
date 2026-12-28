import {adoptionUnknown,changesDecision} from './decision-scope.mjs'
import {equivalent} from './restatement.mjs'
import {authorityClaim,expandedAuthority} from './authority.mjs'
import {attributionConflict,sameDatedAction,implementationConflict} from './attribution.mjs'
import {referencedGap,scopedAbsence,sameReview,sessionAverage,firstPerson,restatedRates,sameBounds,pairedDenial,separateDenial,nounList,withoutCredential,sameExclusion,sameOtherApproval} from './phrasing.mjs'
import {claimIssue} from '../claim-review.mjs'

// Restrict the exception to an entire, first-person boundary. In particular,
// "I didn't lead but I deployed" must not exempt the second assertion.
const normalize=s=>s.normalize('NFKC').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim()
const ownership=/\b(?:approved|deployed|owned|implemented|led|managed|commanded|directed|oversaw|launched|shipped|supervised)\b/ig
const action=/\b(?:achieved|automated|built|created|delivered|designed|developed|drove|earned|established|grew|improved|increased|introduced|maintained|measured|raised|ran|recovered|reduced|released|saved|secured|sold|trained|used|won|wrote|generated|cut|doubled|tripled)\b/i
const pastStatement=/\b(?:I|we) (?!would\b|could\b|might\b|want\b|hope\b|am interested\b|look forward\b)\w+|\b(?:I|we)'ve\b|\b(?:my|our) (?:project|work|experience|role|team|contribution|responsibility|results?)\b/i
const boundary=/^I (?:(?:cannot|can't|couldn't|could not) (?:claim|confirm|verify|trace|attribute|substantiate|quantify|establish|document)|have no (?:documented experience|verified experience|evidence|record|basis))\s+(.+)/i
// A missing qualification may cover several duties. Match only a closed
// list of noun phrases. No free-form object, actor, verb or relative clause.
function responsibilityGap(tail){
  const match=/^responsibility for ([a-z ]+)\.$/.exec(tail)
  if(!match)return false
  const duties=match[1].split(/ (?:or|and) /)
  return duties.length<=3&&duties.every(duty=>
    /^(?:a |an |the )?(?:(?:department|project|program|team|annual|operating) )?(?:budget|schedule|hiring|staffing|payroll|approvals)$/.test(duty)||
    /^(?:(?:staff|writer|employee|team) supervision|(?:publication|release|budget|contract|policy) approval)$/.test(duty))
}
function limitation(line,employers,sources=[]){
  const tail=boundary.exec(line)?.[1]
  // A limit on what can be verified does not support a second action,
  // an employer attribution or a subordinate clause about the applicant.
  if(tail==='whether the proposal was adopted.'&&!employers.length&&sources.length===1&&adoptionUnknown(sources[0]))return true
  if(tail&&!employers.length&&referencedGap(tail,sources))return true
  if(tail&&!employers.length&&responsibilityGap(tail))return true
  if(!tail||employers.length||/[,()\[\]{}]|\b(?:at|for|through|where|from|as|personally|having|with whom|by|including|following|of \w+ing|founder|cofounder|owner|director|manager|chief|president|head of)\b/i.test(tail))return false
  if(/\band\b/i.test(tail)&&nounList(tail))return true
  if(/[\d%$;:!?]|\b(?:but|however|yet|although|though|instead|despite|only|while|because|after|before|then|until|since|also|except|whereas|which|who|when|that I|that we|we|our|my|and|did|do|have|was|am|is|now|still|not|never)\b/i.test(tail))return false
  // A reference to the applicant inside the object can itself be a claim.
  return !/\bI\b/i.test(tail)&&!tail.match(ownership)&&!action.test(tail.replace(/\ba measured (?=improvement|change|reduction|increase)/ig,''))&&!/[—–]/.test(tail)
}
function historicAction(line){
  // Distinguish the verb "saved" from the object "the saved record".
  return action.test(line.replace(/\b(?:the|a|each|final|video|web|kiosk|by) cut(?=[.,]| (?:and|after|on|to)\b)/ig,'').replace(/\b(?:could|would|might) be sold\b/gi,'').replace(/\bsaved (?=(?:booking|file|record|order|query|state|draft|entry)s?\b)/gi,''))
}
// Calendar days in an explicitly hypothetical month-crossing question are
// inputs to a proposed check. Match the complete question, with no dates,
// actors, results or quantities outside the two conditional date fields.
const daysInMonth={january:31,february:29,march:31,april:30,may:31,june:30,
  july:31,august:31,september:30,october:31,november:30,december:31}
function hypotheticalDates(line){
  if(!proposedOnly(line))return false
  const parts=line.toLowerCase().replace(/[.?]$/,'').split(' if ')
  if(parts.length!==2||!/^i would ask (?:the people who maintain (?:each|the) (?:tracker|report|spreadsheet)|the team|the report owners) which month they would count (?:a|an|the) (?:visit|sale|order|payment|transaction|record|invoice) in$/.test(parts[0]))return false
  const fields=parts[1].split(' and ')
  return fields.length===2&&fields.every(field=>{
    const match=/^the (?:service|documentation|order|invoice|posting|payment|transaction|entry|completion|delivery) date is ([a-z]+) ([1-9]|[12][0-9]|3[01])$/.exec(field)
    return match&&Object.hasOwn(daysInMonth,match[1])&&Number(match[2])<=daysInMonth[match[1]]
  })
}
// "Until I can verify" is a future condition only within a proposed
// comparison. Keep standalone ability claims, extra clauses and statements
// about actual reports in the ordinary evidence checks.
function proposedComparison(line){
  const parts=line.split(/ until I can (?:verify|confirm|check) that /i)
  return parts.length===2&&
    /^I(?: would|'d) recommend (?:that )?(?:leadership|the team|managers) wait to compare (?:programs|teams|stores|sites|clinics|results|totals)$/i.test(parts[0])&&
    /^(?:both|the two) reports (?:follow|use|apply) the (?:same )?(?:rule|definition|cutoff)(?: after (?:a|the) refresh)?[.]?$/i.test(parts[1])
}
function past(line){
  const bare=firstPerson(line)
  return (bare&&bare!==line)||pastStatement.test(line)||line.match(ownership)||historicAction(line)||/\d|\b(?:certified|licensed|in production|production users|paid clients|customers|employed|years? of experience)\b/i.test(line)
}
// A statement of uncertainty is not a claim of no prior experience.
// Check each introductory gap with the full employer and clause guards.
export function proposalReview(ctx,text){
  const lines=text.split(/(?<=[.!?])\s+|[;\r\n]+/).map(normalize).filter(Boolean)
  let count=0
  while(count<lines.length&&boundary.test(lines[count])){
    const line=lines[count]
    const employers=ctx.profile.jobs.filter(j=>j.name&&line.toLowerCase().includes(normalize(j.name).toLowerCase()))
    if(!limitation(line,employers)||!/^[\w '’.-]+$/.test(line)||/\b(?:or|and|plus|having|upon|as|by|led|won|ran|\w+ed)\b/i.test(line))return null
    count++
  }
  return count<lines.length&&proposedOnly(lines.slice(count).join('\n'))?{count}:null
}

export function proposedOnly(text){
  const lines=text.split(/(?<=[.!?])\s+|[;\r\n]+/).map(normalize).filter(Boolean)
  const historical=/\b(?:my|our|we|previously|formerly|prior employer|at work|last year|was|were|worked|previous|historically|has been|have been|had|past role|rose|fell|went|became|resulted|reached|gained|saw|made|took|exceeded)\b/i
  // In a proposed check, “the approved drawing” describes an input.
  // “I approved the drawing” still needs attribution.
  // Only the leading modal governs this verb. A later past-tense
  // claim (“I would check it. I cut costs.”) remains subject to review.
  // In a future plan only, the article makes "automated" a modifier.
  // Keep checking the rest of the sentence for claims about prior results.
  const actions=lines.map(line=>line
    .replace(/^I(?: would|'d) [^.!?;]+/i,plan=>plan.replace(/\ban automated (?=(?:rule|check)\b)/gi,'a '))
    .replace(/^I (?:would|could) cut /i,'I would remove ').replace(/\b(?:the |an |with |against )approved (?=(?:art|artwork|drawing|file|record|version|copy|design|plan|order)s?\b)/ig,''))
  return /^I(?: would|'d) /i.test(lines[0])&&actions.every(line=>
    !pastStatement.test(line)&&!line.match(ownership)&&!historicAction(line)&&
    !line.match(denial)&&!historical.test(line)&&!/^I (?!would\b)/i.test(line))
}

// Treat statements of missing evidence differently from denials of actual
// experience. An unknown fact cannot support either a positive or a negative.
const denial=/\b(?:I )?(?:did not|didn't|never|have not|haven't|had no|have no|was not|wasn't)\s+[^,.;!?]+/gi
const stem=v=>v.toLowerCase().replace(/ied$/,'y').replace(/(?:ed|ing|s)$/,'').replace(/e$/,'')
const tokens=s=>normalize(s).toLowerCase().replace(/[.!?]+$/,'')
// Superlatives assert a ranking even when the sentence has no number.
// Keep the selection itself separate from an unverified reason or rank.
const rank=/\b(?:lowest|highest|cheapest|fastest|slowest|largest|smallest|best|worst)(?:[- ](?:priced|ranked|performing|rated|scoring))?\b/gi
function reversedTiming(source,claim){
  const boundary=/(before|after) (?:i (?:left|departed|joined|started)|my (?:departure|arrival|start|exit))\b/
  const timing=boundary.exec(claim)
  return timing&&boundary.exec(source)?.[1]!==timing[1]
}

function conflicts(e,line){
  const source=[e.text,...(e.limits||[])].map(tokens)
  const prior=tokens(e.text)
  const claim=tokens(line)
  if(prior===claim)return false
  // A near-verbatim object can mask a change from testing to construction.
  if(/^(?:i |we )?(?:checked|tested|verified|validated|reviewed|audited|inspected)\b/.test(prior)&&
    /\b(?:i|we) (?:also |personally )?(?:built|created|developed|implemented|constructed)\b/.test(claim)&&
    !/\b(?:built|created|developed|implemented|constructed|made|designed|wrote|coded|programmed|produced|authored)\b/.test(prior))return true
  if(expandedAuthority(prior,claim,source.slice(1)))return true
  if(attributionConflict(prior,source.slice(1),claim)||reversedTiming(prior,claim))return true
  if((claim.match(rank)||[]).some(term=>!prior.includes(term)))return true
  // Keep the whole denial, including objects, quantities and time bounds.
  for(const [span] of claim.matchAll(denial)){
    const body=span.replace(/^i /,'')
    if(!source.some(s=>s.split(/[.!?;,]\s*/).some(x=>x.replace(/^i /,'')===body)))return true
  }
  const asserted=claim.replace(denial,'').replace(/\bwithout\b[^,;.!?]*/g,'')
  const verbs=new Set((asserted.match(/\b[a-z]+(?:ed|ing)\b/g)||[]).map(stem))
  for(const s of source){
    // A co-actor's publication or approval does not imply the applicant
    // had the access or authority explicitly denied by the same record.
    const denied=/\bi (?:had|have) no ((?:[a-z]+ ){0,3}(?:access|authority|permission|control|responsibility|rights))\b/.exec(s)
    if(denied&&denied[1]==='publishing access'&&/\bi (?:also |personally )?(?:published|released)\b/.test(asserted))return true
    if(denied&&/\bi (?:had|have|gained|obtained|received|held)\b/.test(asserted)&&asserted.includes(denied[1]))return true
    for(const [,v,other] of s.matchAll(/\b(?:did not|didn't|never|have not|haven't|without) (?:\w+ly )?(\w+)(?: or (\w+))?/g)){
      for(const action of [v,other].filter(Boolean)){
        if(verbs.has(stem(action))||verbs.has('re'+stem(action)))return true
      }
    }
    if(/\bonly\b/.test(s)&&/\b(?:all but|except for)\b/.test(asserted))return true
    // A missing record cannot support a negative expressed with "without".
    const unknown=/\bwhether (?:i |we )?(\w+)/.exec(s)
    if(unknown&&/\bwithout\b/.test(claim)&&claim.split(/\W+/).some(w=>stem(w)===stem(unknown[1])))return true
  }
  // Flag extensions of a bounded observation or trial to an entire
  // population, time period or live setting.
  for(const pattern of [/\b(?:entire|whole|everywhere|company.wide|all sites)\b/,/\b(?:always|at any time|ever since)\b/,/\b(?:live|in production|production environment|real.world)\b/]){
    if(pattern.test(asserted)&&!pattern.test(prior))return true
  }
  if(/\b(?:sample|subset)\b/.test(prior)&&/\ball (?!of the sample)\w+/.test(asserted)&&!prior.includes(asserted.match(/\ball \w+/)[0]))return true
  return false
}
// "Would" can also describe a past habit. Admit only a complete proposed
// data check, leaving extra clauses, time markers and prior work for review.
function proposedDataCheck(line,claim){
  const parts=claim.split(' before ')
  if(parts.length!==2||!proposedOnly(line))return false
  const check=/^i(?: would|'d) (?:check|compare|confirm|reconcile|review|validate|verify) (?:(?:the|each|every) )?(?:(?:source|invoice|sales|customer|data|booking) )?(?:records?|inputs?|fields?|counts?|totals?|figures?|data|ownership)$/
  const step=/^(?:building|developing|creating|implementing) (?:a |an |the )?(?:dashboards?|models?|etl|pipelines?)$/
  return check.test(parts[0])&&step.test(parts[1])
}
function exactOther(e,line){
  if(/\b(?:I|we|my|our)\b/i.test(line))return false
  return [e.others,...(e.limits||[])].some(s=>typeof s==='string'&&normalize(s)===line)
}
function sourceCheck(e,line,employers){
  if(employers.some(j=>j.id!==e.job))return false
  // Assistance is a scope qualifier. A denial cannot be supported by
  // shared tool names or an otherwise exact match to a project.
  if(/\bAI-assisted\b/i.test(e.contribution||'')&&
    /\b(?:(?:no|without|without any) (?:AI )?(?:help|assistance)|unassisted|on my own)\b/i.test(line))return false
  if(exactOther(e,line)||sameOtherApproval(e.others,line))return true
  if(/^I (?:did not|didn't|never|have not|haven't) [^,;.!?]+[.]?$/i.test(line)&&
    (e.limits||[]).some(s=>tokens(s)===tokens(line)))return true
  const limits=e.limits||[]
  if(scopedAbsence(limits,line)||pairedDenial(limits,line)||sameExclusion(limits,line))return true
  const credential=withoutCredential(e.text,limits,line)
  if(credential&&sourceCheck(e,credential,employers))return true
  const rest=separateDenial(limits,line)
  if(rest&&sourceCheck(e,rest,employers))return true
  // Bind approval to its explicit third-party subject before testing for
  // forbidden first-person verbs. The restatement matches both sentences.
  if(sameReview(e.text,line))return true
  if(conflicts(e,line))return false
  if(sameDatedAction(tokens(e.text),tokens(line))||sessionAverage(e.text,line))return true
  const prior=normalize(e.text)
  const verbs=line.match(ownership)||[]
  if(verbs.some(v=>!prior.toLowerCase().split(/\W+/).includes(v.toLowerCase())))return false
  // A tool or an action in an excluded clause is not a personal achievement.
  if(verbs.length&&/\b(?:did not|didn't|never|not responsible|not the|no ownership)\b/i.test(prior))return false
  if(verbs.length&&/\b(?:engineer|developer|team|manager|lead|director|supervisor|colleague|vendor)s?\s+(?:who\s+)?(?:approved|deployed|owned|implemented|led|managed|launched|shipped)\b/i.test(prior)&&
      /\bI\b/i.test(line)&&!prior.toLowerCase().startsWith(verbs[0].toLowerCase()+' '))return false
  // Remove only an attribution to this employer. Inserting the employer
  // into the evidence can accidentally introduce a tool or training qualifier.
  const where=/\bat ([^,.!?]+?)(?= (?:and|where|was|were|I|but|in|on|for|to|while|with)\b|[,.!?]|$)/i.exec(line)
  const name=where?.[1].trim()
  const matches=name&&e.employer&&(e.employer===name||e.employer.startsWith(name+' '))
  const assertion=matches?line.replace(where[0],'').replace(/^,\s*/,''):line
  return !claimIssue({text:prior},sameBounds(prior,assertion)?prior:assertion,{},null)
}
export function checkPassage(ctx,text,ids){
  const sources=ctx.evidence.filter(e=>ids.includes(e.id))
  const lines=text.split(/(?<=[.!?])\s+|[\r\n;]+/).map(normalize).filter(Boolean)
  const limitations=[],issues=[]
  // A multi-sentence quote can carry its own qualifier in the second
  // sentence. Check the complete approved passage, never its fragments.
  const quotes=sources.map(e=>({e,quote:firstPerson(normalize(e.text))}))
    .filter(({quote})=>quote&&/[.!?] |;/.test(quote))
    .map(({e,quote})=>({e,quote,parts:quote.split(/(?<=[.!?]) |; */).filter(Boolean)}))
  const employers=s=>ctx.profile.jobs.filter(j=>j.name&&s.toLowerCase().includes(normalize(j.name).toLowerCase()))
  function supported(fragment){
    const mentioned=employers(fragment)
    return sources.some(e=>!mentioned.some(j=>j.id!==e.job)&&equivalent(e,fragment)&&
      sourceCheck(e,normalize(e.text),employers(e.text)))
  }
  for(let index=0;index<lines.length;index++){
    const line=lines[index]
    const whole=quotes.find(({e,quote,parts})=>parts.length>1&&
      parts.every((part,i)=>part===lines[index+i])&&sourceCheck(e,quote,employers(quote)))
    if(whole){index+=whole.parts.length-1;continue}
    if(sources.some(e=>restatedRates(e,lines,index)))continue
    const mentioned=employers(line)
    if(boundary.test(line)){
      if(limitation(line,mentioned,sources))limitations.push(index+1)
      else issues.push(index+1)
      continue
    }
    // A new outcome can have a third-party subject and no first-person verb.
    // A proposal with unknown adoption cannot substantiate uptake or rejection.
    const claim=tokens(line)
    // Additional citations cannot turn someone else's work into a personal
    // achievement. A separate, exact approved sentence can support itself.
    const preceding=index?tokens(lines.slice(0,index).join(' ')):''
    if(sources.some(e=>implementationConflict(e,claim,preceding))&&!proposedDataCheck(line,claim)&&!sources.some(e=>
      (tokens(e.text)===claim||firstPerson(normalize(e.text))===line||exactOther(e,line))&&
      sourceCheck(e,line,mentioned))){
      issues.push(index+1)
      continue
    }
    if(/\b(?:adopted|rejected|implemented|adoption|took up|put into practice)\b/.test(claim)&&
      sources.some(adoptionUnknown)&&!sources.some(e=>!adoptionUnknown(e)&&
      tokens(e.text).split(/\. /).includes(claim)&&sourceCheck(e,line,mentioned))){
      issues.push(index+1)
      continue
    }
    if(sources.some(e=>changesDecision(tokens(e.text),claim))&&!sources.some(e=>
      tokens(e.text).split(/\. /).includes(claim)&&sourceCheck(e,line,mentioned))){
      issues.push(index+1)
      continue
    }
    // Access to better information alone does not establish behavior change.
    // Require a cited record of that change even without a first-person verb.
    if(/\b(?:changed|transformed|reshaped|improved) (?:the way|how)\b/i.test(line)&&
      !sources.some(e=>firstPerson(normalize(e.text))===line||
        normalize(e.text).toLowerCase().includes(line.toLowerCase().replace(/\.$/,'')))){
      issues.push(index+1)
      continue
    }
    if(!mentioned.length&&(/\d/.test(line)?hypotheticalDates(line):proposedComparison(line)))continue
    if(!past(line)&&!line.match(rank)&&!/\b(?:never|did not|didn't|haven't|was not|wasn't|were not|weren't)\b/i.test(line)&&!/\b(?:my|our|myself|personally|previously)\b/i.test(line)){
      const claim=tokens(line)
      if(authorityClaim(claim)&&!sources.some(e=>!expandedAuthority(tokens(e.text),claim,(e.limits||[]).map(tokens))))issues.push(index+1)
      continue
    }
    if(!sources.some(e=>sourceCheck(e,line,mentioned))&&!supported(line))issues.push(index+1)
  }
  // A joint restatement may depend on a qualification in its second
  // sentence. Only the entire, uncut passage can establish that relation.
  if(issues.length&&lines.length>1&&!limitations.length&&supported(text.trim()))return {issues:[],limitations}
  return {issues,limitations}
}
