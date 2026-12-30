import {scopeFits} from './data-scope.mjs'
// Match duties to documented actions, then look for gaps in approved wording.
// Posting words only rank evidence. No names, applicant facts or prose here.
const topics=[
 ['requirements',6,/requirements?|user stories|acceptance criteria|specifications?/],
 ['acceptance criteria',5,/acceptance criteria|user stories/],
 ['test cases',4,/test cases?|edge cases?|what has to be prevented/],
 ['release validation',4,/release validation|validating system releases|approved the release only after/],
 ['workflow',5,/workflows?|process mapping|business processes|business rules/],
 ['testing',4,/test(?:ing|s|ed| cases?)?|uat|quality assurance|validating results/],
 ['release',3,/releases?|release readiness|go.live/],
 ['prioritization',5,/prioriti[sz]\w*|backlog|product features|tradeoffs?/],
 ['feedback',2,/tester feedback|user feedback|testers|user experience/],
 ['issue investigation',5,/investigate (?:system|data|issues)|troubleshoot\w*|drill.through|root cause/],
 ['reconciliation',6,/reconcil\w*|discrepanc\w*|validation rules?/],
 ['SQL',5,/sql/],['validation rules',4,/validation rules?|data checks?|counted once|outliers?/],['healthcare',4,/healthcare|health plans?|medicare|clinical|medical (?:claims|records|data)|pharmacy|health care/],
 ['reimbursement',4,/reimbursement|payments?|billed charges?|hcpcs|medicare/],
 ['reporting',2,/reporting|dashboards?|reports?|power bi/],
 ['metric definitions',4,/(?:metric|kpi|data) definitions?|metric registry|reporting logic|consistent definitions?|formula/],
 ['sales pipeline',8,/pipeline risk|sales pipeline|partner pipeline|pipeline gaps?|(?:revenue|sales|channel) operations|deal registration|sales.funnel/],
 ['sales measures',6,/bookings|quota attainment|attainment|win rates?/],
 ['forecast comparison',5,/against plan|variance analysis|forecast accuracy|actuals?|model error|forecast errors?/],
 ['forecasting',5,/forecast\w*|scenario planning|weather scenarios/],
 ['cost control',9,/finops|(?:cloud|model|infrastructure|hosting) costs?|cost (?:optimization|review|savings|control)|cloud spend|unit economics|hosting expenses|spend anomalies/],
 ['financial analysis',6,/financial (?:analys\w*|data|statements|figures|modeling)|fp&a|company filings|valuation/],
 ['cloud operations',2,/gcp|cloud infrastructure|cloud operations/],
 ['monitoring',2,/monitor\w*|data integrity|alerts?|anomal\w*/],
 ['automation',2,/automat\w*/]
].map(([name,weight,pattern])=>({name,weight,match:new RegExp('\\b(?:'+pattern.source+')\\b','i')}))

export function needs(job){
  const duties=(job.description||'').split(/\n|(?<=[.!?])\s+/).filter(s=>
    !/education reimbursement|tuition reimbursement|unused vacation|ask for payment|gift cards|recruitment fraud|medical[, /]+(?:coverage|dental)|benefits include|employee benefits|healthcare (?:coverage|options|benefits)|wellness programs?|parental leave|paid time off|open enrollment|equal opportunity|salary range|discrimination|compensation package/i.test(s))
  return topics.flatMap(t=>{
    const count=duties.filter(line=>t.match.test(line)).length
    const title=t.match.test(job.title)
    return title||count?[{...t,weight:t.weight*(title?2:1)+Math.min(count-1,2)}]:[]
  })
}
export function allowedVariant(v,r){
  const t=v.text
  if(!scopeFits(t,r.item.text+' '+r.item.limits.join(' ')))return false
  if(/\d+%/.test(t)){
    if(!/per call/i.test(t))return false
    // A cost-only line need not discuss an evaluation. Keep its source
    // qualification whenever the sentence claims a change in quality.
    const costOnly=/^(?:Cut|Reduced|Lowered) model costs? (?:by )?(?:(?:about|approximately) )?\d+% per call\.$/i
    if(!/model.graded/i.test(t)&&!costOnly.test(t))return false
  }
  return !/^(?:Uses|Has|With|Experienced|Skills)\b/.test(t)
}
const gain=matches=>matches.reduce((sum,t)=>sum+t.weight,0)
const names=matches=>matches.map(t=>t.name)
export function pickWork(records,job,group,additional=[]){
  const target=[...needs(job),...additional]
  const candidates=[]
  const unrelated=r=>target.some(t=>t.name==='sales pipeline')&&/electricity|energy analytics/i.test(r.item.text)&&
    !/electricity|energy market/i.test(job.title+' '+job.description)
  for(const r of records){
    if(unrelated(r))continue
    for(const v of r.approved.filter(v=>allowedVariant(v,r))){
      const body=v.text.replace(/^[^:.]{1,50}: /,'')
      if(/electricity|energy analytics/i.test(body)&&!target.some(t=>['forecasting','forecast comparison','cloud operations','monitoring'].includes(t.name))&&
        !/energy market|electricity|cloud delivery|site reliability/i.test(job.title+' '+job.description))continue
      if(/model costs?|per (?:call|request)/i.test(body)&&!target.some(t=>t.name==='cost control')&&
        !/model (?:quality|evaluation|performance)|unit costs?/i.test(job.title+' '+job.description))continue
      // Generic reporting overlap is weak when the example is about an
      // unrelated domain. Keep transferable finance and forecast evidence.
      if(/healthcare|clinical|medicare|clinic.level/i.test(body)&&!target.some(t=>t.name==='healthcare'))continue
      if(/retail business/i.test(body)&&!/(?:retail|inventory|merchandis|e.commerce)/i.test(job.title+' '+job.description))continue
      const relevant=target.filter(t=>t.match.test(body)&&!(t.name==='reporting'&&/news app/i.test(body)))
      if(!relevant.length)continue
      const score=gain(relevant)+(/^Define |^Direct |^Design /i.test(body)?2:0)+(/model costs?/i.test(body)&&/per call/i.test(body)&&/\d+%/.test(body)?6:0)+(/checks?|adjust|flag|review|approved|compare|verify|tested/i.test(body)?1:0)-
        (body.length/180)-(/\b(?:API|GCP|Python|Snowflake|dbt|React)\b/i.test(body)&&
          !/\b(?:API|GCP|Python|Snowflake|dbt|React)\b/i.test(job.description)?1:0)
      candidates.push({r,v,relevant,score})
    }
  }
  const used=new Set(),covered=new Set(),choices=[]
  while(choices.length<5){
    const top=candidates.filter(c=>!used.has(group(c.r.item.id))).map(c=>{
      const fresh=c.relevant.filter(t=>!covered.has(t))
      return {...c,fresh,rank:c.score+gain(fresh)}
    }).filter(c=>gain(c.fresh)>=4).sort((a,b)=>b.rank-a.rank)[0]
    if(!top)break
    used.add(group(top.r.item.id))
    for(const t of top.relevant)covered.add(t)
    choices.push({record:top.r,variant:top.v,why:names(top.relevant)})
  }
  // A linked detail can show a distinct duty the existing sentence misses.
  // Do not let unrelated background mentions create a project.
  const extras=[]
  for(const r of records){
    if(unrelated(r))continue
    const base=choices.find(c=>c.record===r)
    for(const f of r.facts){
      const description=f.text.split(/(?<=[.!?])\s+/).filter(s=>!/not forecasts|invented scenario|exercise preserves/i.test(s)).join(' ')
      const text=(f.ref.split('/').pop()+' '+description).replace(/_/g,' ')
      if(!base&&/healthcare|medicare/i.test(r.personal)&&!target.some(t=>t.name==='healthcare'))continue
      if(/no live (?:sql|crm)/i.test(text)&&!target.some(t=>t.name==='sales pipeline'))continue
      const hits=target.filter(t=>t.match.test(text)&&!base?.why.includes(t.name)&&
        (t.name!=='SQL'||/\.sql\b/.test(f.ref)))
      const fresh=hits.filter(t=>!covered.has(t))
      if(!fresh.length||gain(fresh)<4||(!base&&(!target.some(t=>t.match.test(r.personal)&&t.weight>=4)||!hits.some(t=>t.match.test(r.personal)))))continue
      extras.push({record:r,fact:f,why:names(fresh),rank:gain(fresh)})
    }
  }
  for(const x of extras.sort((a,b)=>b.rank-a.rank)){
    if(x.why.every(k=>[...covered].some(t=>t.name===k)))continue
    // Refine the same task in place. Only use another slot for a distinct task.
    const expands={'test cases':'acceptance criteria','release validation':'release',workflow:'prioritization','forecast comparison':'forecasting','issue investigation':'reconciliation'}
    const existing=choices.find(c=>c.record===x.record&&c.variant&&!c.rewrite&&x.why.some(k=>c.why.includes(expands[k])))
    if(existing){
      existing.rewrite={...x,variant:existing.variant}
      for(const t of target)if(x.why.includes(t.name))covered.add(t)
      continue
    }
    if(choices.length>=6)continue
    const at=choices.findLastIndex(c=>c.record===x.record)
    if(at===-1&&used.has(group(x.record.item.id)))continue
    const related=choices.findLastIndex(c=>c.why.includes('healthcare')||c.why.includes('SQL'))
    const adjacent=at<0&&x.why.includes('reimbursement')?related:at
    choices.splice(adjacent<0?choices.length:adjacent+1,0,x)
    used.add(group(x.record.item.id))
    for(const t of target)if(x.why.includes(t.name))covered.add(t)
  }
  // When requirements lead a systems role, show the practice before the examples.
  if(target.some(t=>t.name==='acceptance criteria'))choices.sort((a,b)=>Number(b.why.includes('acceptance criteria'))-Number(a.why.includes('acceptance criteria')))
  if(target.some(t=>t.name==='cost control')&&target.some(t=>t.name==='financial analysis')){
    const order=c=>c.why.includes('cost control')?0:c.why.includes('financial analysis')?1:2
    choices.sort((a,b)=>order(a)-order(b))
  }
  return choices
}
