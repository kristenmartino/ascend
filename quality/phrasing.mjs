// Equivalence is deliberately narrow. Compare whole phrases, never just
// their keywords. None of these functions infers facts from the posting.
const plain=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').replace(/\.$/,'')
const key=s=>plain(s).toLowerCase()
const action=/^(?:Analyzed|Arranged|Assembled|Assisted|Audited|Built|Calculated|Catalogued|Checked|Coached|Coded|Collected|Compared|Compiled|Conducted|Coordinated|Counted|Created|Cut|Designed|Developed|Documented|Drafted|Edited|Evaluated|Flagged|Found|Helped|Identified|Implemented|Inspected|Interviewed|Introduced|Investigated|Led|Maintained|Managed|Mapped|Matched|Measured|Modeled|Monitored|Organized|Planned|Prepared|Processed|Produced|Proposed|Recorded|Reconciled|Reduced|Reported|Reproduced|Researched|Retimed|Reviewed|Rewrote|Ran|Scheduled|Separated|Supported|Tallied|Taught|Tested|Tracked|Translated|Trained|Used|Validated|Verified|Wrote)\s/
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
  return words.length<=12&&words.every((w,i)=>{
    if(w==='and'||w==='or')return nouns.has(words[i-1])&&nouns.has(words[i+1])
    return nouns.has(w)
  })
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

// Accept an exact before/after calculation only immediately following its
// complete source (optionally separated by that source's actor statement).
// No rounding, population extrapolation, changed unit or causal language.
export function restatedRates(e,lines,index){
  const match=/^(?:That was|The rates were) (\d{1,3})% before and (\d{1,3})% after(?:ward)?\.$/.exec(lines[index])
  if(!match||index<1)return false
  let previous=index-1
  if(lines[previous]===e.others)previous--
  if(previous<0||lines[previous]!==firstPerson(e.text))return false
  const counts=/(?:^| )(\d{1,9}) ([a-z]+) (among|out of) (\d{1,9}) ([a-z]+) before [a-z ]+ and (\d{1,9}) (?:\2 )?\3 (\d{1,9})(?: \5)? after(?:ward)?\.$/.exec(e.text)
  if(!counts||/\b(?:about|approximately|at least|at most|estimated|projected|up to|more than|less than|fewer than|roughly)\b/i.test(e.text))return false
  const exact=(num,den,percent)=>+den>0&&+num<=+den&&Number(num)*100===Number(den)*Number(percent)
  return exact(counts[1],counts[4],match[1])&&exact(counts[6],counts[7],match[2])
}

// Compare a passive restatement with the complete sequence of actions.
// No first-person checker, multiple decision makers or new objects.
export function sameReview(text,line){
  const active=/^I (?:drafted|prepared the first draft of) the ([a-z ]+)\. The ([a-z ]+) (checked|reviewed|verified) it and (?:approved it|gave final approval)\.$/.exec(text)
  const passive=/^The ([a-z ]+) I drafted was (checked|reviewed|verified) and approved by the ([a-z ]+)\.$/.exec(line)
  return !!active&&!!passive&&active[1]===passive[1]&&active[2]===passive[3]&&active[3]===passive[2]
}

// Keep the measured subject, time window and denominator tied together.
// A session average never proves identical counts in every interval.
const counts='one two three four five six seven eight nine ten eleven twelve'.split(' ')
function quantity(token){
  return /^[1-9]\d{0,8}$/.test(token)?Number(token):counts.indexOf(token)+1
}
export function sessionAverage(text,line){
  const source=/^I ([a-z]+ed) (\d{1,9}) ([a-z -]+) in (\w+) (hours|days|weeks|months) on one ([A-Z][a-z]+)\.(?: The workload varied during those \4 \5\.)?$/.exec(text)
  const draft=/^During a (\w+)-(hour|day|week|month) ([A-Z][a-z]+) session, I ([a-z]+ed) an average of (\d{1,9}) ([a-z -]+) per \2\.$/.exec(line)
  if(!source||!draft)return false
  const duration=quantity(source[4])
  return duration>0&&duration===quantity(draft[1])&&source[5]===draft[2]+'s'&&
    source[6]===draft[3]&&source[1]===draft[4]&&source[3]===draft[6]&&
    Number.isSafeInteger(duration*Number(draft[5]))&&duration*Number(draft[5])===Number(source[2])
}

// A role-specific exclusion does not cover an applicant's whole career.
// Keep the local scope explicit. Unknown, unmeasured and provisional
// statements are deliberately outside this vocabulary.
export function scopedAbsence(limits,line){
  const m=/^i had no (direct reports|budget authority|approval authority|hiring authority|signing authority) (?:in|on|during) (?:this|that) (?:example|work|assignment|project|role)$/.exec(key(line))
  if(!m)return false
  return limits.some(l=>{
    const s=key(l)
    const excluded=new Set(['direct reports','budget authority','approval authority','hiring authority',
      'signing authority','hiring','staffing','supervision','performance reviews','budget responsibility'])
    return s.startsWith('no '+m[1])&&s.slice(3).split(/, (?:or )?| or /).every(x=>excluded.has(x))
  })
}

// Keep a reference to the prior example anchored to the same cited source.
// A statement of uncertainty may name a group, never a new participant,
// personal achievement, quantity or outcome.
export function referencedGap(tail,sources){
  const frequency=/^(?:a |the )?(?:regular |weekly |monthly |exact )?(?:schedule|frequency|attendance|cadence|timing) for (?:these|those|the) (sessions|meetings|classes|workshops|events|visits|reviews)\.$/.exec(tail)
  const followUp=/^whether (participants|beginners|attendees|students|users|volunteers) (?:did|completed|repeated) the (check|exercise|step|task) after the (revision|change|update)\.$/.exec(tail)
  return sources.some(e=>{
    const words=new Set(key(e.text).split(/\W+/))
    if(frequency)return words.has(frequency[1])
    if(!followUp||!words.has(followUp[1])||!words.has(followUp[2]))return false
    return /\b(?:revised|rewrote|changed|updated)\b/i.test(e.text)&&
      (e.limits||[]).some(s=>/\bno\b[^.]*\b(?:results|follow-up|measurement|outcomes)\b/i.test(s))
  })
}

// Only a complete affirmative sentence in the independent other-actor field
// can support this change in voice. Keep the entire object, including scope.
export function sameOtherApproval(others,line){
  if(typeof others!=='string')return false
  const match=/^(supervisors|managers|reviewers|directors|approvers) approved ([a-z]+(?: [a-z]+){0,3}s)$/.exec(key(others))
  if(!match)return false
  const [,actor,object]=match
  if(/\b(?:and|or|but|if|when|unless|after|before|in|on|for|by|with|without|my|our|i|we)\b/.test(object))return false
  const claim=key(line)
  return claim==='our '+key(others)||claim==='the '+key(others)||
    claim===object+' were approved by '+actor||claim===object+' were approved by the '+actor
}

// A labelled project is not an employer achievement. The heading supplies the
// subject, the contribution supplies attribution, and the whole clause after
// "combining" carries the actual work and its stated purpose.
export function projectStatement(e){
  if(e.contribution!=='personal, AI-assisted'||e.others||!/^Independent (?:AI |software )?(?:projects?|product development)$/i.test(e.employer||''))return
  const match=/^([A-Z][a-z]+(?: [a-z]+){0,4}) reporting: Built a BI solution using synthetic data, combining ([^.!?;:\r\n]+)\.$/.exec(e.text)
  if(!match)return
  const [,topic,work]=match
  const subject=/\btrack performance\b/.test(work)?topic.replace(/ performance$/,''):topic
  return 'In an independent '+subject.toLowerCase()+' reporting project using synthetic data and AI assistance, I combined '+work+'.'
}

// Move an explicitly stated purpose to the front without turning it into
// an outcome. Keep the complete work, simulation and assistance qualifiers.
export function projectPurpose(e){
  const source=projectStatement(e)
  const m=source&&/^In an independent ([a-z ]+) reporting project using synthetic data and AI assistance, I combined ([^.!?;:]+?) to ((?:track|monitor|compare|check|investigate) [^.!?;:]+)\.$/.exec(source)
  if(!m||/\b(?:not|never|without|unable|failed|except|only|but|to)\b/i.test(m[2]))return
  return 'To '+m[3]+', I combined '+m[2]+' in an independent '+m[1]+' reporting project using synthetic data and AI assistance.'
}
