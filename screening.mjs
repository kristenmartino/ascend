import {usQuestion} from './us-work.mjs'
export const needsScreen=target=>['greenhouse','lever'].includes(target?.provider)
export const recoverable=job=>job?.dispatch?.state==='manual'&&['questions','changed'].includes(job.dispatch.reason)
export const screenTime=60*60*1000
export function currentProof(proof,now=Date.now()){
  return !!proof&&typeof proof.digest==='string'&&/^[a-f0-9]{64}$/.test(proof.digest)&&
    Number.isFinite(proof.at)&&proof.at<=now+30000&&now-proof.at<screenTime&&Array.isArray(proof.answers)&&
    proof.answers.length<=40&&proof.answers.every(a=>typeof a==='string'&&a.trim()&&a.length<=2500&&!a.includes('\0'))&&
    new TextEncoder().encode(JSON.stringify(proof.answers)).length<=3000
}
// Only this complete documentation prompt uses acceptance criteria as an
// example. Any added clause or choice still goes through the personal-step check.
const processPrompt='describe your experience translating complex business processes or operational needs into functional system requirements. '+
  'what types of documentation have you created (e.g., user stories, workflows, data mappings, acceptance criteria)?'
export function privateStep(label){
  if(typeof label==='string'&&label.trim().replace(/\s+/g,' ').toLowerCase()===processPrompt)return false
  return /\b(agree|consent|acknowledg\w*|privacy|arbitration|acceptance|certif(?:y|ication of accuracy)|signature|sms|text messages?|background check|attest\w*|authorize (?:us|the|a)|personal data|applicant.s statement|terms of use|terms and conditions|disability|veteran|racial|race|ethnic\w*|gender|pronouns?|sexual orientation|religion|social security|passport|birth date|date of birth|national id|medical|accommodations?|tax id|bank account|password|verification code|captcha|credit card)\b/i.test(label)
}
export function reusableKey(q,job=null){
  if(!q||q.personal||q.blocked||privateStep(q.label))return ''
  const t=q.label.toLowerCase().replace(/\*/g,'').replace(/\s+/g,' ').trim()
  if(q.kind==='dial')return 'phone-country'
  if(q.kind==='city'||/^(?:current )?(?:location \(city\)|city|current city)$/i.test(t))return 'city'
  if(/^(?:please (?:provide|share) (?:your )?)?(?:your )?linkedin(?: profile)?(?: url| link)?[.?:]?$/.test(t))return 'linkedin'
  const work=usQuestion(job,q)
  if(work)return work
  // Compatibility for tab-only clients without a job. Live forms always
  // pass the posting so a US answer cannot follow a generic question abroad.
  if(!job&&/^will you now or in the future require sponsorship[?]?$/.test(t))return 'sponsorBoth'
  if(/^(?:what is |your )?(?:current company|preferred (?:first )?name|state of residence|which us state do you reside in)[?:.]?$/.test(t))return 'exact:'+t
  return ''
}
export function accepts(q,value){
  if(!q||typeof value!=='string'||!value.trim()||value.length>Math.min(q.limit||2500,2500)||q.personal||q.blocked||privateStep(q.label))return false
  if(q.choices?.length)return q.choices.includes(value)
  if(q.kind==='city')return value.includes(',')&&value.trim().length>=5
  if(q.kind==='url')return /^https:\/\/[^\s]+$/i.test(value.trim())
  if(q.kind==='number')return /^\d+(?:\.\d+)?$/.test(value.trim())
  return ['text','textarea','tel','email'].includes(q.kind)
}
export function reuseAnswers(report,bank,job=null){
  const out={...report,answers:[...report.answers]}
  let added=0
  out.questions.forEach((q,i)=>{
    const k=reusableKey(q,job)
    if(k&&!report.edited?.[i]&&!out.answers[i]&&accepts(q,bank[k])){out.answers[i]=bank[k];added++}
  })
  return {report:out,added}
}
export function screenStatus(check){
  if(check?.reason)return {issue:check.message||'This form needs review on the employer site.'}
  if(!check?.screen||!Array.isArray(check.questions))return {issue:'Check the employer form before selecting this role.'}
  if(Date.now()-check.at>=screenTime)return {issue:'Check the form again. The last check is over an hour old.'}
  if(check.blocked)return {issue:check.blocked}
  const remaining=check.questions.filter((q,i)=>!accepts(q,check.answers[i])).length
  if(remaining)return {issue:remaining+' required '+(remaining===1?'answer':'answers')+' missing. Review the questions below.'}
  const proof={digest:check.digest,at:check.at,answers:check.answers}
  if(check.questions.length!==check.answers.length||!currentProof(proof))return {issue:'Use the employer site for lengthy answers or recheck the form.'}
  if(check.questions.length&&!check.confirmed)return {issue:'Confirm these answers before selecting the job.'}
  return {proof}
}
