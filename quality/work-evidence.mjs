import {contributionGuide,contributionReview} from './contribution.mjs'
import {metricGuide,metricReview} from './metric-judgment.mjs'
// Editorial direction only. No applicant facts, credentials or stock bullets.
export const strengths='Lead with a recurring strength that fits the duty. Show a decision and what someone can do or verify. Connect requirements to workflows, discrepancies to checks or test results to release decisions. When relevant and documented, use independent work to demonstrate distinct capabilities. Describe completed actions in the past tense. Only describe a project as ongoing if its cited record confirms that status. Avoid project lists. Describe direction of AI-assisted work only when documented. Establish what the person builds or owns before quoting results. Use a concrete choice and its consequence. Separate per-unit costs from total spending and estimates from observed savings. '+metricGuide+' '+contributionGuide
export const scope='Keep independent work distinct from industry experience. For design alone, omit incidental test-data detail in new prose. Keep synthetic data explicit when describing records, scale or results, or where omission could imply real use or industry experience. Preserve assistance and prototype limits. Never infer clients, adoption, deployments, outcomes or credentials.'
export const critique='Flag unsupported claims of ongoing work, substantive independent work overlooked in the résumé, project inventories and inferred specialties. Identify a sourced requirement, workflow, reconciliation, test or release decision and the capability it demonstrates. Distinguish intended use from observed results. Read the opening as a recruiter. Name the most important unmet duty, any stronger employment evidence buried below projects, and the one change most likely to clarify fit. Challenge impressive percentages without denominators, small benchmark changes without decision context and repeated examples. Never promote a project topic into a job title. '+metricReview+' '+contributionReview

// Rank supplied examples within the current independent role only. A topic,
// project name or restriction can never be rendered as an accomplishment.
const tasks=[
  /\b(?:requirements?|user stories|acceptance criteria|specifications?)\b/i,
  /\b(?:workflows?|process mapping|process flows?|approvals?|prioriti[sz]\w*)\b/i,
  /\b(?:reconcil\w*|discrepanc\w*|mismatches|data quality|exceptions?)\b/i,
  /\b(?:test(?:s|ed|ing)?|UAT|validat\w*|quality assurance)\b/i,
  /\b(?:rollouts?|releases?|launch readiness|go.live|deployment)\b/i,
  /\b(?:reporting|reports?|dashboards?|metrics?|drill.down)\b/i,
  /\b(?:forecast\w*|scenario (?:analysis|planning|modeling)|budget\w*)\b/i,
  /\b(?:costs?|cost optimization|spend(?:ing)?)\b/i,
  /\b(?:financial (?:analysis|data|statements|reports?|modeling)|finops)\b/i,
  /\b(?:sales pipeline|sales operations|market opportunities|pipeline risk)\b/i,
  /\b(?:direct\w*|guid\w*|supervis\w*|review\w*)\b[^.]{0,55}\b(?:AI.assisted development|AI.generated (?:code|changes|outputs))\b/i
]
const action=/\b(?:built|used|operate|approved|review|designed|defined|developed|implemented|directed|wrote|mapped|tested|validated|investigated|reconciled|created|reviewed|prioriti[sz]ed|coordinated|automated|led)\b/i
const concrete=/\b(?:checks?|flags?|compares?|investigat\w*|drill.down|edit\w*|adjust\w*|filters?|exceptions?|reject\w*|prevents?|trac\w*|verif\w*|choose|approv\w*)\b/i
function signals(text){
  // Ignore project headings and journalistic uses of the word reporting.
  const work=text.replace(/^[^:.!?\n]{1,60}:\s+/,'').split(/[.!?;\n]+/).filter(s=>action.test(s)&&
    !/\b(?:never|not|didn.t|no|would|planned|proposed|observed|shadowed)\b/i.test(s)).join('. ')
  const facts=/\b(news|journalism|media coverage)\b/i.test(work)?work.replace(/\breporting\b/gi,''):work
  return tasks.filter(t=>t.test(facts))
}

export function projectOrder(items,role){
  const duty=role.title+' '+role.description
  const employment=new Set(items.filter(i=>i.job!=='EMP-INDEPENDENT').flatMap(i=>signals(i.text)))
  const ranked=items.filter(i=>i.job==='EMP-INDEPENDENT').map(item=>{
    const matched=signals(item.text).filter(t=>t.test(duty))
    const recurring=matched.filter(t=>employment.has(t)).length
    return {item,matched,score:matched.length*2+recurring+Number(concrete.test(item.text))}
  }).filter(row=>row.matched.length)
  ranked.sort((a,b)=>b.score-a.score||(b.item.direct||0)-(a.item.direct||0))
  const covered=new Set(),result=[]
  for(const {item,matched} of ranked){
    if(!matched.some(t=>!covered.has(t)))continue
    result.push(item.id)
    for(const t of matched)covered.add(t)
  }
  return result
}
