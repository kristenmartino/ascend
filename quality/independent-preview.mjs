import {metricChecks} from './metric-judgment.mjs'
import {lens,proposedTitle} from './recruiter.mjs'
// Local, unsaved résumé previews only. The caller supplies a private editorial
// library, never model output or a posting field. No account or provider I/O.
import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {previewPlan} from './selection.mjs'
import {chronology,needsAssistanceLabel,scopedBullet} from './timeline.mjs'
import {chooseLearning,compose,evidenceGroup} from '../tailor.mjs'
import {internalAudience} from './finish.mjs'
import {responsibilities} from './application-story.mjs'

const current='EMP-INDEPENDENT'
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const sourceStamp=(profile,item)=>hash([profile.jobs.find(j=>j.id===current),item])
const check=ok=>{if(!ok)throw Error('Recheck local wording and its sources before previewing.')}

// Match responsibilities, never employer names. Multiple distinct decisions
// can share one source. Competing versions of the same decision share a slot.
const signals={
  requirements:/\b(?:requirements?|user stories|acceptance criteria|system specifications?)\b/i,
  workflow:/\b(?:workflows?|business processes|process mapping|business rules)\b/i,
  test:/\b(?:test cases?|regression testing|testing|uat|quality assurance|release validation)\b/i,
  priority:/\b(?:prioriti[sz]\w*|backlog|product roadmap|trade.offs?)\b/i,
  health:/\b(?:healthcare|health plans?|medicare|claims|clinical|member enrollment)\b/i,
  reconcile:/\b(?:reconcil\w*|discrepanc\w*|data quality|validation rules|mismatches|data integrity)\b/i,
  sql:/\bsql\b/i,
  payment:/\b(?:reimbursement|pricing|payments?|billed charges|hcpcs)\b/i,
  sales:/\b(?:(?:sales|revenue|channel) operations|sales pipeline|partner pipeline|quota attainment|bookings)\b/i,
  metrics:/\b(?:metrics?|definitions?|kpis?|attainment|win rates?|reporting logic)\b/i,
  forecast:/\b(?:forecast\w*|scenario (?:analysis|planning|modeling))\b/i,
  cost:/\b(?:finops|cost optimization|costs? per|cloud spend|unit economics|reduce costs?|spend anomalies)\b/i,
  finance:/\b(?:financial (?:analys\w*|reporting|data|model\w*)|fp&a|finops|company filings|financial statements)\b/i,
  reporting:/\b(?:dashboards?|reporting|performance reports?|business intelligence)\b/i,
  release:/\b(?:releases?|rollouts?|deployments?|go.live)\b/i,
  development:/\b(?:software development|developers|engineering teams?|ai.assisted development|automation)\b/i
}
function choose(role,library){
  // Employee benefits are not healthcare duties. Avoid incidental mentions
  // in legal boilerplate or directions to applicants.
  const duties=responsibilities(role).split('\n').filter(line=>
    !/\b(?:benefits include|employee benefits|healthcare (?:coverage|options|benefits)|wellness programs?|parental leave|paid time off|open enrollment)\b/i.test(line)
  ).join('\n')
  const strength=k=>signals[k].test(role.title)?3:signals[k].test(duties)?1:0
  const scored=[]
  for(const row of library.rows){
    check(row.when.length&&row.when.every(group=>group.length&&group.every(k=>Object.hasOwn(signals,k))))
    const score=Math.max(...row.when.map(group=>group.every(strength)?group.reduce((n,k)=>n+strength(k),0):0))
    if(score)scored.push({row,score,concerns:metricChecks([{editable:true,section:'project',text:row.text}]).length})
  }
  const chosen=new Map()
  for(const {row} of scored.sort((a,b)=>Number(!!b.row.roleScope)-Number(!!a.row.roleScope)||b.score-a.score||a.concerns-b.concerns)){
    if(!chosen.has(row.slot))chosen.set(row.slot,row)
    if(chosen.size===6)break
  }
  // Preserve narrative order, including dependencies like design then test.
  return library.rows.filter(row=>chosen.get(row.slot)===row)
}

export function localResume(profile,role,library,{family='',focus=''}={}){
  const plan=previewPlan(profile,role,family,focus)
  const ready={...plan,learning:chooseLearning(plan)}
  if(focus.trim()||!chronology(profile.jobs)||!profile.jobs.some(j=>j.id===current&&j.end===null))
    return compose(profile,role,ready)
  const lensId=lens(role)?.id
  const matches=lensId&&!family?library.editions?.filter(k=>k.focus===lensId&&k.family===plan.family.id&&
    k.require.length&&k.require.every(re=>re.test(responsibilities(role)))):[]
  const kit=matches?.length===1?matches[0]:null
  const rows=kit?kit.rows:choose(role,library)
  // A lone general practice should never displace stronger existing work.
  if(rows.length<Math.max(2,plan.selected.filter(i=>i.job===current).length))return compose(profile,role,ready)
  const ids=[...new Set(rows.flatMap(r=>r.ids))]
  check(ids.length&&new Set(ids.map(evidenceGroup)).size===ids.length)
  const pool=[...plan.selected,...plan.other]
  const selected=ids.map(id=>{
    const item=profile.items.find(i=>i.id===id&&i.job===current)
    const copy=pool.find(i=>i.id===id&&i.job===current)
    check(item&&copy&&sourceStamp(profile,item)===library.stamps[id]&&!internalAudience(item)&&
      !item.limits.some(t=>/internal.customer/i.test(t))&&
      Object.keys(item).every(k=>isDeepStrictEqual(item[k],copy[k])))
    return copy
  })
  // Hold the original summary, skills and employment ranking fixed. Replace
  // the current role's source set only. Proposed wording never feeds scoring.
  const first=plan.selected.findIndex(i=>i.job===current)
  if(!plan.family.opening&&(!plan.family.theme||/[0-9%$]/.test(plan.family.theme))&&
    !plan.selected.slice(0,2).some(i=>i.job!==current))return compose(profile,role,ready)
  ready.selected=plan.selected.filter(i=>i.job!==current)
  ready.selected.splice(first<0?ready.selected.length:first,0,...selected)
  ready.other=pool.filter(i=>!ready.selected.includes(i))
  check(new Set(rows.map(r=>r.text)).size===rows.length)
  const scoped=rows.some(r=>r.roleScope&&/\b(?:direct|lead|use) AI-assisted development\b/i.test(r.text))
  const bullets=rows.map(r=>{
    check(r.slot&&r.ids.length&&r.references.length&&r.text.trim()&&r.text.length<=320&&
      !/[\r\n\u2028\u2029•]/.test(r.text))
    const sources=r.ids.map(id=>selected.find(i=>i.id===id))
    if(!scoped&&sources.some(needsAssistanceLabel))check(/AI-assisted|AI assistance/i.test(r.text))
    if(sources.some(i=>/\bsynthetic\b/i.test(i.text+' '+i.limits.join(' ')))&&!r.designOnly)
      check(/\bsynthetic\b/i.test(r.text))
    return {text:r.text,slot:r.slot,ids:r.ids,references:r.references}
  })
  if(!kit)return compose(profile,role,ready,null,'Local editorial preview',null,null,bullets)
  // Optional source-locked local edition. No job description text, model
  // output or private wording enters the ordinary hosted or saved draft path.
  check(editionStamp(profile,kit)===kit.stamp&&rows.length<=6&&
    new Set(rows.map(r=>r.slot)).size===rows.length)
  const line=s=>typeof s==='string'&&s.trim()&&!/[\r\n\u2028\u2029•|]/.test(s)
  check(line(kit.heading)&&line(kit.summary)&&kit.summary.length<=540)
  const work=kit.employment.map(id=>{
    const found=pool.filter(i=>i.id===id&&i.job!==current)
    check(found.length===1&&profile.items.filter(i=>i.id===id).length===1)
    const item=found[0]
    // Only the established, explicit internal-audience rendering is eligible.
    check(!item.limits.some(t=>/internal.customer/i.test(t))||
      internalAudience(item)&&scopedBullet(item)==='Internal customers — '+item.text)
    return item
  })
  const all=[...selected,...work]
  check(new Set(all.map(i=>evidenceGroup(i.id))).size===all.length&&
    profile.jobs.every(j=>all.some(i=>i.job===j.id))&&kit.proof.length&&
    kit.proof.every(id=>work.some(i=>i.id===id)))
  const title=proposedTitle(profile.jobs.find(j=>j.id===current),role,selected)
  check(title)
  ready.selected=all
  ready.other=pool.filter(i=>!all.includes(i))
  ready.skills=kit.skills.map(id=>{
    const skill=profile.skills.find(s=>s.id===id)
    check(skill&&work.some(i=>skill.links.includes(i.id)))
    return skill
  })
  ready.references={...ready.references,mode:'reference'}
  ready.learning={...ready.learning,projects:[],subjects:[]}
  const copy={...profile,jobs:profile.jobs.map(j=>j.id===current?{...j,title}:j)}
  ready.family={...plan.family,name:kit.heading,opening:kit.summary}
  const result=compose(copy,role,ready,null,'Local editorial preview',null,null,bullets)
  // Keep the internal audience explicit in place of the repeated label.
  for(const item of work.filter(internalAudience)){
    const line='• '+scopedBullet(item)
    const scoped='• '+item.text.replace(/^Developed and tested customer-facing (.+? features) in /,
      'Developed and tested $1 for internal customers in ')
    check(scoped.includes(' for internal customers in ')&&result.resume.split(line).length===2)
    result.resume=result.resume.replace(line,()=>scoped)
  }
  result.trace.summary=[...kit.proof]
  result.trace.proposedTitle=title
  return result
}


// Approving a change to the source or the proposal requires a new review.
// Contact details never enter the fingerprint.
export function editionStamp(profile,kit){
  const {stamp,require:patterns,...copy}=kit
  return hash([profile.jobs,profile.items,profile.skills,patterns.map(String),copy])
}
