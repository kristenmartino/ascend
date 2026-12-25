// Retrieval signals only. A match never establishes a qualification.
import {businessFocus,businessFit} from './decisions.mjs'
import {evidenceGroup,planDraft} from '../tailor.mjs'

export function focusOf(job){
  const title=job.title
  if(/\b(?:implementation|onboarding|deployment)\b/i.test(title)&&/\b(?:manager|lead|specialist|consultant)\b/i.test(title))return 'rollout'
  if(/\bproduct (?:owner|manager)\b/i.test(title)&&/\b(?:backlog|user stories|acceptance criteria)\b/i.test(job.description))return 'backlog'
  if(/\b(?:data analyst|bi analyst|business intelligence|reporting analyst)\b/i.test(title)&&/\b(?:dashboards?|reports?|reporting)\b/i.test(job.description))return 'reporting'
}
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
  const kind=focusOf(job)
  const delivery=kind==='rollout'||/\b(?:program|project) manager\b/i.test(job.title)&&!/\bproduct manager\b/i.test(job.title)
  const focusArea=businessFocus(job)
  const score=item=>Math.max(relevance(kind,item),businessFit(focusArea,item))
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
