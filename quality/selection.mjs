import {selectOptions} from './resume-options.mjs'
import {lens,workPriority} from './recruiter.mjs'
import {selectSection} from './independent-section.mjs'
// Retrieval signals only. A match never establishes a qualification.
import {businessFocus,businessFit} from './decisions.mjs'
import {evidenceGroup,planDraft} from '../tailor.mjs'

import {focusOf} from './letter-angle.mjs'
export {focusOf}
const migration=t=>/\b(?:cutover|migration|implementation|onboarding)\b/i.test(t)&&/\b(?:customers?|clients?|stakeholders?)\b/i.test(t)
const reports=t=>/\b(?:built|created|developed|designed)\b[^.]*\b(?:reports?|dashboards?)\b/i.test(t)
const owner=t=>/\b(?:owned|managed|prioritized|refined)\b[^.]*\bbacklog\b/i.test(t)
export function relevance(kind,item){
  const t=item.text
  if(kind==='rollout'&&migration(t))return 3+(/\b(?:managed|led|coordinated)\b/i.test(t)?2:0)+(/\b(?:cutover|readiness|validation)\b/i.test(t)?3:0)+(/\d/.test(t)?1:0)
  if(kind==='backlog')return owner(t)?8:/\bacceptance criteria\b/i.test(t)&&/\b(?:testing|release)\b/i.test(t)?5:0
  if(kind==='reporting'&&reports(t))return /\bsynthetic\b/i.test(t)||item.job==='EMP-INDEPENDENT'?1:7
  return 0
}
export function previewPlan(profile,job,family='',focus='',options={}){
  const plan=basePlan(profile,job,family,focus,options)
  if(focus.trim())return plan
  const automatic=(options.resumeOnly||options.automaticSelection)&&!family&&!profile.foundationChoice
  const source=automatic?diversifyWork(plan,job):plan
  const base=selectSection(profile,job,source,options.careerEvidence,evidenceGroup)
  return automatic&&options.resumeOnly?selectOptions(profile,job,base,evidenceGroup):base
}
function basePlan(profile,job,family,focus,options){
  const kind=focusOf(job)
  const delivery=kind==='rollout'||/\b(?:program|project) manager\b/i.test(job.title)&&!/\bproduct manager\b/i.test(job.title)
  const focusArea=businessFocus(job)
  const target=focus.trim()||family?null:lens(job)
  const score=item=>Math.max(relevance(kind,item),businessFit(focusArea,item),workPriority(target,item))
  const plan=planDraft(profile,job,family||(delivery?'RF-TPM':''),focus,{...options,priority:score})
  if(plan.learning)for(const c of plan.learning.credentials){
    if(c.id==='EDU-MSFT-AGENTIC'&&profile.education.includes(c.label))c.selected=true
  }
  // Imported foundations already combine these priorities before picking
  // bullets and deriving skills. Avoid replacing that selection afterward.
  if(plan.references.star?.key||!kind&&!focusArea)return plan
  const all=[...plan.selected,...plan.other]
  const byJob=new Map()
  for(const item of plan.selected)byJob.set(item.job,(byJob.get(item.job)||0)+1)
  const selected=[],groups=new Set()
  for(const [jobId,count] of byJob){
    const choices=all.filter(i=>i.job===jobId)
    if(jobId==='EMP-INDEPENDENT'&&profile.jobs.some(j=>j.id===jobId&&j.end===null)){
      selected.push(...plan.selected.filter(i=>i.job===jobId))
      continue
    }
    // Prefer an unambiguous alternative to an externally worded internal project.
    const safe=choices.filter(i=>!(/customer-facing/i.test(i.text)&&!/internal customer/i.test(i.text)&&i.limits.some(l=>/internal.customer/i.test(l))))
    const ranked=(safe.length?safe:choices).sort((a,b)=>score(b)-score(a)||
      Number(plan.selected.includes(b))-Number(plan.selected.includes(a)))
    let added=0
    for(const item of ranked){
      const group=evidenceGroup(item.id)
      if(groups.has(group))continue
      groups.add(group)
      selected.push(item)
      if(++added===count)break
    }
  }
  plan.selected=selected.sort((a,b)=>score(b)-score(a)||b.fit-a.fit)
  plan.other=all.filter(i=>!selected.includes(i))
  return plan
}

// Even without private phrasing, trade a repeated setup example for a
// different, closely ranked task at the same employer. Protect skill support.
export function diversifyWork(plan,job){
  if(lens(job)?.id!=='systems'||!plan.fullTimeline)return plan
  const setup=i=>/new customer accounts|customer account setup/i.test(i.text)
  const seen=new Set(),selected=[...plan.selected],other=[...plan.other]
  let changed=false
  for(const [n,item] of selected.entries()){
    if(item.job==='EMP-INDEPENDENT'||!setup(item))continue
    if(!seen.has(item.job)){seen.add(item.job);continue}
    const replacement=other.filter(i=>i.job===item.job&&!setup(i)&&i.fit>=item.fit*.65&&
      !i.limits.some(l=>/internal.customer/i.test(l))&&/tested|reconcil|validation|workflow/i.test(i.text)&&
      !selected.some(x=>evidenceGroup(x.id)===evidenceGroup(i.id))&&
      plan.skills.every(s=>!s.links.includes(item.id)||s.links.includes(i.id)||
        selected.some(x=>x!==item&&s.links.includes(x.id)))).sort((a,b)=>b.fit-a.fit)[0]
    if(!replacement)continue
    other[other.indexOf(replacement)]=item
    selected[n]=replacement
    changed=true
  }
  return changed?{...plan,selected,other}:plan
}
