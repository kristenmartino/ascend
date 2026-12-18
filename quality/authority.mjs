// Review grants of authority even when the applicant isn't the grammatical
// subject. Keep the actor, permitted use and duration attached to the grant.
const decision=/\b(?:approved|authori[sz]ed|cleared|signed off|granted permission|permission to|authority to)\b/
const signature=/\b(?:signed|countersigned|signatur(?:e|es)|signatory)\b/
const delegation=/\b(?:can|may) (?:approve|authorize|use|appoint|delegate|assign|sign)\b/
const joint=/\b(?:and (?:by )?(?:me|myself|i)|(?:me|myself|i) and|jointly|co-signed|alongside me|together with me)\b/
const extension=/\b(?:continu(?:ed|ing|es) (?:to|through|until|after|beyond)|extend(?:ed|ing|s) (?:to|through|until|after|beyond)|from then on|for the rest of|throughout|beyond)\b/g
const outlets=/\b(?:intranet|internet|online|website|publication|public release|distribution|installation|implementation|deployment|production|social media|broadcast|commercial use|resale|external use|public use|public display|public viewing)\b/g
export const authorityClaim=claim=>decision.test(claim)||signature.test(claim)||delegation.test(claim)

export function expandedAuthority(prior,claim,limits){
  if(!authorityClaim(claim))return false
  if(signature.test(claim)){
    if(/\bmy signature\b/.test(claim)&&!(/\bi (?:\w+ ){0,3}(?:signed|countersigned|signing authority)\b|\bmy signature\b/.test(prior)))return true
    if(/\b(?:solely|only) as a witness\b/.test(prior)&&/\bi signed\b/.test(claim)&&!claim.includes('as a witness'))return true
    const principal=/\bon behalf of (.+?)(?=[,.;]|$)/.exec(claim)
    if(principal&&!prior.includes(principal[0]))return true
    if(prior.includes('i countersigned')&&/\b(?:adding|adding on|with) (?:his|her|their) signature to mine\b/.test(claim))return true
  }
  // Explicitly retained rights cannot be passed on to another actor.
  for(const limit of limits){
    const sole=/\bonly i (?:may|can|could) (\w+)/.exec(limit)
    if(sole&&[...claim.matchAll(/\b(\w+) (?:may|can|could) (\w+)/g)].some(([,actor,verb])=>actor!=='i'&&verb===sole[1]))return true
    const purpose=/^use .+? for (\w+)/.exec(limit)
    if(purpose&&delegation.test(claim)&&!claim.split(/\W+/).includes(purpose[1]))return true
  }
  const granted=/\bauthori[sz]ed me to (\w+)/.exec(claim)
  if(granted&&!prior.includes('to '+granted[1]))return true
  if(!decision.test(claim))return false
  // Never treat a restriction mentioning a channel as a grant to use it.
  if((claim.match(outlets)||[]).some(word=>!(prior.match(outlets)||[]).includes(word)))return true
  const scope=claim.slice(claim.search(decision))
  const approval=prior.slice(Math.max(0,prior.search(/\b(?:approved|approval|permission|authority|authori[sz]ed|cleared|signed off)\b/)))
  if((scope.match(extension)||[]).some(word=>!approval.includes(word)))return true
  const actors=scope.split(/\b(?:before|after|when|because|once)\b/)[0]
  return joint.test(actors)&&!joint.test(approval)
}
