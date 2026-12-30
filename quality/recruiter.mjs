import {resumeLines} from '../resume-sections.mjs'
import {metricChecks} from './metric-judgment.mjs'
import {contributionNote} from './contribution.mjs'
// Editorial questions on the actual text. Never score an applicant, infer
// qualifications, display contact details, or supply answers to the fact check.
const lenses=[
  {id:'systems',title:/\b(?:systems?|business process) analyst\b/i,need:/requirements|acceptance criteria|workflow/i,
   proof:/acceptance criteria|business rules|reconciliation|validat\w*|test cases?/i,
   focus:'Systems Analysis & Testing',example:'a business rule and how you tested it',first:/requirements|workflow|system integration|billing systems/i,
   evidence:/requirements|acceptance criteria|workflows/i,second:/testing|test cases|quality checks|validation|tests?\b/i},
  {id:'sales',title:/\b(?:sales|revenue|channel) operations\b|\brevops\b/i,need:/pipeline|bookings|win rates?|quota/i,
   proof:/bookings|pipeline|quota|win rates?/i,focus:'Sales Analytics',example:'the sales metric that changed a decision',first:/sales|bookings|revenue|pipeline/i,
   evidence:/sales|bookings|pipeline/i,second:/analytics|metrics?|win rates?|reports?|conversion/i},
  {id:'cost',title:/\b(?:finops|cloud financial|cost analyst|fp&a|financial analyst)\b/i,need:/cost optimization|unit economics|cloud spend|hosting expenses|cost drivers/i,
   proof:/forecast|budget|unit cost|model cost|actual (?:cost|spend)/i,focus:'Cost Analysis & Forecasting',example:'a cost driver, a forecast and the actuals available for comparison',first:/cost|budget|forecast|spend/i,
   evidence:/costs?|spend/i,second:/forecast/i}
]
export function lens(role={}){
  const hits=lenses.filter(l=>l.title.test(role.title||'')&&l.need.test(role.description||''))
  return hits.length===1?hits[0]:null
}

// Only a suggested display title for independent work. Never convert a target
// job title or a project name into an employment claim.
export function proposedTitle(job,role,items){
  const l=lens(role)
  return l&&evidenceTitle(job,items,l.focus,l.evidence,l.second)
}
export function evidenceTitle(job,items,label,first,second){
  if(job?.id!=='EMP-INDEPENDENT'||job.end!==null||job.title!=='Founder & Product Lead')return null
  const facts=items.filter(i=>i.job===job.id).map(i=>i.text.split(': ').at(-1)).filter(t=>
    !/\b(?:never|not|didn.t|no|would|planned|proposed|shadowed)\b/i.test(t)).join(' ')
  return first.test(facts)&&second.test(facts)?'Product Lead — '+label:null
}
export function recruiterRead(resume,role={},profile={}){
  if(typeof resume!=='string'||!resume.trim())return []
  const parts=resume.trim().split(/\n\s*\n/)
  const lead=parts.slice(1,3).join(' ')
  const l=lens(role)
  const job=profile?.jobs?.find(j=>j.id==='EMP-INDEPENDENT'&&j.end===null)
  const section=job&&parts.find(s=>s.startsWith(job.name+'\n'))
  const lines=section?.split('\n').slice(2).filter(s=>s.startsWith('• '))||[]
  const rows=resumeLines(resume)
  const notes=metricChecks(rows)
  const edit=rows.find(r=>r.editable&&['experience','project','summary'].includes(r.section)&&contributionNote(r.text))
  if(edit)notes.push(contributionNote(edit.text))
  if(l&&!l.first.test(lead))notes.push('Bring '+l.example+' into the opening if the work supports it.')
  if(l&&!l.proof.test(resume))notes.push('Check the source material for '+l.example+' before relying on the headline.')
  if(section&&section.split('\n')[1].startsWith('Founder & Product Lead  |'))
  {
    const items=(profile.items||[]).filter(i=>i.job===job.id&&i.text&&lines.some(t=>t.endsWith(i.text)))
    const title=proposedTitle(job,role,items)
    notes.push(title?'Consider “'+title+'” as a functional description. Keep the employer and dates unchanged.':'Consider leading with the product function. Keep the independent employer and dates clear.')
  }
  const amount=lines[0]?.search(/\d+(?:\.\d+)?%|\$\d/)??-1
  if(amount>=0&&!/\b(?:build|built|develop(?:ed)?|lead|led|design(?:ed)?|direct(?:ed)?)\b/i.test(lines[0].slice(0,amount)))
    notes.push('Explain what you build and the decisions you own before the first savings figure.')
  if(lines.length===1)notes.push('Look for a second distinct example of current work that supports this role.')
  if(lines.filter(t=>/^• (?:AI-assisted project|Built \w+ to )/i.test(t)).length>=3)
    notes.push('Group the projects around one responsibility and show a decision or test for each.')
  if(l?.id==='sales'&&/bookings/i.test(lead)&&!resume.split('• ').slice(1).some(b=>/bookings/i.test(b)&&/revenue/i.test(b)&&/reporting|mappings/i.test(b)))
    notes.push('Back the opening bookings claim with a specific employment example, if available.')
  if(l?.id==='systems'&&resume.split('• ').filter(b=>/new customer accounts/i.test(b)).length>1)
    notes.push('Two bullets cover customer setup. Keep the stronger one and look for a different reconciliation or testing decision.')
  if(l?.id==='sales'&&/\bpartner|channel/i.test(role.description)&&!/partner (?:sales|pipeline|reporting)|channel (?:sales|reporting)/i.test(resume))
    notes.push('Direct partner reporting is unclear here. Keep the source of the pipeline data explicit and use transferable experience.')
  if(l?.id==='cost'&&!/\b(?:AWS|GCP|Azure)\b.{0,42}(?:bill|budget|spend)/i.test(resume))
    notes.push('Keep infrastructure budget ownership distinct from application costs. Be ready to explain which expenses you tracked.')
  if(/SELECTED COURSE PROJECTS/.test(resume)&&lines.length>=4)
    notes.push('Check whether the course projects add a skill missing from the work history.')
  if(!notes.length)notes.push('Can you explain the decision behind the opening example and what changed as a result?')
  return notes
}

// Prefer existing records of decisions over a similarly named project.
// These weights affect retrieval only. They supply no résumé text.
export function workPriority(l,item){
  if(!l||!item.text||/\b(?:never|not|planned|simulated|synthetic)\b/i.test(item.text))return 0
  const t=item.text
  if(item.job==='EMP-INDEPENDENT'){
    if(l.id==='cost'&&/reduced?|cut|lowered/i.test(t)&&/model costs?|operating costs?|costs? per/i.test(t))return 8
    return 0
  }
  if(l.id==='sales'&&/bookings/i.test(t)&&/sales|revenue/i.test(t)&&/report|mapping/i.test(t))return 9
  if(l.id==='systems'&&/requirements|mapping/i.test(t)&&/reconcil|discrepanc|validation/i.test(t))return 7
  if(l.id==='cost'&&/budget|spend|billing/i.test(t)&&/forecast|actual|recover|close\b/i.test(t))return 8
  return 0
}
