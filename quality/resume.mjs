import {leadFamily} from './lead.mjs'

const datePart=value=>!value?'Present':/^\d{4}-\d{2}$/.test(value)?value.slice(5)+'/'+value.slice(0,4):value
const words=text=>' '+text.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu,' ').trim()+' '

function skillLines({plan,role},selected){
  const posting=words(role.title+' '+role.description)
  const lead=selected[0]
  const skills=plan.skills.filter(s=>s.label.trim()&&selected.some(i=>s.links.includes(i.id))&&
    (s.links.includes(lead.id)||plan.family.skills.includes(s.id)||posting.includes(words(s.label))))
    .sort((a,b)=>Number(b.links.includes(lead.id))-Number(a.links.includes(lead.id)))
  const portfolio=s=>s.basis==='portfolio'||!selected.some(i=>i.job!=='EMP-INDEPENDENT'&&s.links.includes(i.id))
  const labels=group=>[...new Set(skills.filter(s=>portfolio(s)===group).map(s=>s.label))].join('  •  ')
  const projects=labels(true)
  return [labels(false),projects&&'Portfolio projects — '+projects].filter(Boolean)
}

// Rebuild from reviewed IDs only. Preserve the profile timeline and use the
// writer's ordering within each job. A preference never adds a missing source.
export function verifiedResume(ctx,ids){
  const {profile,plan,strategy}=ctx
  const selected=ids.map(id=>profile.items.find(i=>i.id===id))
  const preferred=ids.indexOf(strategy.preferredId)
  if(preferred>0)selected.unshift(...selected.splice(preferred,1))
  const lead=selected[0]
  const jobs=profile.jobs.filter(j=>selected.some(i=>i.job===j.id))
  const sections=[profile.contact,plan.family.name.toUpperCase()]
  const {opening}=leadFamily(plan.family,lead)
  // Feature the complete role, including dates, rather than repeating
  // an employer or leaving a dated entry without any work beneath it.
  const featured=jobs.find(j=>j.id===lead.job)
  const entry=(job,intro)=>{
    const rows=selected.filter(i=>i.job===job.id&&!(intro&&i===lead))
    return [job.name,job.title+'  |  '+datePart(job.start)+' – '+datePart(job.end),
      ...(intro?[intro]:[]),...rows.map(i=>'• '+i.text)].join('\n')
  }
  if(opening)sections.push(entry(featured,opening))
  const skills=skillLines(ctx,selected)
  if(skills.length)sections.push('SKILLS\n'+skills.join('\n'))
  const older=!opening&&jobs[0]!==featured
  if(older)sections.push('RELEVANT EXPERIENCE',entry(featured))
  const remaining=jobs.filter(j=>j!==featured||(!opening&&!older))
  if(remaining.length)sections.push(older?'ADDITIONAL EXPERIENCE':'EXPERIENCE',...remaining.map(j=>entry(j)))
  const projects=plan.learning?.projects.filter(x=>x.selected)||[]
  if(projects.length)sections.push('SELECTED COURSE PROJECTS\n'+projects.map(x=>'• '+x.name+' — '+x.text).join('\n'))
  const education=profile.education.filter(line=>!plan.learning?.credentials.some(c=>c.label===line&&!c.selected))
  const topics=plan.learning?.subjects.filter(x=>x.selected)||[]
  if(topics.length)education.push('Selected coursework — '+topics.map(x=>x.label).join(' • '))
  if(education.length)sections.push('EDUCATION & CREDENTIALS\n'+education.join('\n'))
  return sections.join('\n\n')
}
