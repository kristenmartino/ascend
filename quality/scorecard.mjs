// Offline comparison. Evaluate one piece in isolation. The evaluator sees
// neither arm labels nor the other draft. A check is a visible feature of
// the writing, never a substitute for factual review or a hiring prediction.
export function assess(text,rules){
  if(typeof text!=='string'||!text.trim())throw Error('Missing draft')
  if(!Array.isArray(rules)||!rules.length)throw Error('Missing rubric')
  const normalized=text.normalize('NFKC').replace(/\s+/gu,' ').trim()
  const checks=rules.map(({name,patterns,leadWords})=>{
    if(typeof name!=='string'||!name.trim()||!Array.isArray(patterns)||!patterns.length||
      patterns.some(p=>!(p instanceof RegExp))||
      (leadWords!==undefined&&(!Number.isSafeInteger(leadWords)||leadWords<=0)))throw Error('Invalid rule')
    const body=leadWords?normalized.split(' ').slice(0,leadWords).join(' '):normalized
    const matches=patterns.map(p=>new RegExp(p.source,p.flags.replace(/[gy]/g,'')).exec(body)?.[0])
    return {name,met:matches.every(Boolean),matches:matches.filter(Boolean)}
  })
  if(new Set(checks.map(c=>c.name)).size!==checks.length)throw Error('Duplicate rule')
  return {checks,met:checks.filter(c=>c.met).length,total:checks.length}
}

export function compare(left,right,rules){
  const one=assess(left,rules),two=assess(right,rules)
  const delta=one.met-two.met
  return {one,two,delta}
}
