import {alignSkills} from './draft-coverage.mjs'
import {projectOrder} from './work-evidence.mjs'
import {chronology,datedTitle,scopedBullet,supportingWork} from './timeline.mjs'
import {internalAudience} from './finish.mjs'
import {evidenceGroup} from '../tailor.mjs'
import {leadFamily} from './lead.mjs'

export {datedTitle}
const words=text=>' '+text.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu,' ').trim()+' '

function skillLines({plan,role},selected){
  const posting=words(role.title+' '+role.description)
  const lead=selected[0]
  const primary=plan.skills.filter(s=>s.label.trim()&&selected.some(i=>s.links.includes(i.id))&&
    (s.links.includes(lead.id)||plan.family.skills.includes(s.id)||posting.includes(words(s.label))))
    .sort((a,b)=>Number(b.links.includes(lead.id))-Number(a.links.includes(lead.id)))
  const records=selected.filter(i=>i.job!=='EMP-INDEPENDENT').map(source=>({id:source.id,text:source.text,source}))
  const order=alignSkills(primary.map(s=>s.id),plan.skills,records,role)
  const skills=order.map(id=>plan.skills.find(s=>s.id===id))
  const portfolio=s=>s.basis==='portfolio'||!selected.some(i=>i.job!=='EMP-INDEPENDENT'&&s.links.includes(i.id))
  const labels=group=>[...new Set(skills.filter(s=>portfolio(s)===group).map(s=>s.label))].join('  •  ')
  const projects=labels(true)
  return [labels(false),projects&&'Portfolio projects — '+projects].filter(Boolean)
}

// Add at most one previously selected example between two dated roles.
// No inferred dates, unselected history, duplicate accomplishments or
// replacement of the writer's lead. The caller checks the full résumé again.
export function interveningExample({evidence,profile,plan},ids){
  if(ids.length>=plan.selected.length)return
  const jobs=new Set(evidence.filter(e=>ids.includes(e.id)).map(e=>e.job))
  const groups=new Set(ids.map(evidenceGroup))
  const month=s=>typeof s==='string'&&/^\d{4}-(?:0[1-9]|1[0-2])$/.test(s)
  const dated=profile.jobs.filter(j=>jobs.has(j.id)&&month(j.start)&&
    (j.end===null||month(j.end)&&j.start<=j.end))
  if(dated.length<2)return
  const candidates=[]
  for(const job of profile.jobs){
    if(jobs.has(job.id)||!job.title||!month(job.start)||!month(job.end)||job.start>job.end)continue
    if(!dated.some(j=>j.end&&j.end<job.start)||!dated.some(j=>job.end<j.start)||
       dated.some(j=>j.start<=job.end&&(!j.end||j.end>=job.start)))continue
    const examples=plan.selected.filter(e=>e.job===job.id)
    if(examples.length!==1)continue
    const [selected]=examples
    const item=evidence.find(e=>e.job===job.id&&e.employer===job.name&&e.id===selected.id&&e.text===selected.text)
    if(!item||groups.has(evidenceGroup(item.id))||/[\r\n\u2028\u2029]/.test(item.text))continue
    if(!profile.items.some(e=>e.id===item.id&&e.job===item.job&&e.text===item.text))continue
    if(evidence.filter(e=>e.text===item.text).length===1)candidates.push(item)
  }
  if(candidates.length===1)return candidates[0]
}

// Rebuild from reviewed IDs only. Preserve the profile timeline and use the
// writer's ordering within each job. A preference never adds a missing source.
export function verifiedResume(ctx,ids,fullTimeline=false){
  const {profile,plan,strategy}=ctx
  const selected=ids.map(id=>profile.items.find(i=>i.id===id))
  // Relevance outranks the order in which the reviewer listed the jobs.
  // Promote only a checked employment example tied to a posting priority.
  // An explicit selection always wins, including a portfolio example.
  const priority=selected[0].job==='EMP-INDEPENDENT'&&!strategy.preferredId
    ?strategy.priorities.flatMap(p=>p.ids).find(id=>selected.some(i=>i.id===id&&i.job!=='EMP-INDEPENDENT'&&
      !/\b(?:simulation|synthetic|fictional|hypothetical|simulated)\b/i.test(i.text)))
    :undefined
  const preferred=ids.indexOf(strategy.preferredId??priority)
  if(preferred>0)selected.unshift(...selected.splice(preferred,1))
  const lead=selected[0]
  const jobs=profile.jobs.filter(j=>selected.some(i=>i.job===j.id))
  // A family label can be a different job title. Use a subject heading for
  // analyst postings, specializing only when the selected work supports it.
  const analyst=plan.family.name==='BI Developer'&&/\b(?:BI|business intelligence) analyst\b/i.test(ctx.role.title)
  const revenue=analyst&&/\brevenue\b/i.test(ctx.role.description)&&selected.some(i=>
    i.job!=='EMP-INDEPENDENT'&&/\b(?:revenue reporting|bookings and revenue)\b/i.test(i.text)&&
    /\breport(?:ing|s)\b/i.test(i.text)&&!/\b(?:no|never|not|simulated|synthetic)\b/i.test(i.text))
  const heading=analyst?(revenue?'Business Intelligence and Revenue Reporting':'Business Intelligence'):plan.family.name
  const sections=[profile.contact,heading.toUpperCase()]
  const {opening}=leadFamily(plan.family,lead)
  // Feature the complete role, including dates, rather than repeating
  // an employer or leaving a dated entry without any work beneath it.
  const featured=jobs.find(j=>j.id===lead.job)
  const entry=(job,intro)=>{
    const rows=selected.filter(i=>i.job===job.id&&!(intro&&i===lead))
    return [job.name,datedTitle(job),
      ...(intro?[intro]:[]),...rows.map(i=>'• '+(internalAudience(i)?'Internal customers — ':'')+i.text)].join('\n')
  }
  const timeline=fullTimeline&&profile.jobs.length>=3?chronology(profile.jobs):null
  if(opening)sections.push(entry(featured,timeline?'Independent project — '+scopedBullet(lead):opening))
  const skills=skillLines(ctx,selected)
  if(skills.length)sections.push('SKILLS\n'+skills.join('\n'))
  const older=!opening&&jobs[0]!==featured
  if(timeline){
    sections.push('PROFESSIONAL EXPERIENCE',...timeline.filter(job=>!opening||job!==featured).map(job=>
      [job.name,datedTitle(job),...selected.filter(i=>i.job===job.id).map(i=>'• '+scopedBullet(i))].join('\n')))
  }else if(older)sections.push('RELEVANT EXPERIENCE',entry(featured))
  const remaining=jobs.filter(j=>j!==featured||(!opening&&!older))
  if(!timeline&&remaining.length)sections.push(older?'ADDITIONAL EXPERIENCE':'EXPERIENCE',...remaining.map(j=>entry(j)))
  const projects=plan.learning?.projects.filter(x=>x.selected)||[]
  if(projects.length)sections.push('SELECTED COURSE PROJECTS\n'+projects.map(x=>'• '+x.name+' — '+x.text).join('\n'))
  const education=profile.education.filter(line=>!plan.learning?.credentials.some(c=>c.label===line&&!c.selected))
  const topics=plan.learning?.subjects.filter(x=>x.selected)||[]
  if(topics.length)education.push('Selected coursework — '+topics.map(x=>x.label).join(' • '))
  if(education.length)sections.push('EDUCATION & CREDENTIALS\n'+education.join('\n'))
  return sections.join('\n\n')
}

// Look for missing employment beyond the span of the writer's examples.
// Require a direct posting match, not a role-family bonus alone. Never
// expand the selection, infer dates or add an ambiguous accomplishment.
export function coverageExamples({profile,plan,evidence,role},ids){
  const slots=Math.min(2,plan.selected.length-ids.length,7-ids.length)
  if(slots<=0||ids.length<2)return []
  const used=evidence.filter(e=>ids.includes(e.id))
  const jobs=new Set(used.map(e=>e.job)),groups=new Set(ids.map(evidenceGroup))
  const additions=[],considered=new Set()
  const month=s=>typeof s==='string'&&/^\d{4}-(?:0[1-9]|1[0-2])$/.test(s)
  const dated=profile.jobs.filter(j=>jobs.has(j.id))
  if(dated.length!==jobs.size||!dated.length||dated.some(j=>!month(j.start)||
    (j.end!==null&&(!month(j.end)||j.end<j.start))))return []
  const earliest=dated.map(j=>j.start).sort()[0]
  const addedJobs=[]
  for(const item of [...plan.selected].sort((a,b)=>b.direct-a.direct)){
    if(considered.has(item.job))continue
    considered.add(item.job)
    if(jobs.has(item.job)||item.job==='EMP-INDEPENDENT'||!Number.isFinite(item.direct)||item.direct<1||
       groups.has(evidenceGroup(item.id)))continue
    const job=profile.jobs.find(j=>j.id===item.job)
    if(!job?.title||!job.name||!month(job.start)||!month(job.end)||job.start>job.end)continue
    if(job.end>=earliest||addedJobs.some(j=>j.start<=job.end&&job.start<=j.end))continue
    if(plan.selected.filter(x=>x.job===job.id&&x.direct===item.direct).length!==1)continue
    const e=evidence.find(x=>x.id===item.id&&x.job===job.id&&x.employer===job.name&&x.text===item.text)
    if(!e||!e.text.trim()||/[\r\n\u2028\u2029]/.test(e.text+job.name+job.title)||
      /\b(?:simulation|synthetic|fictional|hypothetical|simulated)\b/i.test(e.text)||
      (/customer-facing/i.test(e.text)&&e.limits?.some(l=>/internal.customer/i.test(l))&&!internalAudience(e)))continue
    if(evidence.filter(x=>x.text.trim().normalize('NFKC')===e.text.trim().normalize('NFKC')).length!==1||
       !profile.items.some(x=>x.id===e.id&&x.job===job.id&&x.text===e.text))continue
    additions.push(e)
    addedJobs.push(job)
    jobs.add(job.id)
    groups.add(evidenceGroup(e.id))
    if(additions.length===slots)break
  }
  // Give an omitted current role a sourced example before the final
  // review. Never suggest unselected items or replace a chosen lead.
  if(additions.length<slots&&role&&!jobs.has('EMP-INDEPENDENT')&&
     profile.jobs.some(j=>j.id==='EMP-INDEPENDENT'&&j.end===null)){
    const order=projectOrder(plan.selected,role)
    const eligible=supportingWork(profile,plan,[...used,...additions],evidenceGroup,role)
    const item=order.map(id=>eligible.find(i=>i.id===id)).find(Boolean)
    const match=item&&evidence.find(e=>e.id===item.id&&e.job===item.job&&e.text===item.text&&e.variant===item.variant&&
      profile.jobs.some(j=>j.id===e.job&&j.name===e.employer))
    if(match)additions.push(match)
  }
  return additions
}
