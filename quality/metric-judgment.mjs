// Editorial only. Use wording supplied by the applicant. Never infer spend,
// convert estimates to savings, or change a verified passage in place.
export const metricGuide='For résumés, keep a number only if it clarifies scope, a decision or a meaningful result for this role. Keep a result with the work that explains it. In the opening, describe the decision or action instead of repeating any figure from the selected examples. Prefer one well-scoped outcome. Drop incidental counts, small benchmark deltas and redundant projections. Keep the unit, attribution and any material baseline or estimate label. If a percentage would mislead alone, keep the context or omit the claim.'
export const metricReview='Check the summary and every employer and project. Flag repeated results, unscoped percentages and sample sizes used as impact. Prefer the decision over a secondary projection unless the projection itself matters to the job.'

const unit=/\b(?:per|each)\s+(?:model\s+|api\s+|name-matching\s+)?(?:call|request|query|lookup|transaction|record|run|unit|order|operation|invoice|token|article|ticket|task)s?\b|\bunit cost\b/i
const estimate=/\b(?:estimat\w*|projected|projection|modelled|modeled|anticipated|hypothetical|potential)\b/i
const spend=/\b(?:costs?|savings?|expenses?|spend(?:ing)?|bill(?:s|ing)?|budget)\b/i
const period=/\b(?:month(?:ly)?|year(?:ly)?|annual(?:ly|ized)?|quarter(?:ly)?)\b/i
const amount=/[$€£]\s*\d|\d(?:\.\d+)?\s*%|\b\d[\d,.]*\s*(?:dollars|euros|pounds|USD)\b/i
const benchmark=/\b(?:precision|accuracy|recall|f1 score|benchmark(?:ed)?|model.graded)\b/i
const sample=/\b\d[\d,]*\s+(?:test\s+)?(?:cases|articles|examples|records|images|observations|samples|documents)\b/i
const decision=/\b(?:approved|released|rejected|chose|selected|prevented|avoided|enabled|met|exceeded|blocked|threshold|target)\b/i
const delta=/\d+(?:\.\d+)?\s*%\s*(?:to|→|[-–])\s*\d+(?:\.\d+)?\s*%|\d+(?:\.\d+)?\s*(?:pp|percentage points?)\b/i
const generic=/\b(?:improved|increased|boosted|reduced|cut|saved|decreased|grew)\s+(?:(?:overall|total)\s+)?(?:efficiency|performance|productivity|results?|costs?|spending|savings)?\s*(?:by\s+)?(?:about\s+|approximately\s+)?\d+(?:\.\d+)?\s*%/i

function resultKeys(text){
  // Distinguish the same number on unrelated results. Never echo excerpt text.
  const keys=[]
  for(const s of text.split(/[.!?]\s+|(?:,\s*|\s+and\s+)(?=(?:increased|recovered|cut|saved|reduced|grew|lowered|decreased)\b)/i)){
    const topic=[/recover\w*/i,/catalog|product mix/i,/rejected (?:billing )?records/i,/cost|spending/i,/booking/i,/revenue/i].findIndex(re=>re.test(s))
    if(topic<0)continue
    const values=s.toLowerCase().replace(/\b(?:more than |over )?half\b/g,'50%').replace(/\bmillion\b/g,'m')
    for(const [v] of values.matchAll(/[$€£]\s*\d[\d,.]*(?:\s*[kmb]\b)?|\d+(?:\.\d+)?\s*%/gi))
      keys.push(topic+' '+v.replace(/[\s,]/g,'').replace(/\.$/,''))
  }
  return keys
}

const repeatedResult='A result appears in both the opening and the work history. Keep it with the action that explains it and use the opening for another strength.'

export function metricChecks(rows){
  const relevant=rows.filter(r=>r.editable&&['summary','experience','project','other'].includes(r.section))
  const summary=new Set(relevant.filter(r=>r.section==='summary').flatMap(r=>resultKeys(r.text)))
  const notes=new Set()
  let previous
  for(const row of relevant){
    const t=row.text
    const same=previous&&row.employer===previous.employer&&row.section===previous.section
    const prior=same?previous.text:''
    previous=row
    if(row.section!=='summary'&&resultKeys(t).some(key=>summary.has(key)))
      notes.add(repeatedResult)
    if(!amount.test(t)&&!sample.test(t)&&!delta.test(t))continue
    if(period.test(t)&&spend.test(t)&&amount.test(t)&&(unit.test(t)||unit.test(prior)&&spend.test(prior))){
      if(estimate.test(t))
        notes.add('The per-unit result and a periodic projection compete for attention. Lead with the unit and decision. Drop the projection unless it establishes relevant scale or prevents a misleading claim.')
      else
        notes.add('Separate the per-unit change from the total bill. Check whether the total was measured or estimated before using both.')
    }
    if(benchmark.test(t)&&(sample.test(t)||delta.test(t))&&!decision.test(t))
      notes.add('Show the decision the test informed. A sample count or precision change alone does not establish impact.')
    if(generic.test(t)&&!unit.test(t)&&!/\b(?:from|compared with|relative to|baseline|versus)\b/i.test(t))
      notes.add('Identify what changed and what the percentage measures. If the comparison cannot be supported, describe the decision without a figure.')
  }
  return [...notes]
}

// The existing revision receives one fixed suggestion at most. Only the
// selected examples can establish repetition. Never return source content.
export function summaryMetricNote(first,brief){
  if(!Array.isArray(first?.summary)||!Array.isArray(first.ids)||!Array.isArray(brief?.evidence))return
  const opening=first.summary.map(s=>s?.text).filter(t=>typeof t==='string').join(' ')
  if(!amount.test(opening)&&!sample.test(opening)&&!delta.test(opening)&&!/\bhalf\b/i.test(opening))return
  const related=brief.evidence.filter(e=>first.ids.includes(e.id)&&typeof e.text==='string')
  const [note]=metricChecks([{text:opening,editable:true,section:'summary'}])
  if(note)return note
  const keys=new Set(resultKeys(opening))
  if(related.some(e=>resultKeys(e.text).some(key=>keys.has(key))))return repeatedResult
}

// Remove only a separable result in a generated summary. The same cited
// employment record must already carry that result in the selected history.
// Anything less clear stays intact for recruiter review.
const outcome=/^((?:Led|Managed|Coordinated|Designed|Built|Developed|Implemented|Directed|Oversaw|Created) [^.!?;,]+?) (?:that|which) ((?:recovered|reduced|cut|saved|increased|lowered) [^.!?;]+)\.$/
// No trailing conditions, second clause, dates, or scope changes.
const standalone=/^(?:recovered|reduced|cut|saved|increased|lowered) (?:(?:the )?(?:rejected (?:billing )?records|catalog|product catalog|costs?|spending|revenue|bookings) by )?(?:(?:approximately|about|at least|more than|over) )?(?:[$€£]\s*\d+(?:,\d{3})*(?:\s*(?:[KMB]|million))?|\d+%|half)$/i
export function trimRepeatedOutcome(result,request){
  let changed=false
  const summary=result.summary.map(part=>{
    if(part.ids.length!==1||!result.ids.includes(part.ids[0]))return part
    const source=request.evidence.find(e=>e.id===part.ids[0])
    if(!source||source.independent)return part
    const match=outcome.exec(part.text)
    if(!match||match[1].split(/\s+/).length<6||amount.test(match[1]))return part
    const claim=match[2].replace(/, (?:a result |as )?(?:verified|validated|confirmed) by [A-Z][a-z]+(?: [A-Z][a-z]+)?$/,'')
    if(!standalone.test(claim))return part
    const keys=resultKeys(claim)
    const rendered=result.experience?.find(b=>b.ids[0]===source.id)?.text??source.text
    if(keys.length!==1||!resultKeys(source.text).includes(keys[0])||!resultKeys(rendered).includes(keys[0]))return part
    changed=true
    return {...part,text:match[1]+'.'}
  })
  return changed?{...result,summary}:result
}
