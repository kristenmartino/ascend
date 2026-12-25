// Role positioning is a selection hint only. Never retain uploaded prose or a filename.
import {reference,validateLibrary} from './career-context.mjs'
import {clean,classify} from './foundation-roles.mjs'
export async function foundation(p,text,hint='',fallback=''){
  if(!text?.trim()||text.length>90000)throw Error('Choose a text résumé under 90,000 characters.')
  const lines=text.split(/[\r\n]+/).map(x=>x.trim()).filter(Boolean)
  if(lines.length>1200||lines.length<2||clean(lines[0])!==clean(p.contact.split('\n')[0]))
    throw Error('Check the applicant name on the first line and the résumé text.')
  const heading=lines.slice(1,8).filter(x=>!/@|https?:|linkedin\.|\d{3}[-.) ]\d{3}/i.test(x)).join(' ').slice(0,230)
  const role=p.roles.find(x=>x.id===fallback)
  const kind=classify(p,heading,hint)||(role&&{label:role.name,family:role.id})
  if(!kind)throw Error('No recognizable role in the heading or document name.')
  const body=lines.join('\n')
  const ref=reference(p,body,kind.label,kind.family,true)
  if(!ref?.ids.length&&!ref?.skills.length)throw Error('No matching approved examples or skills.')
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(clean(text)))
  const key=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
  const skill=lines.findIndex(t=>/^(?:technical skills|skills|core competencies|expertise|core skills)\b/i.test(t))
  const experience=lines.findIndex(t=>/^(?:(?:professional|work|relevant) )?experience\b/i.test(t))
  const exact=ref.ids.filter(id=>lines.some(x=>clean(x)===clean(p.items.find(i=>i.id===id).text)))
  const other=classify(p,hint)
  const analytics=['RF-SR-DATA-ANALYST','RF-SR-BA','RF-BSA','RF-BI-DEV']
  const compatible=analytics.includes(kind.family)&&analytics.includes(other?.family)
  const related=compatible&&other.family!==ref.family?[other.family]:[]
  if(compatible&&other.family==='RF-SR-BA'&&p.roles.some(r=>r.id==='RF-BSA'))related.push('RF-BSA')
  if(kind.label==='BI Analyst'&&p.roles.some(r=>r.id==='RF-BI-DEV'))related.push('RF-BI-DEV')
  if(kind.label.includes('Business Analyst')&&p.roles.some(r=>r.id==='RF-SR-BA'))related.push('RF-SR-BA')
  return {...ref,key,exact,related:[...new Set(related)],skillsLast:experience>=0&&skill>experience}
}
export function addFoundations(p,refs){
  const lib=p.library||{owner:p.name,stars:[],projects:[],styles:[]}
  const stars=lib.stars.slice()
  let added=0
  for(const ref of refs){
    if(stars.some(x=>x.key===ref.key))continue
    const old=stars.findIndex(x=>!x.key&&
      JSON.stringify(x.ids)===JSON.stringify(ref.ids)&&JSON.stringify(x.skills)===JSON.stringify(ref.skills))
    const revision=1+Math.max(0,...stars.filter(x=>x.label===ref.label).map(x=>x.revision||1))
    if(old>=0)stars[old]={...ref,revision:stars[old].revision||1}
    else stars.push({...ref,revision})
    added++
  }
  if(!added)return p
  const next={...p,version:crypto.randomUUID(),library:{...lib,stars}}
  validateLibrary(next)
  return next
}
export const displayRef=x=>x.label+(x.revision?' · v'+x.revision:'')
