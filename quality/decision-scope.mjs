// A definition can be collaborative while the subsequent documentation
// is individual. Keep each actor and the condition attached to its verb.
export function changesDecision(source,claim){
  const joint=/\bjointly defined ((?:the |a |an )?[a-z ]+?) with ([a-z ]+)(?:\.|$)/.exec(source)
  if(joint&&/\b(?:defined|devised|set|established)\b/.test(claim)&&claim.includes(joint[1].split(' ').at(-1))){
    const [,object,partners]=joint
    const group=partners.split(' ').at(-1)
    if(![partners,group].some(team=>[
      team+' and i defined '+object,'i and '+team+' defined '+object,
      'i jointly defined '+object+' with '+team,'i defined '+object+' with '+team,
      'jointly defined '+object+' with '+team
    ].includes(claim)))return true
  }
  const condition=/\bdocumented when (?:a |an )?([a-z ]+?) should (pause|stop|restart|reset) (the [a-z ]+)(?:\.|$)/.exec(source)
  if(condition&&/\b(?:paus(?:e|es|ed|ing)|stops?|restarts?|resets?)\b/.test(claim)&&claim.includes(condition[3].split(' ').at(-1))){
    const [,trigger,verb,object]=condition
    const rule=claim.replace(/^(?:i )?documented when /,'')
    if(rule===claim)return true
    return !['a '+trigger,'an '+trigger,trigger+'s'].some(subject=>
      [verb,'should '+verb].some(action=>rule===subject+' '+action+' '+object))
  }
  return false
}

export const adoptionUnknown=e=>/\bproposed\b/i.test(e.text)&&(e.limits||[]).some(l=>
  /^adoption(?: and (?:results|outcomes))? (?:is|are) unknown\.?$/i.test(l.trim()))
