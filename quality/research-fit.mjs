// Topic signals only, never prose or candidate qualifications. A specific
// product mechanism can matter even when duties use different vocabulary.
const topics=[
  [/resources? director(?:y|ies)|resource sharing|referral networks?/i,/resource shares?|service category|share resources|recommended programs?|preferred language/i],
  [/warehous\w*|inventory|logistics/i,/barcode scanners?|inventory records?|warehouse operations/i],
  [/inspections?|permits?|violations?|compliance reviews?/i,/inspections?|permits?|violations?|re-?inspections?/i],
  [/sales|bookings|pipeline|opportunities|territor(?:y|ies)/i,/deal registration|sales cycle|referral fees?|recurring revenue|sales pipeline|reseller agreements?/i],
  [/payments?|cards?|transactions?|merchants?/i,/merchant|interchange|cards?|transactions?|spending limits?/i],
  [/healthcare|clinical|patient|study protocol|epidemiology/i,/EHR|clinical notes?|patient records?|medical records?|lab results?|cohorts?/i],
  [/accounts?|receivable|billing|invoices?/i,/billing periods?|outstanding balances?|invoice|unpaid balances?|credits?|billing cycles?/i],
  [/inventory|fulfillment|orders?|supply chain/i,/receipts?|shipments?|purchase orders?|backorders?|warehouse|fulfillment/i]
].map(pair=>pair.map(re=>new RegExp('\\b(?:'+re.source+')\\b','i')))
// Restrict terms pages to concrete purchase mechanics. A reference to
// fees in a dispute clause or a cancellation policy isn't sufficient.
export function purchaseDetail(area,note){
  if(/\b(?:arbitrat\w*|disputes?|legal|attorneys?|litigation|damages|liabilit\w*|court|penalt\w*)\b/i.test(note))return false
  if(area==='billing')return /\b(?:before|prior to|at)\b.{0,32}\b(?:purchas\w*|checkout|payment)\b/i.test(note)&&
    /\b(?:itemi[sz]ed|breakdown|separate)\b/i.test(note)&&/\b(?:invoices?|fees?|charges?)\b/i.test(note)
  return area==='commissions'&&/\b(?:exceeds?|overages?|above)\b/i.test(note)&&
    /\b(?:usage|allowance|quota)\b/i.test(note)&&/\b(?:charge[sd]?|billed|invoiced)\b/i.test(note)
}
export function researchFit(job,note){
  if(/(?:\b[A-Z][a-z]+ ){6,}/.test(note)||/\b(?:is the leading|industry.leading|read the full|find out more|learn how|explore our|customer stories|download (?:the|our)|testimonial|trusted by|will be linked|game.changer|fastest.growing|best.in.class|world.class|award.winning|success for all our|cutting.edge|industry.leader|click here|read more|sign up|book a|privacy policy|all rights reserved|learn more|request a|schedule a demo)\b/i.test(note))return -1
  // A recommendation about choosing tools does not establish a capability.
  if(/\b(?:most important factors|what to look for|best solutions|when (?:choosing|selecting|evaluating) (?:a|an|the)|you should look for)\b/i.test(note))return -1
  // Shared words like controls, automation and metrics can otherwise put
  // a product rollout ahead of the commercial terms relevant to a payout.
  if(/\b(?:sales commissions?|commissions? analyst|sales compensation|incentive compensation)\b/i.test(job.title)){
    if(/\b(?:commissions?|payouts?|quota credit|sales credit|incentive compensation|deal registration|referral fees?)\b/i.test(note))return 52
    if(purchaseDetail('commissions',note))return 38
    // Prefer a commercial condition to a public rate card. Neither is a
    // compensation plan. Keep the job description as the fallback.
    if(/\b(?:contract|agreement)\b/i.test(note)&&/\b(?:custom|term|annual|renewal|minimum|commitment|negotiated)\b/i.test(note))return 32
    if(/[$€£]\s*\d/.test(note))return -1
    if(/\b(?:billed|invoices?|pricing|billing (?:cycles?|periods?)|contract (?:terms?|value)|recurring revenue|subscription fees?)\b/i.test(note))return 26
    return -1
  }
  const subject=job.title+' '+job.description
  // Prefer the step the role owns to a later exception or a partner feature.
  if(/\b(?:pipeline|placements?)\b/i.test(subject)&&/\b(?:hiring|recruiting|staffing|relief shifts?)\b/i.test(subject)&&
    /\bconfirm\w* (?:their |your |mutual )?interest\b/i.test(note)&&
    /\b(?:connect|introduce|match)\b/i.test(note)&&/\b(?:if|when|before|until)\b/i.test(note))return 64
  if(/\bcheckout\b/i.test(subject)&&purchaseDetail('billing',note))return 68
  if(/\bbilling\b/i.test(subject)&&/\b(?:ERP|accounts receivable|revenue recognition)\b/i.test(subject)&&
    /\b(?:subscriptions?|customers?)\b/i.test(note)&&/\b(?:minimum|qualify|eligible|threshold)\b/i.test(note)&&
    /\binvoicing\b/i.test(note))return 62
  if(/\b(?:placements?|staffing|recruiting|relief shifts?)\b/i.test(subject)&&
    /\b(?:after|when|before|if|once|until)\b/i.test(note)&&/\bshifts?\b/i.test(note)&&/\b(?:hired|hire|work(?:ing)? together|start date|placement)\b/i.test(note))return 45
  if(/\b(?:rebill(?:s|ing)?|subscription billing|payment processors?)\b/i.test(subject)&&
    /\b(?:refund|refunded|charged|billed)\b/i.test(note)&&/\b(?:if|when|before|after)\b/i.test(note))return 42
  if(/\b(?:credentialing|payer enrollment|provider networks?)\b/i.test(subject)&&
    /\b(?:rosters?|provider data|payer enrollments?)\b/i.test(note)&&
    /\b(?:flags?|maps?|validates?|standardizes?|monitors?|submits?|tracks?)\b/i.test(note)){
    const consequence=/\b(?:disruptions?|denials?|errors?|gaps?|discrepancies|delays?)\b/i.test(note)
    return consequence?53:35
  }
  if(/\b(?:procurement|purchasing|procure.to.pay)\b/i.test(subject)&&
    /\b(?:purchase orders?|invoices?|supplier records?|requisitions?)\b/i.test(note)&&
    /\b(?:approvals?|matches|routes?|exceptions?|line items?|reconciles?|validates?)\b/i.test(note))return 42
  if(!topics.some(([work,detail])=>work.test(subject)&&detail.test(note)))return 0
  const mechanism=/\b(?:when|before|after|until|if|unless|only|per|each|automatically|third.party|lock(?:ed)?|registration|linked|paired|collects?|interchange|decline[sd]?|renewal|due date|reconciles?|matches|fees?|reassign|checklists?)\b/i.test(note)
  const conditional=/\b(?:when|if|before|unless|automatically|registration|linked|paired|third.party)\b/i.test(note)
  const consequence=/\b(?:exceeds?|decline[sd]?|block(?:ed)?|refunds?|linking|filter|reconcile|expires?|notified)\b/i.test(note)
  return 12+Number(consequence)*19+Number(mechanism)*15+Number(conditional)*9
}

// Only this closed set of topic names may leave the browser for page
// ordering. No job text, profile, location or URL slug is transmitted.
const areas=[
  ['payers',/\b(?:credentialing|payer enrollment|provider networks?)\b/i,/\/(?:provider-data-management|provider-enrollment|roster-management|credentialing|payer-enrollment)\/?$/],
  ['procurement',/\b(?:procurement|purchasing|procure.to.pay)\b/i,/\/(?:procurement|purchasing|procure-to-pay|finance|accounts-payable|invoice-automation|partner-solutions)\/?$/],
  ['commissions',/\b(?:sales commissions?|commissions? analyst|sales compensation|incentive compensation)\b/i,/\/(?:partners|commissions|deal-registration|resellers|channel-partners|partner-program|subscription-terms|terms)\/?$/],
  ['inspections',/\binspections?\b/i,/\/(?:inspections?|permits?|itm|prevention)\/?$/],
  ['travel',/\btravel insurance\b/i,/\/travel(?:-insurance)?\/?$/],
  ['sales',/\b(?:sales operations|sales reporting|revenue operations|sales pipeline)\b/i,/\/(?:partners|sales)\//],
  ['payments',/\b(?:merchant|virtual cards?|payment processing)\b/i,/cards?\/?$|\/payments\//],
  ['clinical',/\b(?:clinical research|ehr|epidemiology)\b/i,/\/(?:data|research|clinical-trials|outcomes-research)\/?$/],
  ['logistics',/\b(?:freight|warehouse|logistics)\b/i,/\/(?:supply-chain|logistics|shipping)\/?$/],
  ['billing',/\b(?:invoicing|accounts receivable|billing operations|subscription rebills?|rebill(?:s|ing)?|payment processors?)\b/i,/\/(?:pricing|billing|invoicing|refunds?-policy|subscription-terms|terms)\/?$/]
]
export const researchArea=job=>areas.find(([,re])=>re.test(job.title))?.[0]||
  areas.find(([,re])=>re.test(job.title+' '+job.description))?.[0]
export const validArea=area=>areas.some(([name])=>name===area)
export const areaPath=(area,path)=>!!areas.find(([name])=>name===area)?.[2].test(path)

// A published feature mentioned by name in a posting is stronger evidence
// than broad mission copy. Reward an observable action on that feature.
export function pageFit(job,url,note){
  const path=new URL(url).pathname.split('/').filter(Boolean)
  const feature=path.at(-1)?.replaceAll('-',' ')||''
  const named=feature.length>5&&!/^(?:company|partners|product|features|platform|solutions|about|industries|careers|pricing)/.test(feature)&&
    (job.title+' '+job.description).toLowerCase().includes(feature)
  if(!named)return 0
  const action=/\b(?:can|when|before|after|by|automatically|directly|using|based on|each|filter|send|receive|compare)\b/i.test(note)
  return 15+Number(action)*12
}
