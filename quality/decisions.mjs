// Ordering signals only. A decision in a job brief is never a past result.
const alternatives=/\b(?:instead of|rather than|chose|weighing|weighed|trade-?offs?|based on scope)\b/i
const uncertain=/\b(?:not|never|would|might|could|hypothetically|expected to|planned to)\b/i
const impact=/\b(?:recovered|reduced|prevented|restored|increased|improved|resolved|allowed|enabled|allowing|gave)\b/i
const billing=/\b(?:billing|invoices?|invoicing|payments?)\b/i
const pricing=/\b(?:pricing|repricing|prices?|quotes?|packaging)\b/i
const reports=/\b(?:reporting|reports?|dashboards?)\b/i
const commercial=/\b(?:bookings|sales|revenue|spending|budgets?)\b/i
const synthetic=/\b(?:synthetic|fictional|hypothetical)\b/i

export function businessFocus(role){
  const {title,description}=role
  if(/\bproduct (?:manager|owner)\b/i.test(title)&&billing.test(title)){
    if(/\bpayments?\b/i.test(description)&&/\b(?:collections|dunning|delinquency|deactivation)\b/i.test(description)&&
      /\b(?:service\w*|access)\b[^.!?\n]{0,60}\b(?:interrupt\w*|continu\w*|suspend\w*)\b|\b(?:interrupt\w*|suspend\w*)\b[^.!?\n]{0,40}\b(?:service\w*|access)\b/i.test(description))return 'continuity'
    if(pricing.test(description)&&/\b(?:trade[ -]?offs?|prioriti\w+|sequencing)\b/i.test(description))return 'pricing'
    if(/\bpayments?\b/i.test(description))return 'payments'
  }
  if(/\b(?:data analyst|bi analyst|business intelligence|reporting analyst)\b/i.test(title)&&
    reports.test(description)&&/\bSQL\b/i.test(description)&&/\brevenue\b/i.test(description)&&!/\bcampaigns?\b/i.test(description))return 'metrics'
}

export const topics={
  continuity:'Payment exceptions and service continuity',
  pricing:'Billing and pricing trade-offs',
  payments:'Billing reliability and payment exceptions',
  metrics:'Commercial reporting and data quality'
}

export function businessFit(focus,item){
  const t=item.text
  if(!focus||uncertain.test(t)||synthetic.test(t)||item.job==='EMP-INDEPENDENT')return 0
  if(focus==='continuity'){
    if(/\bpayments?\b/i.test(t)&&/\bexceptions?\b/i.test(t)&&/\bservices?\b[^.!?]{0,30}\bcontinu\w*\b/i.test(t)&&impact.test(t))return 14
    return Math.max(businessFit('pricing',item),businessFit('payments',item))
  }
  if(focus==='pricing'&&pricing.test(t)&&billing.test(t))return alternatives.test(t)?12:4
  if(focus==='payments'&&billing.test(t)){
    if(impact.test(t)&&/\b(?:discrepancies|exceptions?|errors?|rejected|duplicates?)\b/i.test(t))return /(?:\$\d|\d%)/.test(t)?12:10
    if(/\b(?:API|reconcil\w+|exceptions?|payments?)\b/i.test(t))return 5
  }
  if(focus==='metrics'&&reports.test(t)&&commercial.test(t)&&/\bSQL\b/i.test(t)&&
    !item.limits.some(l=>/\bSQL\b/i.test(l)))return impact.test(t)?11:6
  return 0
}

// This bonus only ranks candidates that passed the original topic, skill,
// ownership and qualification gates. Never attach another project's result.
export function decisionBonus(question,text){
  if(synthetic.test(text)||uncertain.test(text))return 0
  if(/\b(?:trade[ -]?offs?|weigh|choose|chose|decide|alternatives?)\b/i.test(question)&&alternatives.test(text))return 4
  if(/\b(?:outcomes?|results?|impact|what changed)\b/i.test(question)&&impact.test(text))
    return /\b(?:measur\w+|quantif\w+)\b/i.test(question)&&/(?:\$\d|\d%)/.test(text)?5:3
  return 0
}

// This flag controls claim separation in the answer editor only.
export function decisionScenario(role){
  const area=businessFocus(role),text=role.description
  return area==='continuity'||area==='metrics'&&/\bmarketing\b/i.test(text)&&/\bconversion\b/i.test(text)&&/\b(?:investment|spend|budget)\b/i.test(text)
}

export const metricQuestion=label=>/\b(?:metrics?|consistent view|shared view)\b/i.test(label)&&
  /\b(?:SQL|retention|churn|bookings|revenue)\b/i.test(label)
export const outcomeQuestion=label=>/\b(?:trade[ -]?offs?|weigh|decid\w*|decisions?|results?|outcomes?|impact|what changed|what happened|business problem|prioriti\w+|balanc\w+)\b/i.test(label)
