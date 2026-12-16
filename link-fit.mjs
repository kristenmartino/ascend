// A shared, editable search. Ratings are relevance signals, never eligibility
// decisions. Existing rank() applies the workspace weights separately.
export const defaultCriteria = Object.freeze({
  skills:'SQL, Python, Power BI, Tableau, Excel, Snowflake, Databricks, dbt, Azure, Salesforce, NetSuite, ETL, data modeling, requirements gathering, UAT, Agile, Scrum, product management, program management, machine learning, AI, React, Node.js',
  titles:'Data Analyst, Analytics Engineer, Data Engineer, BI Developer, BI Analyst, Business Analyst, Business Systems Analyst, Product Manager, Product Owner, Program Manager, Project Manager, Software Engineer, Software Developer, AI Engineer, Machine Learning Engineer',
  locations:'US remote, West Palm Beach, Palm Beach Gardens, Boca Raton, Juno Beach, Jupiter',
  years:'', minSalary:''
})

const words=text=>String(text??'').normalize('NFKC').toLowerCase()
  .replace(/\br\s*&\s*d\b/g,'research and development').replace(/\bbi[- ]weekly\b/g,'biweekly')
  .replace(/\bexcel (?:at|in)\b/g,'').replace(/\breact to\b/g,'')
  .replace(/[^\p{L}\p{N}+#]+/gu,' ').trim()
  .replace(/\bpower bi\b/g,'powerbi').replace(/\bbusiness intelligence\b/g,'bi')
  .replace(/\bartificial intelligence\b/g,'ai').replace(/\bgenai\b/g,'generative ai').replace(/\bmachine learning\b/g,'ml')
  .replace(/\buser acceptance testing\b/g,'uat').replace(/\bnode js\b/g,'nodejs')
const role=text=>words(text).replace(/\bpowerbi\b/g,'power bi')
  .replace(/\bswe\b/g,'software engineer').replace(/\bbsa\b/g,'business systems analyst')
  .replace(/\bba\b/g,'business analyst').replace(/\bsr\b/g,'senior')
const place=text=>words(text).replace(/\b(?:u s(?: a)?|usa|united states(?: of america)?)\b/g,'us')
  .replace(/\bflorida\b/g,'fl').replace(/\bremote us\b/g,'us remote')
const includes=(text,term)=>text.includes(' '+term+' ')
function terms(value,normalize){
  const distinct=new Map()
  for(const raw of String(value??'').split(',')){
    const term=normalize(raw)
    if(term&&!distinct.has(term))distinct.set(term,raw.trim().slice(0,36))
  }
  return [...distinct]
}
const neutral=reason=>[50,reason]
function skills(job,criteria){
  const targets=terms(criteria.skills,words)
  if(!targets.length)return neutral('No target skills set')
  const description=words(job.description)
  const text=' '+words(job.title)+'  '+description+' '
  const hits=targets.filter(([term])=>includes(text,term))
  if(!hits.length)return description?[15,'No listed skill found']:neutral('Missing description')
  // Count distinct phrases once each. Four hits saturate a broad search.
  const count=Math.min(4,targets.length)
  const rating=40+Math.round(60*Math.min(hits.length,count)/count)
  return [rating,'Matched '+hits.slice(0,4).map(([,label])=>label).join(', ')]
}
function interest(job,criteria){
  const title=role(job.title),targets=terms(criteria.titles,role)
  if(!targets.length||!title)return neutral('No title comparison')
  const hit=targets.find(([term])=>includes(' '+title+' ',term))
  if(hit)return [100,'Title matches '+hit[1]]
  // Company job catalogs often invert titles, e.g. “Analyst, Business Intelligence”.
  // Require all target words so "Manager" alone cannot imply a product role.
  const tokens=new Set(title.split(' '))
  const related=targets.find(([term])=>term.includes(' ')&&term.split(' ').every(t=>tokens.has(t)))
  return related?[85,'Title includes the terms in '+related[1]]:[20,'Outside target titles']
}

function location(job,criteria){
  const targets=terms(criteria.locations,place)
  if(!targets.length)return neutral('No target locations set')
  const label=String(job.location??'').trim()||String(job.description??'').match(/^ *location *: *([^\n]{1,120})$/im)?.[1]
  const where=place(label)
  if(!where)return neutral('Location not specified')
  const remote=/\bremote\b/.test(where)&&!/\b(?:not|no|hybrid|on ?site)\b/.test(where)
  const usRemote=remote&&/\bus\b/.test(where)&&!where.replace(/\b(?:us|remote|fully|100|only|in|the|within|anywhere|based|nationwide)\b/g,'').trim()
  const hit=targets.find(([term])=>term==='us remote'?usRemote:term==='remote'?remote:includes(' '+where+' ',term))
  if(hit)return [100,'Location matches '+hit[1]]
  if(remote||/^(?:us|hybrid|on ?site|multiple locations|various|flexible)$/.test(where))
    return neutral('Check location restrictions')
  return [20,'Outside target locations']
}

function experience(job,criteria){
  const years=Number(criteria.years)
  if(!String(criteria.years??'').trim()||!Number.isFinite(years)||years<0)
    return neutral('No experience benchmark set')
  // Only compare an unambiguous experience line. Never add overlapping years.
  const minima=new Set()
  for(const line of String(job.description??'').split(/[;\n]|[.!?]\s+/)){
    if(/\b(?:preferred|optional|nice to have|bonus|our|we|or)\b/i.test(line))continue
    const pattern=/(?<![.\d])\b(\d{1,2})(?:\s*(?:to|[-–—])\s*\d{1,2})?\s*\+?\s*(?:years?|yrs?)['’]?\s+(?:[\w-]+\s+){0,4}experience\b/gi
    for(const match of line.matchAll(pattern))minima.add(Number(match[1]))
  }
  if(minima.size!==1)return neutral('No single experience benchmark in posting')
  const [required]=minima
  return [required<=years?100:20,required+' years listed vs '+years+' set']
}

function compensation(job,criteria){
  const floor=Number(criteria.minSalary)
  if(!Number.isFinite(floor)||floor<=0)return neutral('No minimum salary set')
  // Avoid mistaking hourly rates, bonuses or unrelated numbers for annual USD.
  const pay=String(job.pay??'').trim()||String(job.description??'').match(/^ *(?:base |annual )?salary *: *([^\n]{1,120})$/im)?.[1]||''
  const match=/^(?:USD\s*\$?|\$)\s*([\d,]+(?:\.\d+)?k?)(?:\s*(?:[-–—]|to)\s*\$?\s*([\d,]+(?:\.\d+)?k?))?\s*(?:\/\s*|per |a )?(?:year|yr|annum|annually|annual)\.?$/i.exec(pay)
  if(!match)return neutral('No comparable annual USD pay')
  const amount=s=>/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?k?$/i.test(s)
    ?Number(s.replaceAll(',','').replace(/k$/i,''))*(/k$/i.test(s)?1000:1):NaN
  const low=amount(match[1]),high=amount(match[2]||match[1])
  if(!(low>0&&low<=high&&Number.isFinite(high)))return neutral('Check listed pay')
  if(low>=floor)return [100,'Meets annual minimum']
  return high>=floor?[65,'Range spans annual minimum']:[20,'Below annual minimum']
}

export function linkFit(job,criteria=defaultCriteria){
  const prefs={...defaultCriteria,...criteria}
  const ratings={},reasons={}
  for(const [key,rate] of Object.entries({skills,experience,interest,location,compensation})){
    const [value,reason]=rate(job,prefs)
    ratings[key]=value
    reasons[key]=reason
  }
  return {ratings,reasons}
}
