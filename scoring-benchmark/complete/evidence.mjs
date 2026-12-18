// Negative controls only. This allowlist stands in for independently reviewed
// source bindings from Profile. The assessor cannot declare its own evidence valid.
// Never forward a rejected rating, raw citation or private explanation.
const rules={
  qualification_fit:['required-match'],
  interview_likelihood:['public-channel-age'],
  time_to_income:['start-and-payout'],
  compensation:['approved-pay'],
  career_alignment:['role-goal'],
  location_flexibility:['location-match'],
  differentiation:['preferred-match'],
  networking:['public-hiring-path']
}

export function projectClaims(proposal,verified) {
  const invalid=()=>{throw Error('Unrecognized fictional assessment')}
  const keys=Object.keys(rules)
  if (!proposal || typeof proposal!=='object' || Object.keys(proposal).length!==keys.length ||
      !keys.every(key=>Object.hasOwn(proposal,key))) invalid()
  const factors={},rejected=[]
  for (const key of keys) {
    const claim=proposal[key]
    factors[key]=null
    if (claim===null) continue
    if (!claim || typeof claim!=='object' || typeof claim.source!=='string' ||
        !Number.isInteger(claim.rating) || claim.rating<0 || claim.rating>100 ||
        Object.keys(claim).length!==2) invalid()
    const fact=verified.get(claim.source)
    if (fact?.approved!==true || fact.scope!=='base' || fact.rating!==claim.rating ||
        !rules[key].includes(fact.kind) || fact.current!==true) {
      rejected.push(key)
      continue
    }
    factors[key]={rating:claim.rating,reason:'Approved synthetic '+key,sources:[claim.source]}
  }
  return {factors,rejected}
}

// Fictional challenge inputs adapted from a separate Profile review. The
// public channel, pay basis and preferred evidence checks are supplied facts.
// They do not infer semantic validity from free text or perform Core eligibility.
export function evidenceControls(rankTrack) {
  const current={evidence:'reviewed',preferences:'mock',rubric:'evidence-controls',evaluator:'local'}
  const eligibility={identity:'unique',history:'clear',opening:'open',pipeline:'active',
    posting:'full',profile:'available',requirements:'clear'}
  const verified=new Map(Object.entries(rules).map(([key,[kind]])=>[key,
    {kind,approved:true,current:true,scope:'base',rating:key==='networking'?0:50}]))
  const proposed=Object.fromEntries([...verified].map(([key,{rating}])=>[key,{source:key,rating}]))
  const challenges=[
    ['networking',{scope:'private'}],
    ['interview_likelihood',{kind:'private-interview'}],
    ['compensation',{approved:false}], // W-2 contract with unverified benefits
    ['differentiation',{kind:'required-match'}],
    ['qualification_fit',{kind:'class-only'}],
    ['qualification_fit',{kind:'tested-not-owned'}],
    ['location_flexibility',{current:false}]
  ]
  for (const t of ['A','B']) {
    const evaluate=({factors})=>rankTrack([{id:'control',posting:'control-v1',eligibility,
      assessment:{id:'control',posting:'control-v1',...current,factors}}],t,current)
    const valid=projectClaims(proposed,verified)
    if (valid.rejected.length || evaluate(valid).ranked.length!==1) throw Error('Lost supported zero or midpoint')
    for (const [key,change] of challenges) {
      const changed=new Map(verified)
      changed.set(key,{...verified.get(key),...change})
      const clean=projectClaims(proposed,changed)
      const {ranked,held}=evaluate(clean)
      if (clean.rejected.length!==1 || clean.rejected[0]!==key || ranked.length ||
          held[0]?.reason!=='pending' || held[0]?.unknown?.[0]!==key)
        throw Error('Rejected evidence reached a completed rank')
    }
  }
  return {scenarios:challenges.length,tracks:2,falseClearances:0}
}
