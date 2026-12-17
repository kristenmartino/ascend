// Local review only. Never use the posting, a prior suggestion, or a different
// employer's bullet as proof. A profile match must support the whole revision.
const normalize=text=>String(text??'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
const sentence=text=>normalize(text).replace(/^[•▪◦*-]\s*/,'').replace(/[.!]$/,'')
const quantity=/(?:[$£€]\s*)?\d+(?:,\d{3})*(?:\.\d+)?(?:\s*(?:%|percent\b|[kmbx]\b|million\b|billion\b|thousand\b))?\+?|\b(?:doubled|tripled|halved|twice|half|percent|fold)\b/gi
const technology=/\b(?:power bi|power query|salesforce(?: cpq)?|tableau|python|sql|excel|looker|dbt|snowflake|aws|azure|gcp|jira|netsuite|databricks|spark|pandas|java(?:script)?|react|stripe|figma|sap|kubernetes|docker|alteryx|github|chatgpt|claude|copilot|oracle|mongodb|rust|scala|airflow|qlik|r studio|bigquery|hadoop|mysql|postgresql|kafka|redis)\b/gi
const credential=/\b(?:certifi(?:ed|cates?|cations?)|licensed|degrees?|bachelor['’]?s?|master['’]?s?|doctorate|ph\.?d|mba|pmp|pspo|cpa|scrum master|six sigma|accredited)\b/gi
const ownership=/\b(?:led|managed|owned|directed|spearheaded|oversaw|headed|founded|solely|independently)\b/gi
const measure=/\b(?:costs?|revenue|sales|errors?|defects?|savings|profits?|margin|churn|retention|accuracy|latency|time|hours?|days?|weeks?|months?|years?|customers?|users?|accounts?|transactions?|invoices?|people|employees|reports?|projects?)\b/gi
const names=/\b(?:[A-Z]{2,}[A-Za-z0-9]*|[A-Z][a-z]+[A-Z]\w*|(?<=\w )[A-Z][a-z]+)\b/g
const employer=/\b(?:at|employed by|worked for|joined|hired by|working for)\s+([A-Z][\w&.-]*)/g
const words=text=>' '+normalize(text).replace(/[^\p{L}\p{N}+#]+/gu,' ')+' '
function supported(part,draft,job,profile){
  const name=text=>normalize(text?.split('\n')[0])
  if(!part.employer||!name(job?.resume)||name(job.resume)!==name(profile?.contact))return false
  return !!profile?.items?.some(item=>{
    if(item.limits?.length||sentence(item.text)!==sentence(draft))return false
    const org=profile.jobs?.find(j=>j.id===item.job)?.name
    return !!org&&normalize(org)===normalize(part.employer)
  })
}

export function claimIssue(part,draft,job,profile){
  if(!draft||!part?.text)return ''
  const before=words(part.text),issues=new Set()
  const seen=new Set()
  const amounts=new Set((part.text.match(quantity)||[]).map(normalize))
  for(const amount of draft.match(quantity)||[]){
    if(!amounts.has(normalize(amount)))issues.add('number or metric “'+amount+'”')
  }
  function check(label,pattern){
    for(const match of draft.matchAll(pattern)){
      const term=(match[1]||match[0]).replace(/[.]$/,'')
      if(before.includes(words(term))||seen.has(normalize(term)))continue
      issues.add(label+' “'+term+'”')
      for(const word of normalize(term).split(' '))seen.add(word)
    }
  }
  if(/\b(?:never|not|without|no)\b/i.test(part.text)&&!/\b(?:never|not|without|no)\b/i.test(draft))
    issues.add('a removed qualification or denial')
  if(amounts.size&&draft.match(quantity)){
    check('metric',measure)
    for(const direction of [/\b(?:increased|grew|boosted|raised)\b/i,/\b(?:cut|reduced|lowered|decreased)\b/i]){
      if(direction.test(draft)&&!direction.test(part.text))issues.add('a changed result')
    }
  }
  check('tool',technology)
  check('credential',credential)
  check('ownership',ownership)
  check('employer',employer)
  check('name or abbreviation',names)
  if(!issues.size||supported(part,draft,job,profile))return ''
  return 'Check evidence for '+[...issues].join(', ')+'. The original passage and matching profile evidence do not confirm this revision. Correct the text or remove the unsupported claim before using it.'
}
