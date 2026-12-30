import {metricGuide} from './quality/metric-judgment.mjs'
import {contributionGuide} from './quality/contribution.mjs'
// Shared by the passage editor and application chat. Offsets refer to the original
// text, including any CRLF endings, indentation and Unicode bullet characters.
export const sections={
  summary:{label:'Professional summary',max:55,guide:'Position the candidate for this role in 2–3 short sentences. Lead with relevant expertise and at most one concrete result. Synthesize strengths. Leave task lists and detailed examples in Experience.'},
  skills:{label:'Skills',max:45,guide:'List relevant, verified skills in concise phrases. Keep the existing delimiter and any category label. No narrative, achievements or metrics.'},
  experience:{label:'Experience',max:45,guide:'Describe one contribution for this employer. Lead with a decision or action. Show what someone could check or change. Use outcomes only when documented. Preserve scope, tense and ownership.'},
  project:{label:'Projects',max:40,guide:'Show how one feature works and the decision it enables. Distinguish directing AI-assisted development from writing the code. Distinguish personal projects, coursework and production work. Preserve course project names.'},
  education:{label:'Education & credentials',max:35,guide:'Only adjust spacing and punctuation. Preserve institution, qualification, dates and completion status exactly.'},
  other:{label:'Other résumé content',max:45,guide:'Preserve the existing purpose and format. Make one concise point.'}
}
export const style='Use concise résumé language without first-person pronouns, commentary, headings or new lines. Preserve bullet markers. Do not paste evidence verbatim into a summary, repeat other bullets or invent facts. If an example belongs elsewhere, explain where in feedback.'
const headings=[
  [/^(?:(?:professional|executive|career|personal|qualifications?) )?(?:summary|profile|overview|objective)$|^summary of qualifications$/i,'summary'],
  [/^(?:(?:core|key|professional|technical|relevant|additional) )?(?:skills|competencies|expertise|technologies|skills (?:&|and) tools|tools (?:&|and) technologies)$/i,'skills'],
  [/^(?:(?:professional|work|career|employment|relevant|additional) )?(?:experience|history)$/i,'experience'],
  [/^(?:(?:selected|course|technical|personal|academic|portfolio|relevant|independent) )*(?:projects|portfolio)$/i,'project'],
  [/^(?:education|credentials|certifications?|training|licenses|professional development)(?: (?:&|and|\/) (?:education|credentials|certifications?|training|licenses))?$/i,'education']
]
const bullet=/^[•▪◦*-]\s+/
const dated=t=>/\s[|–—]\s.*\b(?:19|20)\d{2}\b/.test(t)
const contact=/https?:\/\/|www\.|\S+@\S+|(?:linkedin|github)\.com\/|(?:\(?\d{3}\)?[ .-])\d{3}[ .-]\d{4}/i
export function resumeLines(value){
  const lines=Array.from(value.matchAll(/[^\r\n]+/g),m=>({text:m[0].trim(),start:m.index+m[0].search(/\S/)})).filter(r=>r.text)
  let area='summary',employer='',course=false,explicit=false
  return lines.map(({text,start},i)=>{
    const next=lines[i+1]?.text||''
    const heading=headings.find(([re])=>re.test(text.replace(/:$/,'').replace(/\s+/g,' ')))
    let section=area,editable=true
    if(heading){
      area=heading[1];explicit=true;employer='';course=/course/i.test(text)
      section='heading';editable=false
    }else if((!i&&!bullet.test(text))||contact.test(text)||(!explicit&&text.includes('|')&&!dated(text)&&!bullet.test(text))){
      section='header';editable=false
    }else if(!bullet.test(text)&&area!=='education'&&(dated(text)||dated(next))){
      if(!dated(text))employer=text
      area='experience';section='role';editable=false
    }else if(!bullet.test(text)&&text===text.toUpperCase()&&area!=='skills'&&area!=='education'){
      if(explicit){area='other';employer=''}
      section='heading';editable=false
    }else if(bullet.test(text)&&!explicit&&area==='summary'){
      section='experience'
    }else if(area==='experience'&&bullet.test(text)&&/independent .*development|portfolio projects/i.test(employer)){
      section='project'
    }
    const prefix=course&&section==='project'?text.match(/^.*? — /)?.[0]:undefined
    return {start,text,section,editable,employer:employer||undefined,prefix}
  })
}
export function guidance(section){
  const spec=sections[section]
  return spec?spec.label+' · '+spec.max+' words maximum. '+spec.guide+(['summary','experience','project'].includes(section)?' '+metricGuide+' '+contributionGuide:''):''
}
const words=s=>s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
const firstPerson=text=>/\b(?:I|me|my|mine|myself|we|our|ours|ourselves)\b/.test(text.replace(/\b(?:Level|Part|Phase|Exam|Type|Class|Series) I\b/g,''))||/\b(?:my|myself|we|our|ourselves)\b/i.test(text)

// A frequency moved to the front can require a subject for a natural sentence.
// Accept a single “I” only when the original bullet describes the same work.
// This checks style only. Both editors still validate the proposed facts.
function sameRecurringWork(row,body){
  if(row.section!=='experience'||!bullet.test(row.text))return false
  const source=row.text.replace(bullet,'').match(/^(.+) (?:per|each|every) (\w+)\.?$/i)
  const edit=body.match(/^(?:[Ee]ach|[Ee]very) (\w+),? I (.+)$/)
  if(!source||!edit||source[2].toLowerCase()!==edit[1].toLowerCase()||firstPerson(edit[2]))return false
  const work=text=>text.toLowerCase().replace(/\.$/,'')
    .replace(/\b(?:a )?minimum of\b/g,'at least')
    .replace(/\b(?:a )?maximum of\b/g,'up to')
  return work(source[1])===work(edit[2])
}

export function sectionIssue(row,after){
  const spec=sections[row?.section]
  if(!spec)return ''
  const text=after.trim(),body=text.replace(bullet,'')
  const marker=s=>s.match(bullet)?.[0].trim()||''
  let reason=''
  if(!body||/[\r\n]/.test(text)||marker(text)!==marker(row.text)||(/[•▪◦]/.test(body)&&row.section!=='skills'&&row.section!=='education'))reason='Keep the original line and bullet format.'
  else if(body.split(/\s+/).length>spec.max)reason='Limit this revision to '+spec.max+' words.'
  else if(firstPerson(body)&&!sameRecurringWork(row,body))reason='Use résumé language without first-person pronouns.'
  else if(row.section==='summary'&&(/;/.test(body)||body.split(/[.!?]\s+(?=[A-Z])/).length>3||/^(?:professional )?summary\s*:/i.test(body)))reason='Use up to three short sentences and save detailed tasks for Experience.'
  else if(row.section==='skills'&&(/(?:\d%|[.!?]\s|^(?:built|managed|led|developed|implemented|reduced|delivered)\b)/i.test(body)||['•','|',','].some(d=>row.text.includes(d)&&!text.includes(d))))reason='Use skill phrases with the existing separator.'
  else if(row.section==='education'&&words(text).join(' ')!==words(row.text).join(' '))reason='Keep all credential details unchanged.'
  else if(row.prefix&&!text.startsWith(row.prefix))reason='Keep the course project name unchanged.'
  return reason?spec.label+' — '+reason:''
}
