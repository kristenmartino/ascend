// Each group represents one position. An employment edit can never move
// evidence to another position, including a second role at the same employer.
import {implementationConflict,attributionConflict} from './attribution.mjs'
import {expandedAuthority} from './authority.mjs'
import {supportedScope} from './project-bullets.mjs'

export const employmentGuide=' Also return experience, an array of {text,ids} bullets for employment. Each group in brief.employment is a separate position. Consider every position. Write a specific bullet when the evidence adds a relevant decision, action or capability. Rewrite for fit or keep strong existing wording by omitting that edit. Use one ID per bullet, once, from the selected ids. For a group missing from ids you may additionally cite ONE record in that group for experience only. No headings, dates, labels, bullets or employer names as prefixes. Use at most 260 characters each. Preserve internal audiences, team credit, scope, estimates and units. Never promote assistance to ownership. Do not repeat the same achievement. Return [] for no edits.'
export const employmentAudit=' Verify each experience passage using only the single cited record for that position. Check the specific action, responsibility, audience, figures and limits. Reject any unsupported clause or transfer of duties, credit or results, even between roles at one employer.'

export function employmentUnit(request,result,pool,valid,requireValue){
  const rows=result.experience
  if(rows===undefined)return
  const groups=request.employment
  const message='Check employment bullet wording, position, credit, numbers and citations.'
  requireValue(groups&&Array.isArray(rows)&&rows.length<=12,message)
  if(!rows.length)return
  const used=new Set(),lines=new Set(),passages=[],records=[]
  for(const row of rows){
    requireValue(row&&Array.isArray(row.ids)&&row.ids.length===1,message)
    const [id]=row.ids,record=pool.get(id),group=groups.find(g=>g.includes(id))
    const t=row.text
    requireValue(record&&!record.independent&&group&&!used.has(id)&&
      (result.ids.includes(id)||!group.some(k=>result.ids.includes(k)||used.has(k)))&&
      valid(t)&&t.length<=260&&!/[•|\u2028\u2029]|^[-*]\s/.test(t)&&!lines.has(t.toLowerCase())&&
      !request.evidence.some(e=>e.id.length>4&&t.includes(e.id)&&/[-_0-9]/.test(e.id))&&
      supportedScope(t,record),message)
    const proof=[record.text,...(record.scopes||[])].join(' ')
    const claim='i '+t.toLowerCase()
    const restrictions=record.limits.map(s=>s.toLowerCase())
    requireValue(!implementationConflict(record,claim)&&!attributionConflict(proof.toLowerCase(),restrictions,claim)&&
      !expandedAuthority(proof.toLowerCase(),claim,restrictions),message)
    if(record.limits.some(s=>/internal.customer/i.test(s))&&/customers?|clients?|users?|facing/i.test(t))
      requireValue(/internal/i.test(t)&&!/external/i.test(t),message)
    if(/\b(?:solely|single-handedly|owned|led|directed|managed)\b/i.test(t))
      requireValue(t.match(/\b(?:solely|single-handedly|owned|led|directed|managed)\b/gi)
        .every(word=>new RegExp('\\b'+word+'\\b','i').test(proof)),message)
    used.add(id)
    lines.add(t.toLowerCase())
    passages.push({text:t,ids:[id]})
    records.push(record)
  }
  return {part:'experience',company:request.role.company,title:request.role.title,
    text:passages.map(p=>p.text).join(' '),passages,records}
}
