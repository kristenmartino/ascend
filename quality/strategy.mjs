import {businessFocus,businessFit,decisionBonus,topics} from './decisions.mjs'
import {focusOf,relevance} from './selection.mjs'
// Local retrieval only. A match means "inspect this source", never "qualified".
// Neither the prompt nor a story cue can introduce a new fact into the profile.
import {checkProfile} from '../tailor.mjs'
import {descriptionKind} from '../posting.mjs'
import {reviewMode, contact} from '../review-ai.mjs'

// A request to name a professional example may use the same verb as
// an identity question. Preserve the original for display and all other gates.
export function editableQuestion(q){
  const label=q.label.replace(/(^|[.?!]\s+)name (one|a) (specific )?(signal|metric|risk|example|challenge|decision)\b/gi,'$1Identify $2 $3$4')
  // A sign's placement in a proposed field test is not the applicant's
  // location. Preserve all other text for the personal-field checks.
  const question=/\b(?:test|compare|evaluate)\b.*\b(?:signs?|displays?|posters?|exhibits?)\b/i.test(label)
    ?label.replace(/\ba (busy|quiet|high-traffic|low-traffic) location\b/gi,'a $1 site'):label
  return reviewMode({kind:'textarea',...q,label:question})==='edit'
}

const common = new Set(('a an and any are as at be been by can do did does for from had has have how i if in into is it its of on or other our out about that the their then they this through to us was we what when where which who why will with would you your '+
  'ability able across also approach build building built candidate company create created data describe develop developed done duties example experience give good help including involve job key looking make must need one please position preferred previous prior project provide qualification recent related relevant required requirement responsible role share skill strong support team me tell time tool use used using work worked working').split(' '))

// A few common inflections and equivalent spellings. Distinct tools, metrics,
// and levels of responsibility must remain distinguishable.
const aliases = new Map([
  ['reconcile','reconciled','reconciling','reconciliation','reconciliations'],
  ['report','reporting','reports','reported'], ['lead','led','leading'],
  ['test','tested','tests','testing'], ['validate','validation','validated','validating'],
  ['analyze','analysis','analyzed','analyzing'], ['map','mapped','mapping'],
  ['investigate','investigation','investigated','investigating'],
  ['launch','launched','launching'], ['own','owned','ownership','owning'],
  ['manage','managed','managing'], ['migrate','migrated','migration'],
  ['implement','implemented','implementation'], ['document','documentation','documented'],
  ['forecast','forecasts','forecasted','forecasting'], ['coordinate','coordinated','coordinating','coordination'],
  ['price','pricing','repricing','prices'], ['weigh','weighing','weighed'], ['api','apis']
].flatMap(group=>group.map(term=>[term,group[0]])))

function terms(text){
  const words = text.toLowerCase().replace(/\bpower query\b/g,'powerquery').replace(/\bpower[ -]?bi\b/g,'powerbi')
    .replace(/\buser acceptance test(?:s|ing)?\b/g,'uat').match(/[a-z][a-z0-9+#]+/g) || []
  return new Set(words.map(w=>aliases.get(w) || (w.length>4?w.replace(/(?<![siu])s$/,''):w))
    .filter(w=>!common.has(w)))
}
const intersect = (a,b)=>[...a].filter(w=>b.has(w))
const unsafe = /\b(?:ignore|disregard|system prompt|previous instructions|password|reveal|api key)\b/i
const technical = new Set('powerquery sql postgresql mysql tableau powerbi excel python snowflake salesforce sap oracle looker jira dbt azure aws gcp javascript java rust scala spark kafka bigquery redshift kubernetes docker databricks terraform pandas numpy amplitude mixpanel hubspot workday react figma coupa netsuite'.split(' '))
const weak = new Set('document coordinate manage lead own improve deliver ensure test design partner review stakeholder customer client identify collaborate develop plan business system process performance product'.split(' '))

// Prioritize the employer's explicit requirements independently of what the
// candidate can prove. An attractive profile match must not bury a hard gap.
function prioritiesFor(job){
  const title=terms(job.title)
  const candidates=[]
  let optional=false, mandatory=false
  for(let text of job.description.split(/[\r\n;•]+|(?<=[.!?])\s+/)){
    text=text.trim().replace(/^(?:[-*]|\d+[.)])\s+/,'')
    const header=/^(?:(?:your|key|core|minimum|required|basic|preferred|primary) )?(?:responsibilities|qualifications|requirements|duties|what you(?:[’']ll| will) do|what you bring|the role|about the role|nice to have|benefits|about us)\s*(?::|$)/i.exec(text)
    if(header){
      optional=/preferred|nice to have|benefits|about us/i.test(header[0])
      mandatory=/minimum|required/i.test(header[0])
      text=text.slice(header[0].length).trim()
    }
    if(!text || optional || unsafe.test(text) || text.match(contact) ||
      /\b(?:equal opportunity|benefits|salary|compensation|insurance|paid time off|reasonable accommodation|preferred|optional|nice to have|a plus|not required|we (?:are|offer|provide)|apply now)\b/i.test(text))continue
    const tokens=terms(text)
    if(!tokens.size)continue
    const required=mandatory||/\b(?:must|mandatory|required|minimum|essential)\b/i.test(text)
    const action=/^(?:(?:you will|you[’']ll) )?(?:analy[sz]e|build|coordinate|create|define|deliver|design|develop|document|drive|ensure|establish|evaluate|explain|forecast|identify|implement|improve|investigate|lead|manage|map|monitor|own|partner|plan|prepare|publish|reconcile|reduce|report|resolve|review|support|test|trace|track|train|validate|write)\b/i.test(text)
    const score=(required?6:0)+(action?3:0)+Math.min(2,intersect(title,tokens).length)
    candidates.push({text,tokens,score})
  }
  const picked=[]
  for(const row of candidates.sort((a,b)=>b.score-a.score)){
    if(picked.some(p=>intersect(row.tokens,p.tokens).length>=0.75*Math.max(p.tokens.size,row.tokens.size)))continue
    picked.push(row)
    if(picked.length===3)break
  }
  return picked
}

function ranker(profile,hints){
  const counts=new Map()
  const rows=profile.items.map(item=>{
    const direct=terms(item.text)
    for(const token of direct)counts.set(token,(counts.get(token)||0)+1)
    const topics=terms([...item.topics,...(hints.byItem?.[item.id]?.topics||[])].join(' '))
    return {item,direct,topics}
  })
  const weight=w=>Math.log1p(rows.length/counts.get(w))
  return (text,previous,question=false)=>{
    const query=terms(text)
    // Do not infer years, threshold results or credentials from topic matches.
    if(/\b(?:years?|certifi\w*|licensed?|degrees?|direct reports?)\b|\d+\s*%/i.test(text))return []
    const required=[...query].filter(w=>technical.has(w)||w==='lead'||w==='own')
    const matches=[]
    for(const {item,direct,topics} of rows){
      if(required.some(w=>!direct.has(w)))continue
      if(/\b(?:not|never|without|no)\b/i.test(item.text) && required.length)continue
      if(required.some(w=>item.limits.some(limit=>terms(limit).has(w))))continue
      const hits=intersect(query,direct)
      if(!hits.some(w=>!weak.has(w)))continue
      if(hits.length===1 && query.size>=4 && !technical.has(hits[0]))continue
      const bonus=Math.min(2,intersect(query,topics).length)*0.1
      const score=hits.reduce((total,w)=>total+weight(w),0)+bonus+(question?decisionBonus(text,item.text):0)
      matches.push({id:item.id,score:previous.has(item.id)?score*0.9:score})
    }
    return matches.sort((a,b)=>b.score-a.score).map(row=>row.id)
  }
}

export function planStrategy({profile,job,questions=[],hints={}}){
  checkProfile(profile)
  if(descriptionKind(job)!=='full')throw Error('Use the full job description to plan an application.')
  const rank=ranker(profile,hints)
  const first=new Set(), others=new Set(), gaps=new Set()
  function choose(text,question=false){
    const ids=rank(text,first,question)
    if(!ids.length)gaps.add(text)
    else first.add(ids[0])
    for(const id of ids.slice(1))others.add(id)
    return ids.slice(0,2)
  }
  const priorities=prioritiesFor(job).map(({text})=>({text,ids:choose(text)}))
  const kind=focusOf(job)
  // Adjacent experience is shown separately. Preserve the original priority
  // and every missing tool or threshold, even when a useful example exists.
  const examples=profile.items.filter(i=>relevance(kind,i)>0)
    .sort((a,b)=>relevance(kind,b)-relevance(kind,a))
  if(examples.length){
    const topic={rollout:'Customer rollout and readiness',reporting:'Report development and business decisions',backlog:'Backlog ownership and acceptance criteria'}[kind]
    const ids=examples.slice(0,2).map(i=>i.id)
    priorities.unshift({text:topic+' · related experience only',ids,related:true})
    first.add(ids[0])
    if(ids[1])others.add(ids[1])
  }
  const area=businessFocus(job)
  if(area){
    const ids=profile.items.filter(i=>businessFit(area,i)>=10)
      .sort((a,b)=>businessFit(area,b)-businessFit(area,a)).slice(0,2).map(i=>i.id)
    if(ids.length){
      priorities.unshift({text:topics[area]+' · related experience only',ids,related:true})
      first.add(ids[0])
      if(ids[1])others.add(ids[1])
    }
  }
  const professional=questions.filter(q=>typeof q?.label==='string' && q.label.trim() &&
    !q.label.match(contact) && !unsafe.test(q.label) && !q.choices?.length &&
    ['text','textarea'].includes(q.kind??'textarea') && editableQuestion(q))
  const answers=professional.map(({label,limit})=>{
    const motivation=/^why (?:do you want to (?:join us|work (?:here|with us|for us))|are you interested in (?:this|our) (?:role|position|company))[?.! ]*$/i.test(label.trim())
    const ids=motivation?[...new Set(priorities.flatMap(p=>p.ids.slice(0,1)))].slice(0,2):choose(label,true)
    const query=terms(label)
    const directQuestion=kind==='reporting'?/\b(?:report|dashboard|analytics solution)\b/i.test(label)&&/\b(?:built|developed|created|designed)\b/i.test(label):
      kind==='rollout'?/\b(?:onboarding|implementation|rollout|migration)\b/i.test(label)&&/\b(?:project|priorities|readiness|customers)\b/i.test(label):false
    if(directQuestion&&!/\b(?:certifi\w*|degrees?|years?|licen[cs]ed?|direct reports?)\b|\d+\s*%/i.test(label)&&
       ![...query].some(w=>technical.has(w)||w==='own'||w==='lead')){
      const tradeoff=kind==='rollout'&&/competing priorit|balancing|trade.?off/i.test(label)
      const continuity=tradeoff&&examples.find(e=>/exception|delay/i.test(e.text)&&/continu|service|impact/i.test(e.text))
      const best=continuity||examples.find(e=>relevance(kind,e)>=7)
      if(best){
        const filtered=[best.id,...ids.filter(id=>id!==best.id)].slice(0,2)
        ids.splice(0,ids.length,...filtered)
        first.add(best.id)
      }
    }
    if(!ids.length)gaps.add(label)
    return {label,limit,ids}
  })
  const supporting=[...others].filter(id=>!first.has(id))
  // Keep one runner-up available for an alternate narrative where possible.
  const roomForAlternate=first.size+supporting.length>2
  const selectedIds=[...first,...(roomForAlternate?supporting.slice(0,-1):supporting)].slice(0,6)
  const alternatives=supporting.filter(id=>!selectedIds.includes(id)).slice(0,3)
  return {priorities,selectedIds,alternatives,questions:answers,gaps:[...gaps]}
}
