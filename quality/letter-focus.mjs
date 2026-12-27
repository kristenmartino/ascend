import {objectScore} from './letter-scene.mjs'
// Rank by the work in the posting. Break close ties in a batch without
// sending one company's name, prose or evidence choices to another session.
const terms=text=>new Set((text.toLowerCase().match(/[a-z]{3,}/g)||[])
  .map(w=>w.replace(/(?:ing|ed|s)$/,''))
  .filter(w=>!/^(?:the|and|for|with|that|this|you|your|our|they|their|from|team|work|support|manage|role|into|about|more|will|how|what|who|why|when|would|could|have|are|business|process|company|customer|client|example|other|across|can|using|use|which|than|where|through|also|job|help|ensure|strong|new|within|provide|include|able)$/.test(w)))
const count=(a,b)=>[...a].filter(w=>b.has(w)).length
export function focusChoices(pairs,examples,used){
  return pairs.map(pair=>{
    const best=pair.choices[0].score
    const close=pair.choices.filter(c=>c.score>=best*0.8&&c.score>0)
    const unused=close.filter(c=>!used.has(c.key))
    const choices=unused.length?unused:close.length?close:pair.choices
    return {...pair,choices,score:pair.score-(unused.length?0:Math.min(2,best/4))}
  }).sort((a,b)=>b.score-a.score).slice(0,5).map(pair=>({...pair,
    examples:pair.choices.map(c=>examples.find(e=>e.key===c.key))}))
}

// A job-specific overlap is necessary but does not establish a fact.
// A dated note may concern a staffing agency and never identifies its client.
export function letterConcern(text,company,work,detail=''){
  const context=(work+' '+detail).toLowerCase()
  const content=terms(text.replaceAll(company,''))
  const keyTerms=terms(work+' '+detail)
  for(const w of ['review','collaborate','need','use','understand','develop','include','provide','improve','create','product','new','project','problem','approach','information'])keyTerms.delete(w)
  // Company nouns alone do not show that the proposed work belongs to this role.
  const brand=terms(company)
  const taskWords=new Set([...terms(work)].filter(w=>keyTerms.has(w)&&!brand.has(w)&&
    !/^(?:major|across|both|own|role|team|end|assignment|pillar|include|follow|help|responsible|etc|provide|opportunitie|within|someone|needed|create|coordinat|support|part|includ|process|deliver|manage)$/.test(w)))
  const deliveryPhrase=/\b(?:deployments?|launch(?:es)?|go[ -]live|roll[ -]?outs?|cutovers?)\b/i
  const deliveryMatch=deliveryPhrase.test(work)&&deliveryPhrase.test(text.replaceAll(company,''))
  if(detail&&taskWords.size>=3&&!count(content,taskWords)&&!deliveryMatch)
    return 'Use the actual work of the job. Name a responsibility from the assignment and connect the company detail to that responsibility.'
  const related=count(content,keyTerms)
  if(keyTerms.size&&!related)return 'Connect the proposal to a particular responsibility in the posting.'
  for(const sentence of text.split(/(?<=[.!?])\s+/)){
    if(/\b(?:fails?|breaks?|incorrectly|incorrect|delayed|errors?|missing|missed|overcharged|struggling|struggles?|stranded|frustrated|unable|discrepanc(?:y|ies))\b/i.test(sentence)&&
      !/\b(?:if|suppose|imagine|say|could|can|might|may|would|should|perhaps|what happens|consider)\b|[?]|['’]d\b/i.test(sentence)&&
      !context.includes(sentence.toLowerCase()))return 'Keep the possible failure hypothetical. Do not describe an incident as fact.'
  }
  if(/\b(?:without (?:their |your )?consent|privacy violation|without permission|unauthori[sz]ed disclosure|supposed to be|unexpected (?:bill|invoice|charge)|already checked in|assumed to be|was promised)\b/i.test(text))
    return 'Do not infer a policy, promise, incident or compliance issue. Describe your own proposed work.'
  if(/\b(?:you|a \w+|an \w+) (?:receives?|received|discovers?|discovered|complains?|complained|finds|found|noticed|was charged|lost|has lost)\b/i.test(text)&&
    !/\b(?:if|suppose|imagine|might|would|could)\b/i.test(text))
    return 'No invented event. Speak in first person about the decision you would make.'
  const assumptions=text.match(/\b(?:high volumes?|large volumes?|rapid growth|rapidly growing|at scale|thousands|large (?:team|division|department)|highly regulated|mission statement|existing (?:[a-z-]+ ){0,4}(?:apis?|platforms?|databases?|vendors?|architectures?|systems?|infrastructure)|legacy (?:software|platform|system)|vendor claims?|global operations?|industry leader|market leader)\b/gi)||[]
  if(assumptions.some(s=>!context.includes(s.toLowerCase()))||
    /\b(?:implies|indicates that your|you (?:currently|already|rely on|struggle|have been)|your (?:existing|current|proprietary)|given your|must be dealing with)\b/i.test(text))
    return 'Drop assumptions about the employer. Present a possible situation with a conditional.'
  if(/\b(?:staffing|recruiting|our client|on behalf of|client of ours)\b/i.test(work)&&
    /\b(?:your client|the client|end client)(?:['’]s| (?:uses|has|runs|operates))\b/i.test(text))
    return 'Do not attribute agency facts or tooling to a client.'
  if(/\b(?:game.changer|previously impossible|root cause of the (?:issue|problem)|approach the task|caught my attention|actionable insights|data.driven decisions|streamlin\w* (?:the |your )?process|re.prioritiz\w* (?:the )?priorit\w*|I['’]d care about|our research|might struggle|root cause of the (?:issue|problem)|prevent similar (?:issues|errors)|potential revenue loss|change my mind|run a check|check to verify|would first review|I notice|I wonder how|makes me wonder|aligns with|my (?:skills|experience) (?:will|would)|stakeholder coordination|ensure that all|seamlessly|leverage my|look forward to discussing)\b/i.test(text))
    return 'Drop the stock language. Show a decision and its effect on a specific person.'
  // A relevant example can describe the work in different words. The
  // independent review sees the duty and judges that relationship.
  if(detail&&keyTerms.size&&terms(detail).size>=3&&!count(content,terms(detail)))
    return 'Give one concrete detail from the supplied company source a role in the proposal.'
  if(text.split(/(?<=[.!?])\s+/).some(s=>s.trim().split(/\s+/).length>43))
    return 'Split long sentences into short, direct thoughts.'
  return ''
}

// Reward a real decision in the employment record when it matches a duty.
// These links are ranking signals. None supplies wording or a qualification.
const bridges=[
  [/\b(?:acceptance test\w*|launch\w*|test cases?)\b/i,/\b(?:led user acceptance|designed .*test cases|validated|acceptance criteria)\b/i],
  [/\b(?:prioriti[sz]\w*|trade.?offs?|unit economics|product strategy|roadmap)\b/i,/\b(?:weighing|weighed|trade.?off|instead of|prioriti[sz]ed)\b/i],
  [/\b(?:pipeline|sales performance|sales planning|quota)\b/i,/\b(?:bookings|quota|sales pipeline|sales reporting)\b/i],
  [/\b(?:data integrity|system issues|root causes?|integrations?)\b/i,/\b(?:investigated|troubleshot|diagnosed|reconciled)\b/i],
  [/\b(?:business processes|current and future|process mapping)\b/i,/\b(?:mapped|map current|process mapping)\b/i]
]
export function evidenceFit(duty,detail,text){
  const match=bridges.some(([d,e])=>d.test(duty)&&e.test(text))
  const domain=/\b(?:claims|utilization|patients?|clinical|healthcare)\b/i
  const health=domain.test(detail)&&domain.test(text)&&/\b(?:study|statistical|analysis|research|data integrity|analyses)\b/i.test(duty)
  return (health?12:0)+(match?10:0)+objectScore(duty,detail,text)
}

// Only use whole skill labels supported by the actual lead evidence.
// Keep the foundation title available in the trace.
export function skillHeading(skills,lead,work){
  const words=terms(work)
  const candidates=skills.filter(s=>s.links.includes(lead.id)&&s.basis!=='portfolio'&&s.label.length<=55&&!/^(?:[A-Za-z]+(?:[A-Z][a-z]+)+|[A-Z]{2,}) \(/.test(s.label)&&!/[|•\n]/.test(s.label))
    .map(s=>({label:s.label,rank:count(terms(s.label),words)})).filter(x=>x.rank)
    .sort((a,b)=>b.rank-a.rank||a.label.length-b.label.length)
  const picked=candidates.slice(0,2).map(x=>x.label)
  return picked.join('  •  ').length<=82?picked.join('  •  '):picked[0]
}
