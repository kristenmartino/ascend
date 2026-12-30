import {projectOrder} from './work-evidence.mjs'
import {internalAudience} from './finish.mjs'

// Employment metadata stays local. Missing endpoints must never create
// a current position. Only an explicit null means the role is ongoing.
const clean=value=>typeof value==='string'&&value.trim()&&!/[\x00-\x1f\u2028\u2029]/.test(value)
const month=value=>typeof value==='string'&&/^(?:19|20)\d\d-(?:0[1-9]|1[0-2])$/.test(value)
const display=s=>month(s)?s.slice(5)+'/'+s.slice(0,4):s
const period=s=>month(s)||typeof s==='string'&&/^(?:19|20)\d{2}$/.test(s)
export function datedTitle({title,start,end}){
  if(!period(start))return title
  const label=title+'  |  '
  if(end===null)return label+display(start)+' – Present'
  if(!period(end)||end<start)return label+'Started '+display(start)
  return label+display(start)+' – '+display(end)
}
export function chronology(jobs){
  if(!jobs.every(j=>clean(j.name)&&clean(j.title)&&month(j.start)&&
    (j.end===null||month(j.end)&&j.end>=j.start)))return null
  return [...jobs].sort((a,b)=>Number(b.end===null)-Number(a.end===null)||
    (b.end||'').localeCompare(a.end||'')||b.start.localeCompare(a.start))
}

export function needsAssistanceLabel(item){
  return item.job==='EMP-INDEPENDENT'&&/AI-assisted/i.test(item.contribution||'')
}
export function scopedBullet(item){
  if(internalAudience(item))return 'Internal customers — '+item.text
  if(needsAssistanceLabel(item)&&!/AI-assisted|AI assistance/i.test(item.text))
    return 'AI-assisted project — '+item.text
  return item.text
}

// Use only the local planner's already selected variants for extra detail.
// These never supply skills, summary citations, letter evidence or answers.
export function supportingWork(profile,plan,chosen,group,role={title:''}){
  if(!plan.fullTimeline||!chronology(profile.jobs))return []
  const groups=new Set(chosen.map(i=>group(i.id)))
  const key=t=>t.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
  const used=new Set(chosen.map(i=>key(i.text)))
  // Prefer an adjacent commercial or industry example when several
  // independent projects compete for the same space.
  const focus=/sales|commissions?|revenue/i.test(role.title)?/sales|commercial|revenue|pricing/i:
    /procurement|purchasing/i.test(role.title)?/vendor|purchas|procurement|financial analysis/i:null
  const independent=projectOrder(plan.selected,role)
  const relevance=i=>Number(!!focus&&focus.test(i.text))+
    (independent.includes(i.id)?2/(1+independent.indexOf(i.id)):0)
  const pool=[...plan.selected].sort((a,b)=>relevance(b)-relevance(a))
  const added=[]
  const count=id=>chosen.concat(added).filter(i=>i.job===id).length
  // Cover missing roles first. A second relevant example is optional.
  for(const round of [0,1])for(const candidate of pool){
    if(count(candidate.job)!==round||groups.has(group(candidate.id)))continue
    if(round&&(chosen.length+added.length>=14||!(candidate.direct>=1)))continue
    const item=profile.items.find(i=>i.id===candidate.id)
    if(!item||item.job!==candidate.job||item.variant!==candidate.variant||item.text!==candidate.text||
      !profile.jobs.some(j=>j.id===item.job)||!clean(item.text)||used.has(key(item.text))||
      profile.items.some(i=>i.id!==item.id&&key(i.text)===key(item.text))||
      (/customer-facing/i.test(item.text)&&item.limits.some(t=>/internal.customer/i.test(t))&&!internalAudience(item)))continue
    groups.add(group(item.id))
    used.add(key(item.text))
    added.push(item)
  }
  return added
}
