// Compare an ordered claim, not a bag of words. Keep quantities, qualifiers,
// tool names and the relationship between an action and its object intact.
const actions=new Map([
  ['checked','check'],['reviewed','review'],['tested','test'],['compared','compare'],
  ['validated','validate'],['verified','verify'],['reconciled','reconcile'],
  ['inspected','inspect'],['examined','examine'],['used','use'],['traced','trace'],
  ['fixed','fix'],['corrected','correct'],['investigated','investigate']
])
const past=new Map([...actions].map(([past,present])=>[present,past]))
function wording(value,process){
  let s=value.trim().toLowerCase().replace(/\s+/g,' ').replace(/[.!]$/,'')
    .replace(/^(?:first|next|then|finally),? (?=i )/,'').replace(/^i /,'')
    .replace(/^(?:examined|inspected) /,'reviewed ').replace(/^corrected /,'fixed ')
    .replace(/\bin order to\b/g,'to').replace(/^utilized /,'used ')
    .replace(/\b(?:identified|detected) /g,'found ')
  // Only move a named tool next to a simple check. Do not move it across
  // two actions, a condition or a result.
  if(!/\b(and|or|but|if|when|after|before|without|not|never)\b|[.,;:\d]/.test(s)){
    s=s.replace(/^used (sql|python) to (check|test|review|compare|validate|verify|reconcile) (.+)$/,
      (_,tool,verb,object)=>past.get(verb)+' '+object+' with '+tool)
      .replace(/ using (sql|python)$/,' with $1')
  }
  if(process)s=s.replace(/^\w+/,v=>actions.get(v)||v)
  return s
}
const leadership=/\b(led|owned|directed|managed|sole|independently|responsible for|headed|oversaw)\b/i
const shared=/\b(team|shared|helped|supported|assisted|contributed|participated|collaborat\w*|partnered|co-\w+)\b/i
export function claimGap(source,text,kind){
  const limits=source.limits.join(' ')
  let action=text.trim()
  if(kind==='motivation')action=action.replace(/^(?:this role interests me|i(?: am|’m|'m) (?:interested in this role|drawn to this role)) because /i,'')
  if(/\b(?:team|shared|group)\b/i.test(limits)&&
    /\b(?:reduced|saved|increased|improved|grew|cut|generated|delivered)\b/i.test(action)&&!shared.test(action))
    return 'Which part of the shared result can you personally substantiate?'
  if(leadership.test(action)&&/\b(no (?:people management|ownership|leadership)|do not claim (?:ownership|leadership)|contribution: (?:support|contributor|assisted))\b/i.test(limits))
    return 'What was your individual role in '+source.id+'?'
  if(/\b(unverified|not confirmed|cannot confirm|do not claim|never claim)\b/i.test(limits)&&
    /\d/.test(action)&&/\b(metrics?|numbers?|results?|savings?|hours?|percent\w*)\b|\d/i.test(limits))
    return 'Which measurement can you confirm for '+source.id+'?'
  // An explicit prohibition can conflict with an otherwise matching bullet.
  for(const limit of source.limits){
    const excluded=limit.match(/^(?:do not claim|never claim|unverified|no)[: ]+(.+?)[.!]?$/i)?.[1]
    if(excluded&&action.toLowerCase().includes(excluded.toLowerCase()))
      return 'What evidence resolves the restriction on “'+excluded+'” in '+source.id+'?'
  }
  const process=kind==='process'&&!/\d/.test(source.text)
  const original=wording(source.text,process)
  const proposed=wording(action,process)
  if(!/[a-z]/.test(proposed))return 'Which action can you verify?'
  if(original===proposed)return ''
  // Allow one complete sentence of a multi-sentence bullet, retaining any
  // qualifications or group credit by requiring the whole passage there.
  if(!source.limits.length&&!shared.test(source.text)&&!/\d|\b(no|never|not|only|without|but|however|except|target|goal|planned)\b/i.test(source.text)&&
    source.text.split(/(?<=[.!])\s+/).some(s=>wording(s,process)===proposed))return ''
  if(shared.test(source.text)||leadership.test(action))
    return 'What did you personally contribute to '+source.id+'?'
  if(/\b(hours?|minutes?|days?)\b/i.test(action)&&!/\b(hours?|minutes?|days?)\b/i.test(source.text))
    return 'How much time saved, if any, can you verify?'
  if(/\d/.test(action+source.text))return 'Which measurement and result does '+source.id+' support?'
  const words=new Set(original.split(/\s+/))
  const extra=proposed.split(/\s+/).filter(t=>!words.has(t)).slice(0,4).join(' ')
  return extra?'What evidence supports “'+extra+'” in '+source.id+'?':
    'Can you confirm the action and result together in '+source.id+'?'
}
