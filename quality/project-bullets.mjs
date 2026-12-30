import {scopeFits} from './data-scope.mjs'
// Only approved résumé wording enters the hosted brief. Raw notes, paths,
// private passages and the full alternative inventory stay on the device.
import {profileRecords} from './career-evidence.mjs'
import {pickWork} from './independent-work.mjs'
import {chronology} from './timeline.mjs'
import {responsibilities} from './application-story.mjs'

export function projectOptions(profile,job,plan,group){
  if(!plan.fullTimeline||!chronology(profile.jobs)||
    !profile.jobs.some(j=>j.id==='EMP-INDEPENDENT'&&j.end===null))return []
  const pool=[...plan.selected,...plan.other]
  const verified=profileRecords(profile)
  // The current profile’s approved primary text is sufficient. An optional
  // card pack can contribute wording only for a still-identical source.
  const records=profile.items.filter(i=>i.job==='EMP-INDEPENDENT'&&pool.some(p=>p.id===i.id)).map(item=>{
    const match=verified.find(r=>r.item.id===item.id)
    const approved=match?.approved.slice()||[]
    if(!approved.some(v=>v.text===item.text))approved.push({id:item.variant,text:item.text})
    return {item,approved,facts:[]}
  })
  return pickWork(records,job,group,workSignals(job)).filter(c=>c.variant).slice(0,4)
}

export function workSignals(job){
  // A broad "requirements" match can mask two different capabilities:
  // specifying how a feature should work and learning from its users.
  // Only rank approved text already eligible for the writing packet.
  const duties=responsibilities(job)
  const signals=[]
  if(/\b(?:document|define|gather|elicit|translate|analyze)\w*\b[^.!?\n]{0,95}\brequirements\b/i.test(duties))
    signals.push({name:'requirements artifacts',weight:5,match:/\b(?:user stories|acceptance criteria)\b/i})
  if(/\b(?:user needs|user feedback|user experience|frontline employees|end users)\b/i.test(duties)&&
    /\b(?:improve\w*|validat\w*|iterat\w*|test\w*)\b/i.test(duties))
    signals.push({name:'user feedback loop',weight:5,match:/\b(?:tester|user) feedback\b[^.!?\n]{0,70}\b(?:refin\w*|adjust\w*|improv\w*|guid\w*|chang\w*)\b/i})
  return signals
}

// Keep whole sentences about the job, including context the verifier needs.
// Do not let a long company introduction displace the work itself.
export function postingExcerpt(role,limit,prose=''){
  const all=responsibilities(role)
  if(all.length<=limit)return all
  const tokens=s=>new Set(s.toLowerCase().match(/[a-z][a-z-]{3,}/g)||[])
  const target=tokens(role.title+' '+prose)
  const lines=all.split('\n').slice(1).map((text,i)=>{
    const match=[...tokens(text)].filter(k=>target.has(k)).length
    const duty=/\b(?:design|analyze|validate|support|manage|investigate|build|develop|provide|partner|identify|test|monitor|review|report|coordinate|define|prepare|allocate|translate|document|prioritize|forecast|lead|implement|reconcile|maintain)\b/i.test(text)
    const context=/\b(?:expanding|growing the team|represent|this role|you will|accountable for|responsible for|we are hiring|the role)\b/i.test(text)
    return {i,text,score:match*3+Number(duty)*3+Number(context)*4}
  }).filter(x=>x.text.length>15).sort((a,b)=>b.score-a.score)
  const chosen=[]
  let left=limit-role.title.length
  for(const row of lines)if(row.text.length<left){
    chosen.push(row);left-=row.text.length+1
  }
  return chosen.length?[role.title,...chosen.sort((a,b)=>a.i-b.i).map(r=>r.text)].join('\n'):all.slice(0,limit)
}

export const bulletGuide=' Also return bullets as an array of 1 to 4 {text,ids} objects for the current independent role. Choose from brief.bulletIds. Cite exactly one source per bullet and include it in ids. Cover every independent id you select. When requirements, testing and user needs all matter, reserve three IDs for distinct evidence of planning (scope or user stories), engineering and release checks, and a working feature. Give each its own bullet. Use fewer when support is thin. Split one record only for distinct capabilities. For cost roles, distinguish cost per operation from infrastructure spend. Start with an action, no labels or bullet symbols, at most 320 characters each. Show what the applicant designed, checked or decided. Avoid tacking on a tool list. The section separately discloses AI assistance. For software design or a capability, leave out incidental test data. For analysis of records, scale, observed results or use that could imply real data, keep sample, synthetic or demo context explicit. Preserve any per-call unit, approximation, evaluation method and limits. Do not claim adoption, operational use or clients. Source alternatives describe the same project. Do not count them twice.'
export const bulletAudit=' For the independent unit, verify each bullet only against its own cited record, including alternative wording in that record. The section is labeled as independent work and AI assistance is disclosed separately where applicable. A design or capability sentence need not describe test data. Require explicit qualification for analysis of sample records or observed results. Reject invented use, ownership, outcomes, clients, tools or scale. Check cost units and who graded any quality test. Reject the unit if any bullet fails.'

export function supportedScope(text,record){
  const proof=[record.text,...(record.scopes||[])].join(' ')
  const limits=[proof,...record.limits].join(' ')
  if(!scopeFits(text,limits))return false
  // Keep magnitude and the bound attached to the number. A value in a
  // restriction alone cannot support a claim.
  const numbers=s=>Array.from(s.toLowerCase().matchAll(/(?:(about|around|roughly|approximately|estimated|at least|more than|over|~)\s*)?([$€£]?\s*\d+(?:[.,]\d+)*(?:\s*(?:%|[kmb]\b|thousand|million|billion|\+))?)/g),
    ([,bound='',value])=>[bound.replace(/about|around|roughly|approximately|estimated|~/,'approx').replace('over','more than'),
      value.replace(/[\s,]/g,'').replace('million','m').replace('billion','b').replace('thousand','k')])
  const sourceNumbers=numbers(proof)
  for(const [bound,value] of numbers(text)){
    if(!sourceNumbers.some(([b,v])=>v===value&&b===bound))return false
  }
  if(/per call/i.test(proof)&&/\d+%|cut|lowered|reduced|saved/i.test(text)){
    if(!/per (?:model )?call/i.test(text)||/total (?:cost|spend)|cloud budget/i.test(text))return false
    if(/(?:about|approximately|roughly) \d+%/i.test(proof)&&/\d+%/.test(text)&&!/(?:about|approximately|roughly|around|~)\s*\d+%/i.test(text))return false
  }
  if(/model[- ](?:graded|adjudicated|judged)/i.test(proof)&&/precision|accuracy|evaluation|quality improved/i.test(text)){
    if(!/\b(?:model[- ](?:graded|grading|adjudicated|judged)|(?:graded|judged) by (?:a |an )?(?:model|AI))\b/i.test(text))return false
    if(/\b(?:human[- ]graded|without model grading|no model grading)\b/i.test(text))return false
  }
  return true
}
