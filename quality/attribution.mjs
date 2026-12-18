import {pairedDenial} from './phrasing.mjs'

// Small, conservative vetoes for assignments that a shared vocabulary
// cannot prove. Work solely within the same cited item and its exclusions.
const date=String.raw`\d{1,2} (?:january|february|march|april|may|june|july|august|september|october|november|december)(?: \d{4})?`
function transferredDate(source,claim){
  const leading=new RegExp('^on ('+date+'),? i (?:sent|forwarded|distributed|delivered|published|released)\\b').exec(claim)
  if(leading){
    const clauses=source.split(/[.;]/).filter(s=>s.includes('on '+leading[1]))
    if(clauses.length&&!clauses.some(s=>/\bi (?:sent|forwarded|distributed|delivered|published|released)\b/.test(s)))return true
  }
  // The invitation date and the actual attendance date can both occur in
  // the evidence. They are not interchangeable.
  const attended=new RegExp('\\bi attended (?:the )?('+date+')').exec(claim)
  if(attended&&source.includes('on '+attended[1])&&/\binvited\b/.test(source)&&/\bdeclined\b/.test(source)&&
     !new RegExp('\\battended [^.;]*?on '+attended[1]+'\\b').test(source))return true
  return false
}

export function attributionConflict(source,limits,claim){
  if(transferredDate(source,claim))return true
  if(/\b(?:declined|turned down|refused)\b/.test(source)&&
     /\b(?:took (?:it|the role) on|accepted (?:it|the role)|took over|stepped into the role)\b/.test(claim)&&
     !/\b(?:accepted|took over|assumed)\b/.test(source))return true
  for(const s of limits){
    if(/\b(?:did not (?:collect|gather)|never (?:collected|gathered))\b/.test(s)&&
      /\bi (?:personally )?(?:collected|gathered)\b/.test(claim))return true
    if(/\b(?:no role in (?:selecting|choosing)|did not (?:select|choose))\b/.test(s)&&
      /\b(?:i (?:selected|chose)|help(?:ed|ing) (?:to )?(?:select|choose))\b/.test(claim))return true
    // "Neither ... nor ..." excludes both actions. Do not interpret the
    // second one as permission to do the work.
    const pair=/\bi neither (\w+) [^.;]+? nor (\w+)\b/.exec(s)
    if(pair&&!claim.includes(pair[0])){
      for(const verb of pair.slice(1)){
        const root=verb.replace(/ed$/,'')
        if(new RegExp('\\b'+root+'(?:ed|ing)\\b').test(claim)&&
          !new RegExp('\\bwithout '+root+'ing\\b').test(claim))return true
      }
    }
  }
  return false
}

// A fronted date must stay with its actor and verb. Resolve “it” only
// when there is one preceding document, never across multiple objects.
export function sameDatedAction(source,claim){
  const transfer=new RegExp('^i (?:sent|submitted|forwarded) ((?:my|the|a) (?:draft|report|proposal|plan|letter|summary|application)) on '+date+'\\. (the [a-z ]+) (published|distributed|approved|reviewed|released|forwarded) it on ('+date+')$').exec(source)
  if(!transfer)return false
  const [,object,actor,action,when]=transfer
  return claim==='on '+when+' '+actor+' '+action+' '+object||claim==='on '+when+', '+actor+' '+action+' '+object
}


// Specifying reports or mappings doesn't establish who built the deliverable.
// Keep this veto scoped to the objects excluded in this particular record.
export function implementationConflict(e,claim,preceding=''){
  const build=/\b(?:built|developed|implemented|created|constructed|deployed|programmed|coded|building|developing|implementing|creating)\b/
  if(!build.test(claim))return false
  // If the record explicitly separates the specification from delivery,
  // swapping in a different deliverable cannot establish who built it.
  // Exact approved statements remain subject to the caller's source check.
  if(/\bspecified by (?:her|him|them), built by others\b/i.test(e.others||'')){
    if(/\bbuilt (?:the )?(?:[a-z]+ ){0,3}(?:reports?|dashboards?|models?|etl|pipelines?)\b/.test(claim))return true
    // Passive credit must preserve both the deliverable and the builder.
    // Only match a complete source clause and a standalone restatement.
    if(/\b(?:reports?|dashboards?|models?|etl|pipelines?) (?:was|were) built\b/.test(claim)){
      const credit=/(?:^|; )reports specified by (?:her|him|them), built by others\.$/i
      return claim!=='the reports were built by others'||!credit.test(e.others)
    }
  }
  const restrictions=[e.others,...(e.limits||[])].filter(s=>typeof s==='string')
    .flatMap(s=>s.toLowerCase().split(/[.;]/))
    .filter(s=>/\b(?:never|did not|didn't|no credit for|built by others|implemented by others|other (?:engineers|members|teams)|engineers built|developers built)\b/.test(s))
  // A separate sentence can transfer the same work via "I built them"
  // or "it was developed by us". Never assign the pronoun to a new
  // deliverable just because another source was cited.
  const indirect=/\b(?:i|we)\b.*\b(?:built|developed|implemented|created|constructed|deployed|programmed|coded|building|developing|implementing|creating) (?:it|them|those|these|that|both)\b/.test(claim)||
    /\b(?:it|they|these|those|both)\b.*\bby (?:me|us|our team)\b/.test(claim)
  const objects=[/\bdashboards?\b/,/\bmodels?\b/,/\betl\b/,/\bpipelines?\b/]
  // An exact pair of independently sourced denials asserts no report work.
  if(!pairedDenial(e.limits||[],claim))objects.push(/\breports?\b/)
  return objects.some(noun=>(noun.test(claim)||indirect&&noun.test(preceding))&&restrictions.some(r=>noun.test(r)&&
    /\b(?:build|built|develop|developed|create|created|implement|implemented)\b/.test(r)))
}
