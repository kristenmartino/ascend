import {guideFor,letterStyle} from './letter-guide.mjs'
import {decisionScenario} from './decisions.mjs'
import {checkPassage} from './factual.mjs'
import {verifiedResume} from './resume.mjs'
import {coverageNote,narrative,letterProof} from './editorial.mjs'
import {focusOf,previewPlan} from './selection.mjs'
import {leadFamily} from './lead.mjs'
// A preview is never a workspace version. Only the local renderer sees contact data.
import {checkProfile,chooseLearning,compose,evidenceGroup,subset,validateProse,writingInput} from '../tailor.mjs'
import {descriptionKind} from '../posting.mjs'
import {editableQuestion,planStrategy} from './strategy.mjs'
import {libraryHints,styleInstructions} from './library.mjs'

const personalDecision=/\b(?:age|how old|how (?:many|much) (?:years?|experience|management experience)|what (?:is|would be) your (?:earliest|preferred start|availability|notice)|when (?:are|can|could|would) you (?:join|begin|start)|how soon|(?:soonest|earliest) (?:date|day)|how long (?:have|has|did|were|in|working|using)|length of (?:service|experience|employment)|duration of|time (?:spent|working) (?:with|using)|how many (?:people|months|direct reports|employees|staff|days|weeks)|years? (?:using|working|managing)|travel|commut\w*|willing to|notice period|shifts?|citizenship|work status|contract rate|income|earnings|residen\w*|emergency contact|marital|date of birth|ssn|ethnicity|national origin)\b/i
const promptRisk=/\b(?:salary|compensation|visa|pay|sponsor\w*|disclos\w*|eligible|eligibility|authorization|relocat\w*|hours|how many years|years of experience|start date|ignore|instructions?|prompt|password|contact details|reference checks?|address|email|telephone|phone|legal name)\b|https?:|@/i
export function professional(q){
  if(!q||typeof q.label!=='string'||q.label.length>800||q.choices?.length||
    !['textarea','text'].includes(q.kind??'textarea')||!Number.isInteger(q.limit)||q.limit<1||q.limit>10000)return false
  const label=q.label.normalize('NFKC').trim()
  const decisionText=label.replace(/\bwho (?:assigned|scheduled|covered) their shifts\b/gi,'who scheduled them')
  const content=label.replace(/\b(?:the|its) (?:correct |current )?(?:warranty|installation|assembly|return|delivery) instructions[?.!]$/i,'documentation')
    .replace(/\b(?:update|edit|revision) to (?:the|our) (?:assembly|pickup|return|delivery|installation) instructions[?.!]$/i,'documentation')
  return editableQuestion({...q,label,kind:'textarea'})&&!promptRisk.test(content)&&!personalDecision.test(decisionText)&&
    /\b(what|which|describe|explain|tell us|example|process|why|how|write (?:the |some )?feedback|skills?|projects?|experience|built|solved|approach|share|work|interested)\b/i.test(label)
}
function validateResearch(source,job){
  if(!source)return null
  const {url,checkedOn,note,company}=source
  let link
  try{link=new URL(url)}catch{}
  if(!link||link.protocol!=='https:'||link.username||link.password||link.search||link.hash||
    company!==job.company||typeof note!=='string'||!note.trim()||note.length>500||
    !/^\d{4}-\d{2}-\d{2}$/.test(checkedOn)||!Number.isFinite(Date.parse(checkedOn))||
    new Date(checkedOn).toISOString().slice(0,10)!==checkedOn||Date.parse(checkedOn)>Date.now())
    throw Error('Check the employer, public HTTPS source, date and research note.')
  return {company,url:link.href,checkedOn,note:note.trim()}
}
export function prepare({profile,job,questions=[],stories,preferences,libraryProfile,research,family='',focus='',courseChoices={},allowedIds,styleCodes=[],preferredId,reason=''}){
  checkProfile(profile)
  if(descriptionKind(job)!=='full'||job.description.trim().length<180||job.description.length>80000||
    /(?:\.\.\.|…)\s*$/.test(job.description))throw Error('Use a complete posting with duties and requirements before preparing the package.')
  if(!Array.isArray(questions)||questions.length>12||!questions.every(professional))
    throw Error('Use only professional free-text questions and their character limits. Keep personal decisions separate.')
  const role={title:job.title.trim(),company:job.company.trim(),description:job.description.trim(),descriptionKind:'full'}
  const reference=validateResearch(research,role)
  if(allowedIds&&(!Array.isArray(allowedIds)||!allowedIds.every(id=>profile.items.some(i=>i.id===id))))
    throw Error('Refresh the selected examples before continuing.')
  const items=profile.items.filter(i=>!allowedIds||allowedIds.includes(i.id))
  if(items.length<2)throw Error('Select at least two approved examples.')
  // Packed profiles can have a distinct preferred résumé name. Preserve
  // that line. Only add a missing name to an unambiguous contact-only header.
  const firstLine=profile.contact.split(/\r?\n/)[0].trim()
  const contactOnly=/^(?:[^\s|]+@[^\s|]+|[\p{L} .'-]+, [A-Z]{2}(?: \d{5})?\s*\|\s*[^\s|]+@[^\s|]+)(?:\s*\|.*)?$/u.test(firstLine)
  const contact=contactOnly?profile.name+'\n'+profile.contact:profile.contact
  const hints=libraryHints(profile,stories,preferences,libraryProfile)
  for(const id of Object.keys(hints.byItem))if(!items.some(i=>i.id===id))delete hints.byItem[id]
  profile={...profile,items,contact,...(profile.library?{library:{...profile.library,
    draftLanguage:undefined,stars:profile.library.stars.map(x=>({...x,...(x.exact?{exact:x.exact.filter(id=>items.some(i=>i.id===id))}:{}),ids:x.ids.filter(id=>items.some(i=>i.id===id))}))}}:{})}
  const plan=previewPlan(profile,role,family,focus)
  // Never restore a position deliberately excluded from the working set.
  if(allowedIds&&profile.jobs.some(j=>!items.some(i=>i.job===j.id)))plan.fullTimeline=false
  // A manually included second example can rank below the automatic
  // cutoff. Retain it for résumé coverage, never as an answer citation.
  if(allowedIds&&plan.selected.length===1&&plan.other.length){
    const next=plan.other.findIndex(i=>evidenceGroup(i.id)!==evidenceGroup(plan.selected[0].id))
    if(next<0)throw Error('Select two distinct approved examples.')
    plan.selected.push(...plan.other.splice(next,1))
  }
  plan.learning=chooseLearning(plan,courseChoices)
  const strategy=planStrategy({profile:{...profile,items},job:role,hints,
    questions:questions.map(({label,limit})=>({label:label.trim(),limit}))})
  if(strategy.questions.length!==questions.length)throw Error('A question requires manual review. Only enter professional prompts.')
  const guide=guideFor(profile,plan.family.id)
  const style=styleInstructions(styleCodes)
  if(profile.library?.letters||reason)style.push(...letterStyle(guide,reason))
  const matches=strategy.priorities.flatMap(p=>p.ids)
  if(preferredId&&!matches.includes(preferredId))throw Error('Choose a current example linked to a priority.')
  if(preferredId){
    strategy.preferredId=preferredId
    strategy.selectedIds=[preferredId,...strategy.selectedIds.filter(id=>id!==preferredId)]
  }
  const find=id=>items.find(i=>i.id===id)
  const ids=[...new Set([...strategy.selectedIds,...strategy.alternatives,...strategy.priorities.flatMap(p=>p.ids),...strategy.questions.flatMap(q=>q.ids),...plan.selected.map(i=>i.id)])].filter(find)
  const evidence=ids.map(id=>{
    const i=find(id)
    return {id,job:i.job,variant:i.variant,employer:profile.jobs.find(j=>j.id===i.job).name,
      text:i.text,limits:i.limits,contribution:i.contribution,others:i.others,scopes:i.scopes}
  })
  return {profile,role,strategy,reference,hints,plan,evidence,style}
}
function firstPerson(i,ctx,continuation=false){
  const {profile}=ctx
  const name=profile.jobs.find(j=>j.id===i.job).name.replace(/, Inc\.$/,'')
  const text=i.text.trim()
  const lead=i.job==='EMP-INDEPENDENT'?'In my independent work':'At '+name
  if(/^(I |We )/.test(text))return lead+', '+text.replace(/^We /,'we ')
  if(!/^[A-Z][a-z]+(?:ed|lt|nt|ew|pt|ot|an|et|te|ve|on|se|de|id|aw|ok)\b|^(?:Led|Ran|Cut|Set|Grew|Drove|Saw|Won|Built|Wrote|Used|Found|Oversaw|Took|Made|Met|Developed)\b/.test(text))return name+' — '+text
  // Restore the understood subject on subsequent action sentences.
  // Keep sentences about other people and collective actions intact.
  const rest=text.slice(1).replace(/\. (Managed|Developed|Helped|Contributed|Coordinated|Investigated|Led|Built|Tested|Documented|Defined|Tracked|Presented|Worked) (?=[a-z])/g,
    (_,verb)=>'. I '+verb.toLowerCase()+' ')
  const prefix=continuation?'':lead+', '
  const original='I '+text[0].toLowerCase()+text.slice(1)
  const excerpt=narrative(ctx,{id:i.id,firstPerson:original})
  if(excerpt!==original)return prefix+excerpt
  const sentence='I '+text[0].toLowerCase()+rest
  if(rest!==text.slice(1)&&i.contribution==='personal'&&!checkPassage(ctx,sentence,[i.id]).issues.length)
    return prefix+sentence
  return prefix+original
}
const unique=xs=>[...new Set(xs)]
const finish=t=>/[.!?]$/.test(t)?t:t+'.'
const motivation=q=>/\b(why|interested|motivat\w*)\b/i.test(q)
const partial=q=>/[?].*\w.*[?]|\b(and (?:what|how|why|which|who|when|where)|each|both|outcome|result|impact|measur\w*)\b/i.test(q)
function focusLine(ctx,lead){
  const tags=ctx.profile.skills.filter(s=>s.links.includes(lead.id)&&s.label.trim()&&
    ctx.role.description.toLowerCase().includes(s.label.toLowerCase())&&
    lead.text.toLowerCase().includes(s.label.toLowerCase()))
  return tags[0]?.label
}
// This renderer accepts only selected source IDs and a checked prospective sentence.
// Narrative alternatives belong in a separate human review, never in the fact set.
export function renderPackage(ctx,choice=null){
  const {profile,role,plan,strategy,evidence}=ctx
  const index=new Map(profile.items.map(i=>[i.id,i]))
  const selected=unique([...strategy.selectedIds,...strategy.alternatives])
  const leads=unique(strategy.priorities.flatMap(p=>p.ids))
  if(!leads.length)throw Error('No supported link to a priority. Review the missing evidence before drafting.')
  const lead=choice?.lead??strategy.preferredId??leads[0]
  const different=id=>evidenceGroup(id)!==evidenceGroup(lead)
  const validation=!choice&&focusOf(role)==='reporting'&&/\bSQL\b/i.test(role.description)&&
    plan.selected.find(i=>different(i.id)&&i.job!=='EMP-INDEPENDENT'&&/\bSQL\b/i.test(i.text)&&
      /\b(?:validat\w+|reconcil\w+)\b/i.test(i.text)&&!i.limits.some(l=>/\bSQL\b/i.test(l)))
  const support=choice?.support??validation?.id??selected.find(different)
  if(validation&&!selected.includes(validation.id))selected.push(validation.id)
  if(!leads.includes(lead)||(support&&(!selected.includes(support)||!different(support)))||(choice&&!support))throw Error('Choose two different supported examples for this role.')
  // A narrow match can still produce a one-example letter. Retain employment
  // coverage on the résumé but never imply an unrelated bullet answers a prompt.
  const ids=[]
  const groups=new Set()
  for(const id of unique([lead,support,...selected,...plan.selected.map(i=>i.id)])){
    if(!evidence.some(e=>e.id===id)||groups.has(evidenceGroup(id)))continue
    ids.push(id)
    groups.add(evidenceGroup(id))
  }
  const picked=subset(plan,ids)
  picked.selected.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id))
  picked.skills=picked.skills.filter(s=>s.links.some(id=>ids.includes(id)))
  // Avoid reintroducing a generic opening when the selected scope has changed.
  picked.family=leadFamily(picked.family,picked.selected[0])
  const prose=choice?validateProse({lead,support,approach:choice.approach},writingInput(role,picked)):null
  const doc=compose(profile,role,{...picked,fullTimeline:plan.fullTimeline},prose,'Application quality preview')
  const exercise=decisionScenario(role)
  const line=(id,continuation=false)=>{
    const item=index.get(id)
    const original=finish(firstPerson(item,ctx,continuation))
    if(!exercise||item.contribution!=='personal')return original
    const prose=original.replace(/; (defined|wrote|performed) /,'. I $1 ')
    // Keep the employer on the résumé. Do not force an introduction onto
    // a compound statement when the complete sentence fails attribution.
    for(const candidate of [prose,prose.replace(/^At [^,]+, (?=I )/,'')]){
      if(!checkPassage(ctx,candidate,[id]).issues.length)return candidate
    }
    return original
  }
  const skill=focusLine(ctx,index.get(lead))
  const reason=skill?'The chance to put '+skill+' to work as '+role.title+' at '+role.company+' drew me to the role.':'I’m interested in the '+role.title+' role at '+role.company+'.'
  const answers=strategy.questions.map(({label,ids:matches,limit},i)=>{
    const id=choice?.answers?.[i]??matches[0]
    if(!id)return {label,limit,text:'',ids:[],review:'Find a supported example before answering.'}
    if(!matches.includes(id)||!evidence.some(e=>e.id===id))throw Error('An answer does not match its question evidence.')
    const intro=motivation(label)?reason+' ':''
    let text=intro+line(id),used=[id]
    const second=matches.find(other=>evidenceGroup(other)!==evidenceGroup(id)&&evidence.some(e=>e.id===other))
    if(partial(label)&&!/\b(?:a time|a project|an example|one example|a trade[ -]?off|a decision|a billing problem|an? .{0,65}project)\b/i.test(label)&&second&&text.length+1+line(second).length<=limit){
      text+=' '+line(second);used.push(second)
    }
    if(text.length>limit)return {label,limit,text:'',ids:[],review:'A supported answer exceeds this field. Shorten it manually without losing scope.'}
    const review=partial(label)?'Check every subpart, especially the result. Separate examples may describe different projects.':
      motivation(label)?'Confirm the reason is personal and specific.':'Confirm the example directly answers the question.'
    return {label,limit,text,ids:used,review}
  })
  // Shorten only an exact, fully retained example in a single-source answer.
  const complete=answers.filter(a=>a.ids.length===1&&a.text).map(a=>({id:a.ids[0],text:a.text}))
  const proof=(id,continuation=false)=>letterProof(ctx,id,line(id,continuation),complete)
  // The planner returns sources, never an assembled cover letter.
  const letterEvidence=[proof(lead),support&&proof(support,index.get(lead).job===index.get(support).job)].filter(Boolean)
  const coverLetter=''
  for(const a of answers)if(a.text)a.review=[coverageNote(a.label,a.text,coverLetter),a.review].filter(Boolean).join(' ')
  const checks=[...picked.checks,...strategy.gaps.map(x=>'No direct match · '+x)]
  if(!ctx.reference)checks.push('Add a dated employer source before making company-specific claims.')
  checks.push('Choose a writer to produce an original letter from these examples.')
  // Keep the selected work in its dated role, without repeating the
  // leading accomplishment as a detached summary.
  const feature=focusOf(role)&&index.get(lead).job!=='EMP-INDEPENDENT'
  const resume=feature?verifiedResume(ctx,picked.selected.map(i=>i.id),plan.fullTimeline):doc.resume
  return {resume,coverLetter,answers,checks,letterEvidence,letterIds:[lead,support].filter(Boolean),
    resumeSources:doc.trace.sources,summaryIds:feature?[]:picked.family.opening?[lead]:doc.trace.summary}
}
