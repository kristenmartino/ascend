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

const contribution=/\b(?:help(?:ed|ing)?|assist(?:ed|ing)?|support(?:ed|ing)?|contribut(?:e|ed|ing)|collaborated|participated|partnered)\b/i
const results=[
  /\b(?:increase[ds]?|increasing|grew|boost(?:ed|ing)?|raise[ds]?|growth)\b/i,
  /\b(?:cut|cutting|reduce[ds]?|reduction|reducing|lowered|decreased|decrease)\b/i,
  /\b(?:generate[ds]?|generating|brought in|secured|won)\b/i,
  /\b(?:save[ds]?|saving|savings)\b/i
]

// Bind amounts to the surrounding metric rather than treating all the numbers
// in a bullet as interchangeable. Handle both "costs by 10%" and "10% of costs".
function metrics(text){
  const pairs=[]
  for(const clause of normalize(text).split(/;|[.!?]\s+|,\s+|\s+(?:and|while|but)\s+/)){
    const measures=[...clause.matchAll(measure)]
    for(const match of clause.matchAll(quantity)){
      const prior=measures.findLast(m=>m.index<match.index)
      const subject=prior||measures[0]
      const limit=clause.slice(0,match.index).match(/\b(up to|at most|at least|nearly|about|around|approximately|over|more than|less than)\s*$|~\s*$/)?.[0].trim()
      pairs.push({amount:match[0],subject:subject?.[0].replace(/s$/,''),limit})
    }
  }
  return pairs
}

export function claimIssue(part,draft,job,profile){
  if(!draft||!part?.text)return ''
  const before=words(part.text),issues=new Set()
  const seen=new Set()
  const original=metrics(part.text)
  const proposed=metrics(draft)
  for(const {amount,subject,limit} of proposed){
    const index=original.findIndex(item=>item.amount===amount&&item.limit===limit&&item.subject===subject)
    if(index<0)issues.add('number or metric “'+amount+'”')
    else original.splice(index,1)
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
  if(proposed.length)check('metric',measure)
  if(results.some(pattern=>pattern.test(draft)&&!pattern.test(part.text)))issues.add('a changed result')
  if(contribution.test(part.text)&&!contribution.test(draft)&&
    (draft.match(ownership)||results.some(pattern=>pattern.test(draft))))
    issues.add('a change from supporting work to claiming the result')
  check('tool',technology)
  check('credential',credential)
  check('ownership',ownership)
  check('employer',employer)
  check('name or abbreviation',names)
  if(!issues.size||supported(part,draft,job,profile))return ''
  return 'Check evidence for '+[...issues].join(', ')+'. The original passage and matching profile evidence do not confirm this revision. Correct the text or remove the unsupported claim before using it.'
}
