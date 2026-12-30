// The local résumé writer can reuse individual applicant-supplied sentences.
// No employer identifiers, complete résumés, executable patterns or account
// writes. The optional wording is always proposed and never a factual source.
import {needs} from './independent-work.mjs'
import {chronology,datedTitle,scopedBullet} from './timeline.mjs'
import {internalAudience} from './finish.mjs'
import {metricChecks} from './metric-judgment.mjs'
import {proposedTitle,evidenceTitle} from './recruiter.mjs'
import {responsibilities} from './application-story.mjs'
import {descriptionKind} from '../posting.mjs'

const current='EMP-INDEPENDENT'
const plans=new WeakMap()
const requireValid=ok=>{if(!ok)throw Error('Recheck the draft wording and its career sources.')}
const unique=a=>[...new Set(a)]
const line=(s,n)=>typeof s==='string'&&s.length<=n&&s.trim()===s&&s.length>0&&
 !/[\x00-\x1f\u2028\u2029•|@]|https?:|system prompt|ignore (all|previous)/i.test(s)
const source=(p,rows)=>JSON.stringify([p.name,p.jobs,p.items,p.skills,p.library?.independent,rows])
// A change detector, not an approval or an authentication token.
export async function optionStamp(p,rows){
 const data=new TextEncoder().encode(source(p,rows))
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('')
}
const types=['lead','support','scope','detail','experience','skill']
export function checkOptions(profile){
 const options=profile.library?.draftLanguage
 if(options===undefined)return
 requireValid(options?.schema===1&&options.owner===profile.name&&profile.library.owner===profile.name&&
   /^[0-9a-f]{64}$/.test(options.stamp)&&Array.isArray(options.rows)&&options.rows.length>0&&options.rows.length<=250)
 for(const r of options.rows){
   requireValid(types.includes(r?.type)&&line(r.slot,50)&&Array.isArray(r.when)&&r.when.length&&r.when.length<=10&&
     r.when.every(k=>line(k,40))&&Array.isArray(r.ids)&&r.ids.length>0&&r.ids.length<=6&&unique(r.ids).length===r.ids.length)
   const skill=r.type==='skill',rank=skill||r.type==='experience'
   if(rank)requireValid(r.ids.length===1&&!r.text)
   else requireValid(line(r.text,320))
   if(r.type==='lead')requireValid(line(r.heading,75)&&line(r.scope,50))
   if(!rank&&r.type!=='scope')requireValid(line(r.scope,50))
   for(const id of r.ids){
     const item=(skill?profile.skills:profile.items).find(i=>i.id===id)
     requireValid(item&&(skill||((item.job===current)===['detail','scope'].includes(r.type))))
   }
 }
 return options
}

const stamp=(profile,job,plan)=>JSON.stringify([source(profile,profile.library.draftLanguage.rows),
 profile.library.draftLanguage.stamp,job.company,job.title,job.description,job.descriptionKind,plan.selected,plan.skills,plan.family])
const duties=job=>new Set(needs({...job,description:responsibilities(job)}).map(t=>t.name))
const ready=(set,r)=>r.when.every(t=>set.has(t))
// Additional private wording can opt into a specific kind of work. Require
// both a role signal and supporting responsibilities. No employer lookup.
const focuses=[
 ['implementation',/\bimplementation (?:project )?(?:manager|lead|consultant|specialist)\b|\bproject manager\b/i,/project scope|implementation|integration|cutover|onboarding|project status/i,
   'Workflow Design & Testing',/workflows?|requirements/i,/testing|tests|acceptance criteria/i],
 ['onboarding',/\bonboarding\b|forward deployed/i,/configure|implementation|workflows?|integrations?/i,
   'Workflow Automation',/workflows?/i,/automation/i],
 ['product planning',/\bproduct (manager|owner)\b/i,/roadmap|prioriti[sz]|backlog|product requirements/i,
   'Planning & Prioritization',/requirements/i,/prioriti[sz]/i],
 ['claims analysis',/\bclaims?\b/i,/claims? (data|analysis)|overpayments?|recovery/i,
   'Data Quality & Reporting',/reconciliation/i,/reporting|reports/i],
 ['health reporting',/healthcare data analyst|client (reporting|analytics)/i,/claims|healthcare|clinical|health plan/i,
   'Reporting & Data Quality',/reports|reporting/i,/reconciliation/i],
 ['impact analysis',/impact (analytics|analyst)|evaluation analyst/i,/measure|metrics|experiment/i,
   'Analytics & Forecasting',/analytics/i,/forecast/i],
 ['revenue systems',/\b(revenue operations|revops)\b/i,/data quality|data integrity|quote.to.cash/i,
   'Sales Analytics',/sales/i,/pipeline/i]
]
function focusedRows(job,signals,rows){
 const desc=responsibilities(job).split('\n').slice(1).join('\n')
 const hits=focuses.filter(([key,title,need])=>rows.some(r=>r.type==='lead'&&r.when.includes(key))&&
   title.test(job.title)&&need.test(desc))
 if(hits.length>1)return {}
 const focus=hits[0]
 if(!focus)return {relevant:rows.filter(r=>ready(signals,r))}
 const [key]=focus
 signals.add(key)
 // Compensation, expense benefits and clinical anecdotes in boilerplate
 // must not select a financial or healthcare project.
 for(const [tag,pattern] of [
    ['health implementation',/health systems?|healthcare operations|hospital implementation/i],
    ['payment analysis',/fee.for.service|claims? payments?|reimbursement (rates?|analysis)|value.based care/i],
    ['transport operations',/logistics|transportation|supply chain/i],
    ['AI review',/audit(?:ing)? AI outputs|validat(?:ing|e) AI|AI quality/i],
    ['quote to cash',/quote.to.cash|usage.based billing/i],
    ['clinical reporting',/clinical outcomes|clinical reporting/i]
 ])if(pattern.test(desc))signals.add(tag)
 const relevant=rows.filter(r=>ready(signals,r)&&
    (!['lead','scope'].includes(r.type)||r.when.includes(key)))
 return {focus,relevant}
}
function displayTitle(currentJob,job,items,focus){
 if(!focus)return proposedTitle(currentJob,job,items)
 const [,,,label,first,second]=focus
 return evidenceTitle(currentJob,items,label,first,second)
}
function choose(rows,type){
 const entries=rows.filter(r=>r.type===type)
 return entries.filter(r=>!entries.some(t=>t.slot===r.slot&&t.when.length>r.when.length))
   .filter((r,i,all)=>all.findIndex(t=>t.slot===r.slot)===i)
}
function relevantWork(profile,plan,rows,proof,group){
 const pool=[...plan.selected,...plan.other]
 const chosen=[],seen=new Set()
 for(const job of profile.jobs.filter(j=>j.id!==current)){
   const candidates=pool.filter(i=>i.job===job.id)
   const ranked=choose(rows,'experience').map(r=>candidates.find(i=>i.id===r.ids[0])).filter(Boolean)
   const required=candidates.filter(i=>proof.includes(i.id))
   const max=Math.min(4,Math.max(required.length,ranked.length,plan.selected.filter(i=>i.job===job.id).length,1))
   const preferred=unique([...ranked,...required,...plan.selected.filter(i=>i.job===job.id),...candidates])
   const kept=[]
   for(const item of preferred){
     if(seen.has(group(item.id))||item.limits.some(t=>/internal.customer/i.test(t))&&!internalAudience(item))continue
     if(!required.includes(item)&&kept.length+required.filter(i=>!kept.includes(i)).length>=max)continue
     if(kept.length>=max)break
     kept.push(item)
     seen.add(group(item.id))
   }
   if(!kept.length)return []
   chosen.push(...kept)
 }
 return chosen
}

// Only automatic résumé plans take this path. The screen shows the actual
// source selection before generation. Manual source choices supersede it.
export function selectOptions(p,job,plan,group){
 const pack=checkOptions(p)
 if(!pack||!plan.fullTimeline||p.foundationChoice||descriptionKind(job)!=='full'||!chronology(p.jobs))return plan
 const signals=duties(job)
 const {focus,relevant}=focusedRows(job,signals,pack.rows)
 if(!relevant)return plan
 const leads=relevant.filter(r=>r.type==='lead'),scopes=relevant.filter(r=>r.type==='scope')
 if(leads.length!==1||scopes.length!==1)return plan
 const lead=leads[0],scope=scopes[0]
 // A combined posting can match secondary details in another discipline.
 // Limit optional details to the scope that supplied this opening.
 const related=relevant.filter(r=>!r.scope||r.scope===scope.slot)
 if(lead.scope!==scope.slot)return plan
 const opening=[lead,...choose(related,'support').slice(0,2)]
 const summary=opening.map(r=>r.text).join(' ')
 const proof=unique(opening.flatMap(r=>r.ids))
 const work=relevantWork(p,plan,related,proof,group)
 if(summary.length>540||opening.length<2||!proof.every(id=>work.some(i=>i.id===id)))return plan
 const bullets=[scope,...choose(related,'detail').slice(0,5)]
 if(bullets.length<3||unique(bullets.map(r=>r.text)).length!==bullets.length||!/AI-assisted development/i.test(scope.text))return plan
 const pool=[...plan.selected,...plan.other]
 const ids=unique(bullets.flatMap(r=>r.ids))
 const items=ids.map(id=>pool.find(i=>i.id===id&&i.job===current))
 if(items.some(i=>!i||i.limits.some(s=>/internal.customer/i.test(s))))return plan
 for(const b of bullets){
   const simulated=items.some(i=>b.ids.includes(i.id)&&/synthetic|simulated/i.test([i.text,...i.limits].join(' ')))
   if(simulated&&b.designOnly!==true&&!/synthetic|simulated/i.test(b.text))return plan
   // A description of the design alone can omit the data qualifier.
   if(simulated&&/\d+%|actual customers|in production|client results/i.test(b.text)&&!/synthetic|simulated/i.test(b.text))return plan
 }
 const selected=[...items,...work]
 if(unique(selected.map(i=>group(i.id))).length!==selected.length)return plan
 const title=displayTitle(p.jobs.find(j=>j.id===current),job,items,focus)
 if(!title)return plan
 const skills=unique([...choose(related,'skill').map(row=>row.ids[0]),...plan.skills.map(s=>s.id)])
   .map(id=>p.skills.find(s=>s.id===id)).filter(s=>s&&s.basis!=='portfolio'&&s.links.some(id=>work.some(i=>i.id===id))).slice(0,7)
 if(skills.length<3)return plan
 const metric=(text,section)=>({text,section,editable:true})
 if(metricChecks([metric(summary,'summary'),...work.map(x=>metric(x.text,'experience')),...bullets.map(b=>metric(b.text,'project'))]).length)return plan
 const learning=plan.learning&&{...plan.learning,projects:plan.learning.projects.map(c=>({...c,selected:false})),
   subjects:plan.learning.subjects.map(c=>({...c,selected:false}))}
 const next={...plan,selected,skills,learning,other:pool.filter(i=>!selected.includes(i)),references:{...plan.references,mode:'reference'}}
 plans.set(selected,{stamp:stamp(p,job,next),title,summary,proof,heading:lead.heading,bullets})
 return next
}

export const hasOptions=plan=>plans.has(plan?.selected)
export async function composeOptions(p,job,plan,compose,signal){
 const pick=plans.get(plan.selected)
 if(!pick||!plan.fullTimeline)return
 const pack=checkOptions(p)
 requireValid(pack&&await optionStamp(p,pack.rows)===pack.stamp&&stamp(p,job,plan)===pick.stamp)
 signal?.throwIfAborted()
 const {title,summary,proof,heading,bullets}=pick
 const copy={...p,jobs:p.jobs.map(j=>j.id===current?{...j,title}:j)}
 const rows=bullets.map(r=>({text:r.text,ids:[...r.ids],slot:r.slot}))
 const draft=compose(copy,job,{...plan,family:{...plan.family,name:heading,opening:summary}},null,'Local editorial preview',null,null,rows)
 for(const item of plan.selected.filter(internalAudience)){
   const phrase='• '+scopedBullet(item)
   const line=item.text.replace(/^Developed and tested customer-facing (.+? features) in /,'Developed and tested $1 for internal customers in ')
   requireValid(line.includes(' for internal customers in ')&&draft.resume.split(phrase).length===2)
   draft.resume=draft.resume.replace(phrase,()=>'• '+line)
 }
 requireValid(draft.resume.includes(datedTitle(copy.jobs.find(j=>j.id===current))))
 delete draft.trace.independentProposals
 Object.assign(draft.trace,{method:'Automatic résumé draft',summary:proof,proposedTitle:title,
   independentWork:{rows:rows.map((r,i)=>({ids:r.ids,id:r.ids[0],mode:'proposed',why:bullets[i].when,reference:r.ids.join(', ')})),withheld:[]}})
 draft.trace.checks.unshift('Review the proposed functional title and wording. Your saved title and source records are unchanged.')
 return draft
}
