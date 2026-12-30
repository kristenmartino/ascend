// Distinguish a design from analysis of records or an observed outcome.
// These checks complement the model audit. They never edit the applicant's prose.
const limited=/\b(?:synthetic|simulated|fictional|sample data|demo(?:nstration)?)\b/i
const explicit=/\b(?:synthetic|simulated|fictional|sample|demo(?:nstration)?)\b/i
const design=/^(?:[^.:]{1,46}: )?(?:built|designed|developed|created|defined|added|implemented|configured|wrote|specified|build|design|develop|define)\b/i
const observations=/\b(?:records?|visits?|patients?|encounters?|enrollees?|transactions?|enrollment|claims?|real.world|actual|production|live|adoption|clients?|customers?|users?|used by|deployed|processed|analy[sz]ed|investigated|tracked|identified|reconciled|detected|reduced|increased|improved|resolved|saved|found|flagged|measured|achieved|generated|calculated|managed|grew|raised|cut|lifted|served)\b|\d+[% ,]|[$€£]/i
const capability=text=>design.test(text)&&!observations.test(text)
export function scopeFits(text,source){
  if(!limited.test(source))return true
  if(/\b(?:real (?:patients?|clients?|customers?|data)|live (?:data|salesforce|crm)|in production|adopted by|used by (?:clients|customers|clinics))\b/i.test(text))return false
  return explicit.test(text)||capability(text)
}

// Flag positions only. Have the writer recast the entire sentence before
// review instead of deleting a qualifier from a claim that may need it.
export function designFeedback(bullets){
  if(!Array.isArray(bullets))return
  const positions=bullets.flatMap((b,i)=>typeof b?.text==='string'&&capability(b.text)&&explicit.test(b.text)?[i+1]:[])
  if(!positions.length)return
  return 'Independent bullet positions '+positions.join(', ')+' describe tool design. Rewrite as design only. Omit test-data provenance (synthetic, simulated or sample data) from those design sentences. Name the domain, what was built, and the check or decision it enables. No implied real data, adoption or realized results. For a demo, one demo label suffices. Preserve explicit data scope for actual analysis, quantities and outcomes.'
}
