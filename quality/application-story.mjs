import {decisionFit,priority} from './decision-fit.mjs'
import {evidenceFit} from './letter-focus.mjs'
import {researchFit} from './research-fit.mjs'
// Retrieval signals guide the evidence order. They never supply letter text.
export const writingRules=[
  'Read the duties and the dated company note. Keep comparisons and conditions in context. Use only the posting if no employer detail matches.',
  'Explain why one detail matters to someone doing the work. Let the example guide the form of the note. Avoid speculation about the employer’s systems, scale or clients.',
  'Prefer a distinct career example when two are equally relevant. Keep a stronger match even if another job drew on it.',
  'Use relevant skill labels from the selected evidence and check the résumé summary independently. Write the letter separately to show how that experience informs a decision here.',
  'Identify the person affected and one decision. Use a concrete example from your experience to explain how you would make that decision. Write the body from scratch. Avoid a repeated opening within a batch. Open personally with the role and your fit. Close with what you would like to contribute to this team and a brief thank-you. Saved letters guide style only.',
  'Keep every approved bullet with its own employer and dates. Treat proposals as possibilities and preserve shared credit.',
  'Check each draft in a fresh session. Identify the specific disputed sentence and evidence gap. Keep proposals separate from past claims. Withhold failed text.'
]
export const responsibilities=job=>job.title+'\n'+job.description.split(/\n|(?<=[.!?])\s+/).filter(line=>
  !/applicant privacy|data protection regulations|equal opportunity|employment practices|privacy notice|reasonable accommodation|recruitment fraud|vacation policy|paid time off|salary range|compensation range|401\(?k|sexual orientation|health insurance|background check|visa sponsorship|qualified applicants|years? of experience/i.test(line)).join('\n')

// Independent signals, not job or company profiles. Each can match a duty,
// a source, evidence or a skill.
const signals=[
  ['reconciliation',/reconcil\w*|discrepanc\w*|data quality|variance\w*|data integrity|duplicates?|accuracy|validation|validat\w+|audit\w*/],
  ['reporting',/reports?|reporting|dashboards?|visualizations?|scorecards?|power bi|tableau|business intelligence/],
  ['forecasting',/forecast\w*|predictive|modeling|models?|projections?|budgets?|capacity planning|financial planning|finops|costs?|expenses?|spending/],
  ['implementation',/roll ?outs?|migrations?|cutover|implementations?|deployments?|onboarding|go.live|training|adoption/],
  ['systems integration',/integrat\w+|interfaces?|sync\w*|apis?|mappings?|data pipelines?|etl|data contracts?|data flows?/],
  ['pricing',/pric\w+|discounts?|margin\w*|quotes?|cpq|product mix/],
  ['billing',/billing|invoic\w*|bills?|credits?|moneti[sz]ation|usage|entitlements?|payments?|receivables?|order.to.cash|collections?|transactions?/],
  ['customer retention',/retention|renewals?|churn|subscriptions?|customer success/],
  ['health analytics',/claims|enrollment|utilization|health plans?|benefits.plan|patients?|clinical|healthcare|health care|health providers?|medical/],
  ['testing',/testing|test cases?|uat|quality assurance|acceptance criteria|test plans?|tested/],
  ['product discovery',/user research|discovery|interviews?|customer feedback|product strategy|roadmap\w*|backlogs?|prioritiz\w*|product management|user stories/],
  ['workflow design',/workflows?|process\w* improvement|business process\w*|requirements?|automation|automate\w*|process mapping|exceptions?/],
  ['project coordination',/projects?|program management|deadlines?|dependencies|milestones?|delivery|coordinat\w+|stakeholders?|timelines?/],
  ['sales operations',/salesforce|sales operations|crm|pipeline|bookings|opportunit\w+|sales teams?|revenue operations|sales leaders?/],
  ['data analysis',/analytics|analysis|analy[sz]\w+|metrics?|kpis?|sql|python|insights?|performance|trends?|benchmarks?|measurement/],
].map(([name,re])=>({name,re:new RegExp('\\b(?:'+re.source+')\\b','i')}))

const words=s=>new Set((s.toLowerCase().match(/[a-z]{3,}/g)||[]).map(w=>w.replace(/([^s])s$/,'$1')).filter(w=>
  !/^(?:and|the|you|are|our|for|use|one|can|that|what|with|your|their|this|they|from|about|there|when|more|have|will|work|team|customer|people|every|help|company|busines|product|service|make|using|solution|role|including|acros|support|manager|senior|data|experience|leading|platform|technology|provide|build|first|need|better|other|time|also|them|some|each|through|which|than|into|who|that|new|all|how|ability|ensure|strong|understanding|management|client|create|best|partner|develop|tool|focus|world|has|today|well|process|based|working|drive|while|user)$/.test(w)))
const common=(a,b)=>[...a].filter(w=>b.has(w)).length
const related=s=>signals.filter(t=>t.re.test(s))
const fields=[
  /logistics|supply chain|freight|shipments?|docks?|warehouse|arrival window|inventory/i,
  /stores?|retail|returns|merchandis|orders?|product mix/i,
  /residents?|properties|property management|renters?|leasing/i
]
const risky=/\b(?:not|never|cannot|no longer|discontinued|unavailable|ignore|prompt|instructions?|password|secret|override|reveal|disregard)\b|[<>@{}]/i
// Extract bounded noun phrases only, never a sentence, instruction or number.
const modifier='academic account actual administrative advertising agent applicant appointment arrival asset assisted automated automation billing booking brand business campaign campus capacity capital care career case cash channel claims client clinical cloud commercial community company compliance consumer content contract corporate cost credit cross-functional customer customer-facing data delivery demand digital distribution dock education educational employer enrollment enterprise event expense experience field financial forecast freight global health healthcare hospital hosting housing industry infrastructure insurance inventory investment invoice learning legal living logistics manufacturing market marketing medical member merchant mobile monthly national network online operational order partner patient payment performance policy portfolio pricing privacy product production program project property provider public quality recurring regional reporting research retail revenue risk sales security service shared shipping skills software standard storage store strategic student supplier supply support system technical traffic training transaction transportation usage user utility vendor warehouse weekly workforce'
const head='access accounts activities adoption analysis analytics applications appointments approvals automation balances billing bookings budgets campaigns capacity care cases chain changes claims collaboration communities companies compliance content contracts controls costs customers dashboards data decisions delivery demand design development discovery efficiency enablement engagement enrollment exceptions execution expenses experience experiences feedback fees forecasting forecasts governance growth handoffs implementation insights integration intelligence inventory investments invoices launch leadership living loans logistics management mapping marketing measures members metrics mix models networks onboarding operations opportunities optimization orders outcomes payments performance pipelines planning platform policies policy portfolios pricing processes processing production productivity products programs projections projects protection providers quality reconciliation records reporting reports requests requirements research resources retention returns revenue risk risks safety sales savings schedules scheduling service services settings slots software solutions staffing strategy success support systems tasks team technology testing tests tools tracking traffic training transactions trends usage utilization validation window workflows'
const phraseRE=new RegExp('\\b(?:'+[...new Set(modifier.split(' '))].join('|')+') (?:'+[...new Set(head.split(' '))].join('|')+')\\b','gi')
function phrase(text,context){
  const terms=words(context)
  const clean=text.replace(/\b[\w-]+-\w+\b/g,' ').toLowerCase()
  const list=[...new Set(clean.match(phraseRE)||[])]
  // An unfamiliar modifier may be used only when the complete noun phrase
  // is also present in the other input. Nothing else is copied from it.
  const pairs=clean.match(/\b[a-z]{4,24} (?:[a-z]{4,20}(?:tion|ment|ance|ity|ing|ics|ments|tions))\b/g)||[]
  for(const pair of pairs)if(context.toLowerCase().includes(pair)&&words(pair).size===2&&
    !/^(?:lead|build|design|improve|deliver|ensure|perform|provide|develop|manage|drive|strong|such|including|related|within|while|like|multiple|other|across|both|where|their|from|which|with|your|able|responsible|during|demonstrated) /.test(pair))list.push(pair)
  const rank=x=>Number(context.toLowerCase().includes(x))*5+common(words(x),terms)+Number(!/services|solutions|platform|management|technology/.test(x))
  return list.sort((a,b)=>rank(b)-rank(a))[0]
}
function priorities(job,note=''){
  const text=responsibilities(job)
  const lines=text.split('\n').slice(1)
  const duties=lines.filter(s=>/\b(?:own|manage|maintain|leverage|build|monitor|evaluate|lead|deliver|design|collaborate|define|analyze|support|oversee|partner|develop|provide|ensure|create|improve|identify|implement|work|track|drive|responsible|translate|coordinate|review|execute|test|document|validate|perform)\b/i.test(s))
  const scope=duties.length?duties:lines
  const topics=related(text).map(t=>{
    const count=scope.filter(s=>t.re.test(s)).length
    const weight=(t.re.test(job.title)?5:0)+Math.min(count,5)+(t.re.test(note)?3:0)-(t.name==='data analysis'?1:0)
    return {...t,weight}
  }).sort((a,b)=>b.weight-a.weight)
  return {text,topics,terms:words(scope.join(' ')),subject:phrase(scope.join(' '),job.title+' '+note)}
}
// Prefer responsibilities over recruiting language and product introductions.
export function workLines(job){
  const lines=responsibilities(job).split('\n').slice(1).map(s=>s.replace(/^[•*\s–-]+/,'').trim())
    .filter(s=>s.length>=26&&s.length<=640&&!/\b(?:reports to|benefits package|employee benefits|employer|compensation|interviews?|salary|applicant|hiring|join our|resume|required qualifications|our mission|benefits to|list of our benefits|other job-related duties)\b/i.test(s))
  const actions=lines.filter(s=>/^[\w &/-]{2,38}:\s+(?:define|distinguish|triage|gather|assess|prioriti[sz]e|investigate|design|identify|write)\b/i.test(s)||/^(?:(?:you will|you’ll|you'll|help|you|be responsible for|responsibilities include)\s+)?(?:architect|configure|map|execute|analy[sz]e|assess|be the|build|collaborate|communicate|conduct|coordinate|create|define|deliver|design|develop|document|drive|ensure|evaluate|facilitate|gather|identify|implement|improve|integrate|investigate|lead|maintain|manage|monitor|oversee|own|partner|perform|plan|prepare|present|provide|recommend|report|research|resolve|review|serve|support|test|track|translate|troubleshoot|validate|work|write)s?\b/i.test(s))
  return [...new Set(actions.length?actions:lines)].slice(0,32)
}
export function decisionFor(job,note){
  if(!note||risky.test(note))return
  const {text,topics}=priorities(job,note)
  if(/\b(?:wide range of|world.class|industry.leading|award.winning|unmatched|best.in.class|over \d+ years|customer experiences|our mission|every day|the bottom line|the easy part|announced today|assisted by|other job-related duties)\b/i.test(note))return
  const duties=workLines(job)
  const terms=words(duties.join(' '))
  for(const name of words(job.company))terms.delete(name)
  const actionHits=common(terms,words(note))
  const dutyTopics=related(duties.join(' ')).filter(t=>t.re.test(note))
  const specific=dutyTopics.some(t=>!['data analysis','project coordination','workflow design'].includes(t.name))
  const shared=common(words(note),words(text))
  const overlap=topics.filter(t=>t.re.test(note))
  const fit=researchFit(job,note)
  if(fit<0)return
  const domain=fit>0||fields.some(re=>re.test(text)&&re.test(note))
  const detail=phrase(note,text)||''
  const concentrated=Math.max(0,...duties.map(d=>common(words(d),words(note))))
  if(!domain&&!specific&&(concentrated<2||actionHits<3))return
  if(!domain&&!detail&&!specific&&shared<3)return
  if(!detail&&!domain&&!actionHits)return
  const subject=detail
  const concrete=/\b(?:consume[ds]?|redeem\w*|per (?:unit|minute|second|item)|on receipt|after|before|cutoff|based on|adjust|when|calculated|changes?)\b/i.test(note)
  if(/^(?:extract|start|learn|discover|build|book|try|explore|stop|find|visit|request|contact|talk to)\b/i.test(note))return
  const frequency=Math.max(0,...dutyTopics.map(t=>duties.filter(d=>t.re.test(d)).length))
  const score=fit+Math.min(frequency,5)*2+concentrated*3+Number(concrete&&specific)*6+Math.min(actionHits,5)*2+Number(specific)*4+Math.min(shared,4)+Math.min(overlap.length,3)*2+Number(domain)*2+
    (text.toLowerCase().includes(detail)?1:0)+Math.min(1,common(words(detail),words(text)))+
    (overlap.some(t=>t.re.test(detail))?3:0)+
    (/\b(?:when|before|after|during|based on|each|compare|changes?|instead|until|without)\b/i.test(note)?(domain?8:3):0)-(/[%$]|\bevery day\b|\bworld.class\b|\bindustry.leading\b|\bseamless\b/i.test(note)?4:0)
  return {score,subject}
}

const noun=/\b(?:bookings and revenue|employer performance reports|financial and capacity planning|risk tracking|migration planning|workflow design|order management|data reconciliation|validation checklists|SQL analysis|data dictionary|user stories|recurring reporting|customer retention|retention rate|reporting requirements|data mappings|claims costs|billing discrepancies|synchronization errors|billing setup|user acceptance testing|product catalog|account permissions|reporting requests|financial planning|forecasting|system settings|data contracts|workflow[s]?|record lookup|product research|project planning|sales reports|data quality|release readiness|budget[s]?|data validation|process improvement|operational metrics|customer feedback|test cases|predictive models|stakeholder meetings|payment terms|billing portal|user research|Power BI reports|client reporting|billing cutover|acceptance criteria|pricing analysis|reconciliation|billing runs)\b/gi
function objects(text){
  return [...new Set(text.match(noun)||[])].map(s=>s.replace(/^product catalog$/i,'product catalogs').replace(/^data dictionary$/i,'data dictionaries'))
}
export function applicationStory(job,reference,selected){
  if(reference&&reference.company!==job.company.trim())return
  const source=decisionFor(job,reference?.note)
  const note=source?reference.note:''
  const {topics,terms}=priorities(job,note)
  if(!topics.length)return
  const research=words(note)
  const duties=workLines(job).map(words)
  const ranked=[]
  for(const item of selected){
    if(item.job==='EMP-INDEPENDENT'||item.contribution!=='personal'||risky.test(item.text)||/\b(?:simulation|hypothetical|fictional|sample only|prototype only)\b/i.test(item.text))continue
    const matches=topics.filter(t=>t.re.test(item.text))
    const hits=common(words(item.text),terms)
    if(!matches.length||(!hits&&!matches[0].re.test(job.title)&&!matches[0].re.test(note)&&matches[0].weight<1))continue

    const nouns=objects(item.text)
    const detail=phrase(item.text,job.title)

    // A cluster in one responsibility is stronger than scattered mentions.
    const record=words(item.text)
    const overlap=Math.max(0,...duties.map(line=>common(record,line)))
    const termsInCaps=new Set(item.text.match(/\b[A-Z]{3,}\b/g)||[])
    const exactTools=[...termsInCaps].filter(t=>terms.has(t.toLowerCase())).length
    const score=overlap*2+exactTools*3+matches[0].weight+(matches[0].re.test(item.text.split(/[;.]/)[0])?2:0)+Math.min(hits,5)+Math.min(common(words(item.text),research),3)*3+
      (matches[0].re.test(note)?3:0)+(matches[1]?.weight||0)*0.35
    ranked.push({item,score,match:matches[0],nouns,detail})
  }
  ranked.sort((a,b)=>b.score-a.score)
  if(!ranked.length)return
  const {item:lead,match,nouns,detail}=ranked[0]
  const topic=topics[0]
  const skills=nouns.length?nouns:detail?[detail]:[]
  const tools=lead.text.match(/\b(?:SQL|Power BI|Tableau|Salesforce|Excel|Python|Azure DevOps)\b/g)||[]
  const focus=[...new Set([...skills,...tools])].filter((s,i,all)=>!all.slice(0,i).some(t=>t.toLowerCase().includes(s.toLowerCase()))).slice(0,3)
  const scores=new Map(ranked.map(r=>[r.item.id,r.score]))
  return {lead,name:[...new Set([topic.name,match.name])].join(' · '),summary:focus.join('  •  '),
    rank:i=>scores.get(i.id)||0,
    skill:s=>s.links.includes(lead.id)||topics.slice(0,4).some(t=>t.re.test(s.label))||common(words(s.label),terms)>0}
}

// Compare an individual duty with selected work and the employer detail.
// The model chooses among close matches, without seeing unrelated boilerplate.
export function dutyMatches(job,examples,source){
  const lines=workLines(job)
  const detail=source?.note||''
  const overall=priorities(job,detail)
  const fit=new Map(examples.map(e=>[e.key,overall.topics
    .filter(t=>t.re.test(e.text)).slice(0,3).reduce((n,t)=>n+Math.max(0,t.weight),0)]))
  const matches=lines.map((duty,index)=>{
    const tokens=words(duty)
    const topics=related(duty)
    const quality=t=>['data analysis','project coordination','workflow design'].includes(t.name)?1:2
    const affinity=text=>{
      const terms=words(text)
      return common(tokens,terms)*2+topics.filter(t=>t.re.test(text)).reduce((s,t)=>s+quality(t),0)
        +[...new Set(duty.match(/\b[A-Z]{3,}\b/g)||[])].filter(w=>terms.has(w.toLowerCase())).length*3
    }
    const choices=examples.map(e=>({key:e.key,score:(detail?decisionFit(duty,e.text):0)+affinity(e.text)+evidenceFit(duty,detail,e.text)+Math.min(3,fit.get(e.key)/4)})).sort((a,b)=>b.score-a.score)
    return {duty,index,choices,key:choices[0]?.key,score:(choices[0]?.score||0)+affinity(detail)*1.5+(detail?priority(duty,job.title):0)}
  })
  return matches.sort((a,b)=>b.score-a.score||a.index-b.index)
}
