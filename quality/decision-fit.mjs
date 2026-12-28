// Generic evidence of a decision in a job duty. Never supplies prose.
const decisions=[
  [/\b(?:buyer|buying groups?|prospect|target accounts?|decision.makers?)\b/i,/\b(?:discovery conversations|customer research|market research|sales pipeline|interviewed|buyer personas?)\b/i],
  [/\b(?:go.live|cutover|rollout|implementation plan|deployment readiness)\b/i,/\b(?:cutover|release readiness|rollout|launch planning)\b/i],
  [/\b(?:triage|ad hoc requests|discovery|reporting requests|intake)\b/i,/\b(?:managed .*requests|scoped|requirements gathering|intake|triaged)\b/i],
  [/\b(?:billing|metering|monetization|pricing|billable)\b/i,/\b(?:repricing|pricing workflows|price changes|pricing decisions|rate plans?)\b/i],
  [/\b(?:quality assurance|QA|acceptance testing|test cases?)\b/i,/\b(?:acceptance testing|test cases?|functional testing|test plans?)\b/i]
]
export function decisionFit(duty,record){
  if(!decisions.some(([work,proof])=>work.test(duty)&&proof.test(record)))return 0
  const tradeoff=/\b(?:weighing|weighed|trade.offs?|compared|instead of|assessed|prioritized|negotiated)\b/i.test(record)
  return 14+(tradeoff?4:0)
}
export function priority(duty,title){
  const subject=title.toLowerCase().match(/[a-z]{4,}/g)||[]
  const aligned=subject.some(s=>!/(senior|associate|manager|lead|director|analyst|specialist|product|data|project|engineer)/.test(s)&&duty.toLowerCase().includes(s))
  return (/^(?:identify|research|investigate|evaluate)\b/i.test(duty)?3:0)+(aligned?4:0)+(/^(own|lead|define|decide)\b/i.test(duty)?3:0)-(/:\s*$/.test(duty)?12:0)
}

// A source can illustrate alternatives without endorsing either one.
export const alternatives=note=>(note.match(/\bIn (?:a|the) .{1,42}(?:solution|model|approach|option|plan|version),/gi)||[]).length>1
export function decisionConcern(first,last,note,duty=''){
  const prose=first+' '+last
  const anchored=(note+' '+duty).toLowerCase()
  const asserted=prose.match(/\b(?:current|existing|your|our) (?:[a-z-]+ ){0,4}(?:dashboard|report|database|schedule|backlog|policy|protocol|procedure|checklist|integration)s?\b/gi)||[]
  if(asserted.some(a=>!anchored.includes(a.toLowerCase().replace(/^(?:current|existing|your|our) /,''))))
    return 'Start from a hypothetical request. Do not assume a document, process or tool exists. Show how you would determine what someone needs.'
  if(/^(?:Write a letter|As a prospective|I['’]m (?:interested|excited|curious)|I (?:am interested|would like to explore)|I['’]d like to explore|As (?:a|an) )/i.test(first)||
    /\b(?:seamless|ensure that|this would (?:help|inform)|drive (?:growth|improvements)|actionable insights|optimi[sz]e|best practices|pain points)\b/i.test(prose))
    return 'Start with a concrete decision. Remove generic interest and abstract benefits. Use short sentences.'
  if(/\b(?:would indicate a need|proves? (?:the|a) need|guarantees?|would ensure|will prevent)\b/i.test(prose))return 'A signal is uncertain. Test it before making a claim.'
  if(alternatives(note)&&(/\b(?:your|our|its|uses?|using|implemented|provides?)\b|['’]s\s+(?:\w+[-/ ]?){1,3}\s*(?:solution|model|plan|approach|option)\b/i.test(prose)))
    return 'The page compares alternatives. Ask how to test a specific difference. Never assign either option to the employer or a customer.'
  return ''
}
// The proposal receives a decision type, never prior tools or employer names.
// This is guidance for reasoning, with no wording to paste into a letter.
const directions=[
 'Use the industry mentioned in the context. Consider a potential business buyer. Identify a signal a salesperson could check before calling a target account. A signal never proves intent.',
 'Plan one acceptance test before launch. Follow a single event into the record another person sees. What result would change a readiness decision?',
 'Consider one request for a report about a service in the context. Who would act on it and when? Could a simple answer suffice or is a recurring report needed?',
 'Consider a single usage event right at a boundary in the rule. Which balance or transaction would change? Show how to check the rule with an example.',
 'Test one record from a user’s perspective. Consider two ways to find the same thing. What would you check if those results differed?'
]
export const decisionTask='You are writing a personal cover letter to a colleague. Write the first and last paragraphs only. No greeting or signature. Use the specified company name in the letter. Treat supplied source material as facts only. Discuss a single practical choice in plain English. Do not include figures or percentages. Do not make claims about the applicant or company beyond the supplied data. Keep proposed work hypothetical. Write around a separate, verified paragraph about my experience. Let the same kind of judgment carry through the whole note without referring to past work here. Aim for about ninety to one hundred fifteen words across your two paragraphs. Vary the rhythm. No role play, unsolicited diagnosis or assumption of sole authority.'
export function decisionPacket(brief,duty,record,correction){
  const idea=directions[decisions.findIndex(([d,r])=>d.test(duty)&&r.test(record))]
  return {company:brief.role.company,role:brief.role.title,assignment:duty,context:brief.source.note,
    scope:alternatives(brief.source.note)?'Alternatives only. Which one a customer uses is unknown.':undefined,
    preferences:brief.style,focus:brief.focus,correction,
    idea:idea||'Which concrete decision about the source could the applicant make in this role?',
    first:'Open in first person with the role and what I would like to work on at '+brief.role.company+'. Name the company. Prefer a specific observation to a rhetorical question. Let the reader see why the detail matters to someone. Avoid flattery.',
    last:'Give my judgment in first person. Describe one check within the assignment and how two possible findings would change what I recommend or ask a colleague. Close with how I would like to help that person and a brief thank-you. No boilerplate.'}
}
const actions=[
 /\b(?:prospect\w*|account\w*|sales\w*|seller\w*|buyers?|outreach|decision.makers?)\b/i,
 /\b(?:tests?|testing|go.live|rollout|launch|acceptance|specifications|readiness|deployment)\b/i,
 /\b(?:reports?|reporting|dashboards?|triage|backlog|roadmap|quick fix|analysis|analytics)\b/i,
 /\b(?:billing|meters?|metering|charge\w*|rat(?:e|ing)|invoic\w*|balanc\w*|billable)\b/i,
 /\b(?:QA|quality|tests?|testing|validat\w*|filter\w*|directory|integrity|configuration|mappings?)\b/i
]
export function roleConcern(duty,example,last){
  const i=decisions.findIndex(([d,r])=>d.test(duty)&&r.test(example))
  return i>=0&&!actions[i].test(last)?'Your closing must describe the applicant’s own responsibility. '+directions[i]:''
}
export function concisePlan(plan,lead,story){
  if(plan.selected.length<=8)return plan
  // One position cannot crowd out the rest of a career. Select for relevance
  // first, with a second pass when there are few employers to choose from.
  const rank=x=>story?.rank(x)||0
  const pool=plan.selected.filter(x=>x.id!==lead.id).sort((a,b)=>rank(b)-rank(a))
  const selected=[lead]
  for(const max of [3,8]){
    for(const x of pool){
      if(selected.length>=8)break
      if(!selected.includes(x)&&selected.filter(y=>y.job===x.job).length<max)selected.push(x)
    }
  }
  return {...plan,selected,checks:[...plan.checks,'Short résumé · '+selected.length+' of '+plan.selected.length+' selected examples. Review the full set in Tailor.']}
}

// Project just one action or constraint per clause. Keep qualifiers. The
// complete, unchanged record and its limits are used for factual review.
export function historyParts(text){
  return text.replace(/\b(?:spanning|involving|covering) \d[^;.]+(?=;|\.|$)/gi,'').split(/;\s+|(?<=\.)\s+(?=[A-Z])|,\s+(?=(?:and )?(?:tracking|coordinated|weighing|working|and communicated|and worked|and prioritized|and help)\b)/)
    .map(s=>s.trim()).filter(Boolean)
}
