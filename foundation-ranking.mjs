import {clean,classify} from './foundation-roles.mjs'
import {ranker} from './evidence-terms.mjs'

// Count distinct responsibilities once. A title, repeated keyword or incidental
// mention of a tool should carry less weight than several related duties.
const signals={
  product:[
    /\bproduct (?:managers?|owner|management|strategy|vision|roadmap)/,
    /\broadmaps?\b/,
    /\bbacklogs?\b/,
    /\bproduct owner\b|\bsprint (?:planning|goals?)\b/,
    /\bproduct discovery\b|\bprioriti[sz]\w* (?:the )?features?\b/
  ],
  ai:[
    /\b(?:ai|artificial intelligence|machine learning|ml|genai)\b/,
    /\b(?:llms?|language models?|generative ai|agentic)\b/,
    /\b(?:model evaluation|fine tuning|retrieval augmented|prompt engineering|inference)\b/
  ],
  technical:[
    /\btechnical product\b/,
    /\b(?:apis?|sdks?|developer tools)\b/,
    /\b(?:architecture|infrastructure|deployments?)\b/
  ],
  platform:[
    /\bdata (?:products?|platforms?)\b/,
    /\bdata (?:engineering|pipelines?|infrastructure)\b/,
    /\b(?:data governance|data catalog|data warehouse|etl|elt)\b/
  ],
  analysis:[
    /\b(?:data analy\w*|analy[sz]\w* data|analytics)\b/,
    /\b(?:sql|python)\b/,
    /\b(?:statistics|statistical|forecasting|predictive|trends)\b/
  ],
  insights:[
    /\b(?:customer insights|product analytics|product (?:data )?analyst)\b/,
    /\b(?:funnels?|cohorts?|customer retention|churn|conversion rates?)\b/,
    /\b(?:experimentation|a b testing|product metrics|user behavior)\b/
  ],
  reporting:[
    /\b(?:power ?bi|business intelligence|bi|tableau|looker|quicksight)\b/,
    /\bdashboards?\b/,
    /\b(?:reporting|reports|scorecards?|visualizations?)\b/,
    /\b(?:dax|power query|semantic models?)\b/
  ],
  business:[
    /\b(?:business (?:analysis|analyst|requirements)|systems? analyst|requirements gathering)\b/,
    /\b(?:workflows?|process mapping|process improvement)\b/,
    /\b(?:user stories|acceptance criteria|uat|user acceptance testing)\b/,
    /\b(?:data mapping|functional specifications?|functional requirements)\b/,
    /\b(?:salesforce|crm)\b/,
    /\b(?:revenue operations|sales operations|business systems|revenue cloud)\b/
  ],
  delivery:[
    /\b(?:project management|program management|delivery lead|project manager)\b/,
    /\b(?:cutover|go live|rollout|onboarding)\b/,
    /\b(?:implementation|deployment) (?:projects?|plans?|consultant)\b/,
    /\b(?:milestones?|timelines?|project plans?|project risks?)\b/
  ],
  solutions:[
    /\bsolutions? (?:architect\w*|engineer\w*)\b/,
    /\b(?:proof of concept|technical discovery|pre sales|presales)\b/,
    /\b(?:customer facing|technical demos?|client architecture)\b/
  ]
}
function strengths(text){
  return Object.fromEntries(Object.entries(signals).map(([topic,rules])=>[topic,rules.filter(re=>re.test(text)).length]))
}
function alignment(label,s){
  switch(label){
    case 'AI Product Manager':return s.ai && s.ai+.8*s.product
    case 'AI Technical Product Manager':return s.ai && s.technical && s.ai+.65*s.product+.75*s.technical
    case 'AI Solutions Architect':return s.solutions && 1.25*s.solutions+.5*s.ai+.35*s.technical
    case 'Data Product Manager':return s.platform && s.platform+.8*s.product
    case 'Data Product Analyst':return s.insights && 1.3*s.insights+.55*s.analysis
    case 'Product Manager / Business Analyst':return s.business
    case 'Product Manager / Product Owner':return s.product
    case 'Project Manager / Delivery Lead':return s.delivery
    case 'BI Analyst':return s.reporting
    case 'Data Analyst':return s.analysis
    default:return 0
  }
}
const mean=values=>values.reduce((sum,x)=>sum+x,0)/Math.max(1,values.length)
export function rankFoundations(p,job,family){
  const stars=p.library?.stars||[]
  if(!stars.length)return []
  const description=clean(job.description||'')
  const duties=strengths(description),title=strengths(clean(job.title))
  // A specialty may follow the role, as in "Product Manager, AI".
  const generic=classify(p,job.title)?.label
  const heading=generic!=='Product Manager / Product Owner'?generic:
    title.ai?(title.technical?'AI Technical Product Manager':'AI Product Manager'):
    title.platform||/\bdata\b/.test(clean(job.title))?'Data Product Manager':generic
  // Keep specialty hints consistent when title word order changes.
  if(heading==='Data Product Manager')title.platform=Math.max(1,title.platform)
  // Compare the approved content behind every foundation, including imports
  // whose original role differs from the role suggested by the title.
  const items=p.items.map(i=>[i.id,[i.text,...i.topics].join(' ')])
  const fit=ranker(items.map(([,text])=>text))(description)
  const evidence=new Map(items.map(([id,text])=>[id,fit(text)]))
  const posting=' '+description+' '
  const skills=new Set(p.skills.filter(s=>posting.includes(' '+clean(s.label)+' ')).map(s=>s.id))
  return stars.map(ref=>{
    const same=ref.family===family.id||ref.related?.includes(family.id)
    const exact=heading===ref.label
    const matches=ref.ids.map(id=>evidence.get(id)||0).sort((a,b)=>b-a)
    // Mix strongest passages with overall coverage. Never sum by résumé length.
    const examples=mean(matches.slice(0,3))+mean(matches)
    const tools=ref.skills.filter(id=>skills.has(id)).length
    const work=alignment(ref.label,duties)
    const hint=alignment(ref.label,title)
    const score=2*work+2*Math.log1p(examples)+Math.min(2,tools)+Math.min(2,hint)+(exact?1:0)+(same ? .35 : 0)
    // Legacy stars with no imported role metadata remain scoped to their family.
    const relevant=ref.key?work>=1||examples>=1.5||tools>0||exact:!!same
    return {ref,score,duties:work,relevant,close:tools>0&&(exact||work>=2)}
  }).sort((a,b)=>b.score-a.score||(b.ref.revision||0)-(a.ref.revision||0))
}
