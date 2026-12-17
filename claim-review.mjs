// Local review only. Never use the posting, a prior suggestion, or a different
// employer's bullet as proof. A profile match must support the whole revision.
const normalize=text=>String(text??'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
const sentence=text=>normalize(text).replace(/^[•▪◦*-]\s*/,'').replace(/[.!]$/,'')
const quantity=/(?:[$£€]\s*)?\d+(?:,\d{3})*(?:\.\d+)?(?:\s*(?:%|percent\b|[kmbx]\b|million\b|billion\b|thousand\b))?\+?|\b(?:doubled|tripled|halved|twice|half|percent|fold)\b/gi
const spelledCount=/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?(?=\s+(?:years?|months?|weeks?|days?|hours?|customers?|accounts?|invoices?|people|employees|projects?|reports?|transactions?|percent)\b)/g
const technology=/\b(?:r|power ?bi|power query|salesforce(?: cpq)?|tableau|python|sql|excel|looker|dbt|snowflake|aws|azure|gcp|jira|netsuite|databricks|spark|pandas|java(?:script)?|react|stripe|figma|sap|kubernetes|docker|alteryx|github|chatgpt|claude|copilot|oracle|mongodb|rust|scala|airflow|qlik|r studio|bigquery|hadoop|mysql|postgresql|kafka|redis)\b/gi
const credential=/\b(?:certifi(?:ed|cates?|cations?)|licensed|degrees?|bachelor['’]?s?|master['’]?s?|doctorate|ph\.?d|mba|pmp|pspo|cpa|scrum master|six sigma|accredited)\b/gi
const ownership=/\b(?:ran|led|lead|leader|managed|owned|directed|spearheaded|oversaw|headed|founded|solely|independently)\b/gi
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

const contribution=/\b(?:observed|shadowed|help(?:ed|ing)?|assist(?:ed|ing)?|support(?:ed|ing)?|contribut(?:e|ed|ing)|collaborated|participated|partnered)\b/i
const results=[
  /\b(?:increase[ds]?|increasing|grew|boost(?:ed|ing)?|rose|raise[ds]?|growth)\b/i,
  /\b(?:cut|cutting|reduce[ds]?|reduction|reducing|lowered|decreased|decrease|fell|dropped)\b/i,
  /\b(?:generate[ds]?|generating|brought in|secured|won)\b/i,
  /\b(?:save[ds]?|saving|savings)\b/i
]

const clauses=text=>normalize(text).split(/(?<=;)|(?<=[.!?])\s+|,\s+|\s+(?:and|while|but|then|whereas|as|after|before|when|although)\s+/)

// In a mixed-role bullet, "led reporting" cannot substantiate "led testing".
// Carry a shared verb across a list, but reset at a new role or sentence.
function ownedActivities(text){
  const activities=new Set()
  let leading=false
  for(const clause of clauses(text)){
    const role=clause.matchAll(ownership).next().value
    const support=clause.search(contribution)
    if(role)leading=support<0||role.index<support
    else if(support>=0)leading=false
    if(leading){
      const action=clause.slice(role?role.index+role[0].length:0,support<0?undefined:support)
      const activity=words(action).trim().replace(/^(?:the|a|an) /,'')
      if(activity)activities.add(activity)
    }
    if(support>=0||/[;.!?]$/.test(clause))leading=false
  }
  return activities
}

// Bind amounts to the surrounding metric rather than treating all the numbers
// in a bullet as interchangeable. Handle both "costs by 10%" and "10% of costs".
function metrics(text){
  const pairs=[]
  let result=-1
  for(const clause of clauses(text)){
    // A shared verb can apply to multiple outcomes within one sentence.
    const directions=results.filter(pattern=>pattern.test(clause))
    // If multiple directions remain together, require the original wording.
    if(directions.length)result=directions.length===1?directions[0]:words(clause)
    const frequency=clause.match(/\b(?:hourly|daily|weekly|monthly|quarterly|annually|yearly|(?:per|each|every) (?:hour|day|week|month|quarter|year))\b/g)?.join(' ')
    const measures=[...clause.matchAll(measure)]
    const amounts=[...clause.matchAll(quantity),...clause.matchAll(spelledCount)]
    for(const match of amounts){
      const prior=measures.findLast(m=>m.index<match.index)
      const subject=prior||measures[0]
      const prefix=clause.slice(0,match.index)
      const limit=prefix.match(/\b(?:up to|at most|at least|nearly|about|around|approximately|over|more than|less than)\s*$|~\s*$/)?.[0]||''
      const relation=prefix.slice(0,prefix.length-limit.length).trim().match(/\b(?:by|to|from|at)$/)?.[0]
      pairs.push({amount:match[0],subject:subject?.[0],limit,relation,frequency,result})
    }
    // Store the outcome separately so omitting a figure is allowed. Any
    // retained figure still needs its original subject, limit and direction.
    if(result!==-1){
      for(const [subject] of measures)pairs.push({subject,result})
    }
    if(/[;.!?]$/.test(clause))result=-1
  }
  return pairs
}

export function claimIssue(part,draft,job,profile){
  if(!draft||!part?.text)return ''
  const before=words(part.text),issues=new Set()
  const seen=new Set()
  const original=metrics(part.text)
  const proposed=metrics(draft)
  for(const {amount,subject,limit,relation,frequency,result} of proposed){
    const index=original.findIndex(item=>item.amount===amount&&item.limit===limit&&item.subject===subject&&item.relation===relation&&item.frequency===frequency&&item.result===result)
    if(index<0)issues.add('number or metric “'+(amount??subject)+'”')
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
  // A denial in a different clause cannot substantiate a positive claim.
  const denial=/\b(?:never|not|without|no|cannot|lacked|lack of|[a-z]+n['’]t)\b[^.,;!?]*/g
  for(const [phrase] of normalize(part.text).matchAll(denial)){
    if(!words(draft).includes(words(phrase)))issues.add('a removed qualification or denial')
  }
  if(denial.test(normalize(part.text))){
    const remaining=new Map()
    for(const [term] of normalize(part.text).matchAll(technology))
      remaining.set(term,(remaining.get(term)||0)+1)
    for(const [term] of normalize(draft).matchAll(technology)){
      if(!remaining.get(term))issues.add('a repeated tool claim after a denial')
      else remaining.set(term,remaining.get(term)-1)
    }
  }
  if(proposed.length)check('metric',measure)
  if(results.some(pattern=>pattern.test(draft)&&!pattern.test(part.text)))issues.add('a changed result')
  if(contribution.test(part.text)&&!contribution.test(draft)&&
    (draft.match(ownership)||/\b(?:used|using|implemented|built)\b/i.test(draft)||results.some(pattern=>pattern.test(draft))))
    issues.add('a change from supporting work to claiming the result')
  if(contribution.test(part.text)&&draft.match(ownership)){
    const owned=ownedActivities(part.text)
    for(const activity of ownedActivities(draft)){
      if(!owned.has(activity))issues.add('a change in responsibility for “'+activity+'”')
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
