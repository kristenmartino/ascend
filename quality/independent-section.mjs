import {workSignals} from './project-bullets.mjs'
import {readEvidence,profileRecords} from './career-evidence.mjs'
import {pickWork} from './independent-work.mjs'
import {draftDetail} from './bullet-writer.mjs'
import {chronology} from './timeline.mjs'

const current='EMP-INDEPENDENT'
const sections=new WeakMap()
const key=(profile,job,plan)=>JSON.stringify([profile.name,profile.version,profile.jobs,profile.library?.independent,
  profile.items.filter(i=>i.job===current),job.company,job.title,job.description,plan.selected])
function lookup(profile,job,plan){
  const section=plan.fullTimeline&&sections.get(plan.selected)
  if(section&&section.stamp!==key(profile,job,plan))throw Error('The role or evidence changed. Refresh the selection.')
  return section
}

export function selectSection(profile,job,plan,token,group){
  if((!token&&!profile.library?.independent)||!plan.fullTimeline||!chronology(profile.jobs)||!profile.jobs.some(j=>j.id===current&&j.end===null))return plan
  const records=token?readEvidence(profile,token):profileRecords(profile)
  const choices=pickWork(records,job,group,workSignals(job))
  const ready=choices.filter(c=>c.variant)
  if(!ready.length||choices.length<2)return plan
  if(choices.some(c=>c.record.item.limits.some(x=>/internal.customer/i.test(x))))return plan
  const pool=[...plan.selected,...plan.other]
  const selected=ready.map(c=>pool.find(i=>i.job===current&&i.id===c.record.item.id))
  if(selected.some(i=>!i||i.limits.some(l=>/internal.customer/i.test(l))))return plan
  // Preserve all non-project priorities and skills. Only source IDs enter
  // the plan. Extra capability rows are admitted after a separate review.
  const first=plan.selected.findIndex(i=>i.job===current)
  const prior=plan.selected.filter(i=>i.job!==current)
  prior.splice(first<0?prior.length:first,0,...selected)
  const next={...plan,selected:prior,other:pool.filter(i=>!prior.includes(i))}
  const rows=choices.map(c=>c.variant?{id:c.record.item.id,variant:c.variant.id,
    text:c.variant.text,reference:c.variant.ref,why:c.why,mode:'verbatim'}:null)
  sections.set(next.selected,{stamp:key(profile,job,next),choices,rows,withheld:[]})
  return next
}

export async function writeSection(profile,job,plan,run,review,signal){
  const section=lookup(profile,job,plan)
  if(!section||!run)return plan
  const rows=section.rows.slice(),withheld=[]
  const selected=plan.selected.slice(),other=plan.other.slice()
  for(const [i,choice] of section.choices.entries()){
    const c=choice.rewrite||choice
    if(!c.fact)continue
    signal?.throwIfAborted()
    let text
    const prev=rows[i-1]
    const scoped=prev?.id===c.record.item.id&&/synthetic/i.test(prev.text)&&
      (/\.sql\b/.test(c.fact.ref)||/metric registry/.test(c.fact.text))?prev.text:undefined
    try{text=await draftDetail({...c,scoped},run,review)}catch{signal?.throwIfAborted()}
    signal?.throwIfAborted()
    if(!text||rows.some(r=>r?.text===text)){
      withheld.push(c.fact.ref)
      continue
    }
    const id=c.record.item.id
    if(!selected.some(item=>item.id===id)){
      const index=other.findIndex(item=>item.id===id&&item.job===current)
      if(index<0)throw Error('Check the selected Career Library example.')
      selected.push(...other.splice(index,1))
    }
    rows[i]={id,text,mode:choice.rewrite?'rewritten':'written',why:c.why,reference:c.fact.ref,
      variant:choice.variant?.id||c.record.item.variant}
  }
  lookup(profile,job,plan)
  const next={...plan,selected,other}
  sections.set(selected,{...section,stamp:key(profile,job,next),rows,withheld})
  return next
}
export function independentSection(profile,job,plan){
  const s=lookup(profile,job,plan)
  if(!s)return null
  const rows=structuredClone(s.rows.filter(Boolean))
  // Never copy local source paths into a saved application.
  if(profile.library?.independent){
    for(const r of rows)if(r.mode!=='verbatim'&&r.mode!=='approved'&&!r.audited){
      const facts=profile.library.independent.rows.find(x=>x.id===r.id)?.facts||[]
      r.reference=r.id+' / '+(1+facts.findIndex(f=>f.ref===r.reference))
    }
  }
  return {rows,withheld:s.withheld.map((_,i)=>i+1)}
}


// Bind a checked selection to this plan only. Preserve employment order,
// keep all source IDs and never transport the operator's notes or file paths.
export function withApprovedWork(profile,job,plan,bullets){
  const ids=[...new Set(bullets.flatMap(b=>b.ids))]
  const pool=[...plan.selected,...plan.other]
  const items=ids.map(id=>pool.find(i=>i.job===current&&i.id===id))
  if(!plan.fullTimeline||!chronology(profile.jobs)||!profile.jobs.some(j=>j.id===current&&j.end===null)||
    !ids.length||ids.length>4||items.some(i=>!i||i.limits.some(t=>/internal.customer/i.test(t)))||
    bullets.some(b=>!b.ids.length||!b.text.trim()||/[\r\n•]/.test(b.text)))throw Error('Recheck approved independent work.')
  const rows=bullets.map(({text,ids})=>({id:ids[0],ids:[...ids],mode:'approved',text}))
  const selected=[...plan.selected.filter(i=>i.job!==current),...items]
  const next={...plan,selected,other:plan.other.filter(i=>i.job!==current)}
  sections.set(selected,{stamp:key(profile,job,next),choices:[],rows,withheld:[]})
  return next
}

// Use the same wording and restrictions during generation and independent
// review. A combined bullet inherits the limits of all its source records.
export function writingEvidence(profile,job,plan,records){
  const rows=lookup(profile,job,plan)?.rows.filter(r=>r?.mode==='approved')
  if(!rows?.length)return records
  return records.map(record=>{
    const lines=rows.filter(r=>r.id===record.id)
    if(!lines.length)return record
    const linked=records.filter(e=>lines.some(r=>r.ids.includes(e.id)))
    return {...record,text:lines.map(r=>r.text).join(' '),
      limits:[...new Set(linked.flatMap(e=>e.limits))],scopes:[...new Set(linked.flatMap(e=>e.scopes||[]))]}
  })
}

// Hosted coordination chooses its own evidence IDs. Only substitute a verified
// version of the same record. Never add an unreviewed ID or pass private notes.
export function coordinatedSelection(profile,job,plan,selected,bullets=undefined){
  const next={...plan,selected}
  if(bullets){
    if(lookup(profile,job,plan)?.rows.some(r=>r?.mode==='approved'))throw Error('Keep approved wording.')
    const records=profileRecords(profile)
    const rows=bullets.map(({ids:[id],text})=>{
      const item=selected.find(i=>i.job===current&&i.id===id)
      const record=records.find(r=>r.item.id===id)
      if(!item)throw Error('Refresh the project evidence.')
      const exact=record?.approved.find(v=>v.text===text)
      const verbatim=exact||text===item.text
      return {id,text,mode:verbatim?'verbatim':'rewritten',variant:exact?.id||item.variant,
        audited:true,reference:id,why:['Independent work reviewed against the cited record']}
    })
    sections.set(selected,{stamp:key(profile,job,next),rows,choices:[],withheld:[]})
    return next
  }
  const s=lookup(profile,job,plan)
  if(!s)return next
  if(s.rows.some(r=>r?.mode==='approved')){
    next.selected=[...selected.filter(i=>i.job!==current),...plan.selected.filter(i=>i.job===current)]
    sections.set(next.selected,{...s,stamp:key(profile,job,next)})
    return next
  }
  const work=selected.filter(i=>i.job===current)
  if(!work.length)return next
  const rows=work.map(i=>s.rows.find(r=>r?.mode==='verbatim'&&r.id===i.id))
  if(rows.some(r=>!r))return next
  sections.set(selected,{stamp:key(profile,job,next),rows,choices:[],withheld:[]})
  return next
}
