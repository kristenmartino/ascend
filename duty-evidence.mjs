import {responsibilities} from './duty-signals.mjs'
import {clean} from './foundation-roles.mjs'

// Compare tasks with the text that would actually be printed. A tag,
// employer name or prior approval is not itself evidence of performing a task.
export function dutyEvidence(job){
  const work=responsibilities(job.description,clean(job.title))
  const text=clean(job.title+' '+work.text)
  const has=re=>re.test(text)
  const commercial=work.forecast||work.commercial
  const reporting=work.reporting||work.forecast
  const claims=has(/\b(claims|clinical outcomes|healthcare data|health plans?)\b/)
  const api=has(/\b(apis?|integrations?|connectors?)\b/)
  const code=has(/\b(code|coding|scripting|developer|automation logic)\b/)
  const tasks=[]
  const add=(when,weight,pattern)=>{if(when)tasks.push({weight,pattern})}

  add(work.delivery,11,/\b(cutover|milestones?|dependencies|operational readiness|project planning)\b/)
  add(work.delivery,7,/\b(coordinated|managed|led)\b.*\b(project|workstreams?|migration|deadlines?|rollout)\b/)
  add(code,6,/\b(developed|built|development|deployed)\b.*\b(python|javascript|automation|platform|software|github)\b/)
  add(work.product,10,/\b(data contracts?|data mappings?|data dictionary|data quality)\b/)
  add(work.product||has(/\bcustomer discovery\b/),12,/\b(discovery conversations?|user interviews?|pain points?)\b/)
  add(work.product,6,/\b(discovery|prioritiz\w*|data contracts?|data mappings?|data quality|stakeholder workshops?)\b/)
  add(work.product||work.integration,5,/\b(user stories|acceptance criteria|backlog|product owner|sprint planning)\b/)
  add(api,6,/\b(apis?|integrations?|synchronization|order sync|xml)\b/)
  add(work.integration&&!work.delivery,7,/\b(synchronization errors?|failed orders?)\b/)
  add(work.integration,4,/\b(troubleshoot\w*|investigated|failed|resolved)\b.*\b(orders?|api|sync|errors?|tickets?)\b/)
  add(has(/\b(payment\w*|merchant\w*|billing)\b/),4,/\b(payment providers?|payments?|billing portal|billing systems?)\b/)
  add(has(/\b(salesforce|crm|cpq)\b/),4,/\b(salesforce|cpq)\b/)
  add(commercial,7,/\b(bookings|pipeline)\b.*\b(revenue|sales)\b/)
  add(commercial,7,/\b(bookings|pipeline risk|sales performance|sales operations|revenue strategy)\b/)
  add(work.commercial||has(/\b(pricing strategy|pricing models?)\b/),6,/\b(pricing|repricing|discounts?|pricing rules)\b/)
  add(reporting||work.product,5,/\b(power bi|tableau|dashboards?|reporting workflows?)\b/)
  add(reporting,4,/\b(metrics|kpis?|performance reports?|renewal cycle|recurring reporting)\b/)
  add(claims,6,/\b(claims|enrollment|healthcare|clinical)\b/)
  add(claims&&reporting,10,/\b(claims|enrollment)\b.*\b(benchmarks?|reports?|reporting)\b/)
  add(claims&&work.discovery,9,/\b(claims|enrollment)\b.*\bsql\b|\bsql\b.*\b(claims|enrollment)\b/)
  add(work.discovery,10,/\b(duplicate charges|rejected records|rejected billing|discrepancies|exceptions)\b/)
  add(work.discovery,7,/\b(discrepancies|exceptions|investigated|rejected records|duplicate charges|reconcil\w*)\b/)
  add(has(/\bsql\b/),4,/\bsql\b/)
  add(has(/\b(forecast\w*|predictive|statistical|modeling)\b/),3,/\b(forecast\w*|predictive|statistical|modeling)\b/)
  add(work.aiProduct||work.solutions||code&&has(/\bai\b/),4,/\b(ai|llms?|model costs|agents?)\b/)
  return item=>{
    const body=clean(item.text)
    return tasks.filter(t=>t.pattern.test(body))
  }
}

// Prefer a second, complementary piece of evidence over a near-duplicate.
// Keep the cap per employer and use the same group exclusion across employers.
export function selectExamples(items,limit,groups,groupFor){
  const covered=new Set(),chosen=[]
  while(chosen.length<limit){
    let best,score=-Infinity
    for(const item of items){
      if(groups.has(groupFor(item.id))||(!item.fit&&chosen.length))continue
      const value=item.fit-item.tasks.reduce((sum,t)=>sum+(covered.has(t)?t.weight*.5:0),0)
      if(value>score){best=item;score=value}
    }
    if(!best)break
    chosen.push(best)
    groups.add(groupFor(best.id))
    for(const t of best.tasks)covered.add(t)
  }
  return chosen
}
