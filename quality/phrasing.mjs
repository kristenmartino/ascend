// Equivalence is deliberately narrow. Compare whole phrases, never just
// their keywords. None of these functions infers facts from the posting.
const plain=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').replace(/\.$/,'')
const key=s=>plain(s).toLowerCase()
const action=/^(?:Analyzed|Arranged|Assembled|Assisted|Audited|Built|Calculated|Catalogued|Checked|Collected|Compared|Compiled|Conducted|Coordinated|Counted|Created|Cut|Designed|Developed|Documented|Drafted|Edited|Evaluated|Flagged|Found|Helped|Identified|Implemented|Inspected|Interviewed|Introduced|Investigated|Led|Maintained|Managed|Mapped|Matched|Measured|Modeled|Monitored|Organized|Planned|Prepared|Processed|Produced|Proposed|Recorded|Reconciled|Reduced|Reported|Reproduced|Researched|Reviewed|Ran|Scheduled|Separated|Supported|Tested|Tracked|Translated|Trained|Used|Validated|Verified|Wrote)\s/
export function firstPerson(text){
  const s=text.trim()
  if(/^(?:I|We) /.test(s))return s
  if(action.test(s))return 'I '+s[0].toLowerCase()+s.slice(1)
}

// Keep the original actor, unit, frequency, inclusivity and both bounds.
// Only exact equality after these substitutions can establish equivalence.
function bounds(s){
  return plain(s).replace(/\bno fewer than (?=\d)/gi,'at least ')
    .replace(/\bno more than (?=\d)/gi,'at most ')
    .replace(/\bon each of (\w+) (shift|day|week|month|year)s\b/gi,'per $2 over $1 $2s')
}
export function sameBounds(text,line){
  return /\b(?:at least|at most|no fewer than|no more than) \d/i.test(text)&&bounds(text)===bounds(line)
}

const pastToBase=new Map(Object.entries({
  approved:'approve',authorized:'authorize',built:'build',checked:'check',chose:'select',created:'create',
  decided:'decide',designed:'design',deployed:'deploy',issued:'issue',led:'lead',made:'make',managed:'manage',
  measured:'measure',owned:'own',published:'publish',ran:'run',selected:'select',signed:'sign',used:'use',verified:'verify'
}))
function denied(limits,verb,object){
  return !!verb&&limits.some(s=>key(s)==='i did not '+verb+' '+object)
}
export function pairedDenial(limits,line){
  const m=/^i neither (\w+) ([\w -]+) nor (\w+) ([\w -]+)$/.exec(key(line))
  return !!m&&denied(limits,pastToBase.get(m[1]),m[2])&&denied(limits,pastToBase.get(m[3]),m[4])
}

// A tool explicitly excluded by the source is not a tool the candidate
// used. Remove only the independently matched final denial and check the
// entire remaining sentence against the original evidence as usual.
export function separateDenial(limits,line){
  const m=/^(I [^;.!?]+) without (using|creating|issuing|approving|managing|publishing) ([\w -]+)\.?$/.exec(line)
  if(!m||/\bwithout\b/i.test(m[1])||/\b(?:and|or|but|while|after|before|which|except|until)\b/i.test(m[3]))return
  const verbs={using:'use',creating:'create',issuing:'issue',approving:'approve',managing:'manage',publishing:'publish'}
  if(denied(limits,verbs[m[2]],key(m[3])))return m[1]+'.'
}

// Split a compound uncertainty only when both objects are simple noun
// groups. Reject verbs, personal references, quantities and proper names.
const nouns=new Set(('independent laboratory field bench design product production systems software hardware project program partner release testing validation research operations technical analysis planning implementation deployment delivery development support management leadership forecasting reporting measurement training experience ownership responsibility skills').split(' '))
export function nounList(tail){
  if(tail!==tail.toLowerCase())return false
  const words=key(tail).split(' ')
  return words.length<=12&&words.every((w,i)=>w==='and'||w==='or'?i>0&&i<words.length-1&&nouns.has(words[i-1])&&nouns.has(words[i+1]):nouns.has(w))
}

// A recorded exclusion of the same credential can support "without a
// ... certification". The applicant's operation still needs its own check.
export function withoutCredential(text,limits,line){
  const m=/^(I [^,.;!?]+) without a ([a-z]+)ing certification( and (?:observed|watched) [^,.;!?]+\.)$/.exec(line)
  if(!m)return
  // The pronoun in the source must still refer to the same object.
  const source=/^I (\w+) (?:a|an|the) (?:[a-z]+ )?([a-z]+)( and observed [^,.;!?]+\.)$/.exec(text)
  if(!source||m[1]!=='I '+source[1]+' the '+source[2]||
    m[3].replace(/^ and watched /,' and observed ')!==source[3])return
  const verb=m[2].replace(/([bcdfgklmnprst])\1$/,'$1')
  if(limits.some(l=>[verb,verb+'e'].some(v=>key(l)==='i was not certified to '+v+' it')))
    return m[1]+m[3]
}

// A full negative passive, with the actor and object unchanged. Never
// rewrite an unknown observation or remove a date or "during" clause.
export function sameExclusion(limits,line){
  const canonical=s=>key(s).replace(/^(it|this|that) was never (\w+) to the public$/,'$1 was not $2 publicly')
  return /^(it|this|that) was not \w+ publicly$/.test(key(line))&&limits.some(l=>canonical(l)===key(line))
}
