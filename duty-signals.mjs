import {clean} from './foundation-roles.mjs'

function posting(raw){
  const excluded=/\bnot (?:primarily )?(?:a |an )?(?:reporting|dashboard|bi) (?:role|position|job)\b/
  const insufficient=/\b(?:will not|does not|is not) (?:on its own )?(?:meet|qualify|suffice|enough)\b/
  return raw.split(/[\n•;]+|[.!?]\s+|,\s+(?:but|instead|rather)\s+/i)
    .map(t=>clean(t).replace(/\b(?:reports?|reporting) (?:directly )?to\b/g,' '))
    .filter(t=>t&&!excluded.test(t)&&!insufficient.test(t))
}

// Look for the work the applicant owns. Vendors, company descriptions and
// desirable tools frequently mention topics outside the day-to-day remit.
export function responsibilities(description='',heading=''){
  const parts=posting(description)
  const sentences=[heading,...parts]
  const text=parts.join(' ')
  const has=re=>re.test(heading+' '+text)
  const owns=(action,topic)=>sentences.some(s=>action.test(s)&&topic.test(s))
  const build=/\b(?:driv\w*|defin\w*|develop\w*|design\w*|own\w*|creat\w*|build\w*|deliver\w*|maintain\w*|implement\w*|automat\w*|optimiz\w*|moderniz\w*|manag\w*)\b/
  // Exclude modifiers such as "LLM-driven analysis" and "your own work"
  // when looking for an action that assigns AI product responsibility.
  const actions=s=>s.replace(/\b(?:driven|(?:your|their|our) own)\b/g,' ')
  const aiProduct=sentences.some(s=>!/^partner with|\bai product team\b/.test(s)&&build.test(actions(s))&&
    !/^(?:use|using|leverage) (?:an? |the )?(?:llms?|generative ai|ai tools?) (?:for|to) (?:\w+ ){0,5}(?:your own|day to day|internal reports?)\b/.test(s)&&
    /\b(?:(?:ai|ml) (?:products?|features?|roadmaps?|platforms?|agents?)|ai infrastructure|ai models?|model (?:evaluation|performance|launch|quality)|model behavior|coding agents?|llms?|generative ai|machine learning|agentic (?:systems?|capabilities))\b/.test(s))
  // Client work can span neighboring bullets, but an internal rollout
  // cannot inherit the audience of another team's demo or a comparison.
  const client=/\b(?:clients?|customers?)\b/
  const clientDiscovery=s=>client.test(s)&&/\b(?:technical discovery|presales|pre sales|technical demos?|workshops?|integration requirements)\b/.test(s)&&
    /\b(?:run|lead|conduct|facilitate|host|present|perform|gather|define|deliver|support)\b/.test(s)
  const solutions=sentences.some((s,i)=>{
    if(!/\b(?:deliver\w*|configur\w*|deploy\w*|implement\w*)\b/.test(s)||
       !/\b(?:ai agents?|agent workflows?|ai solutions?)\b/.test(s))return false
    if(/\b(?:for|across|to|within|into) (?:our |the )?internal\b/.test(s))return false
    const task=s.split(/\b(?:same (?:standard|rigor)|comparable to|as good as|like customer facing)\b/)[0]
    return client.test(task)||i>0&&clientDiscovery(sentences[i-1])
  })
  const delivery=has(/\b(?:project management|project manager|program management)\b/)&&
    has(/\b(?:milestones?|project plans?|work plans?|schedules?|timelines?|workstreams?|project pipeline|resource plans?)\b/)
  const analyticsOwner=has(/\b(?:analytics|data) product (?:ownership|roadmaps?|strategy|development)\b/)||
    owns(/\b(?:prioritiz\w*|roadmap\w*|lifecycle)\b/,/\banalytics (?:products?|use cases)\b/)
  const dataScope=owns(/\b(?:prioriti[sz]|gather|defin|document)\w*\b/,/\brequirements for (?:the )?data products?\b/)
  const dataService=owns(build,/\b(?:data quality|data freshness|data integration|reporting integration|data sharing)\b/)&&
    has(/\b(?:reporting|analytics)\b/)&&has(/\b(?:product roadmap|own the backlog|rolling roadmap|product strategy)\b/)
  const handsOn=has(/\b(?:software developer|writing (?:or reviewing )?code|write code|hands on coding)\b/)&&
    has(/\b(?:databases?|data pipelines?|data engineering)\b/)&&has(/\b(?:automation|integrations?)\b/)
  const product=dataScope||analyticsOwner||dataService||handsOn&&has(/\b(?:product lead|roadmap|product manager)\b/)
  const discovery=has(/\b(?:data mining|overpayments?|false positives?|fraud detection|hypothesis testing)\b/)&&
    has(/\b(?:sql|python)\b/)&&has(/\b(?:research|patterns?|discovery|hypotheses|investigat\w*)\b/)
  const forecast=has(/\b(?:pipeline hygiene|pipeline health|pipeline reviews?|forecast accuracy|sales forecasts?)\b/)&&has(/\b(?:salesforce reporting|sales reporting|funnel performance|forecasting cadences?)\b/)
  const commercial=has(/\b(?:commissions?|sales compensation|deal desk|quota attainment)\b/)&&has(/\b(?:pricing models?|deal pricing|sales productivity|sales performance|commercial analyses)\b/)
  const reporting=owns(build,/\b(?:dashboards?|visualizations?|scorecards?)\b/)&&
    has(/\b(?:client reporting|revenue cycle|tableau dashboards?|power bi dashboards?|self service reporting)\b/)
  const integration=owns(/\b(?:own\w*|manag\w*|prioritiz\w*)\b/,/\b(?:backlogs?|user stories)\b/)&&has(/\b(?:integrations?|connectors?)\b/)
  return {text,parts,solutions,delivery,product,aiProduct,discovery,forecast,commercial,reporting,integration}
}
