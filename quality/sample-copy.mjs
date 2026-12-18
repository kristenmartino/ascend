// A requested writing sample is neither past experience nor a plan. Limit
// this lane to short instructions grounded in a dated employer reference.
// Only complete reference sentences can carry codes, dates or quantities.
const assignment=/(?:^|[.?!] )(?:write|draft|compose) (?:a |an |one |two |three )?(?:short |brief |customer |client |dealer |user )?(?:note|email|message|bulletin|sentences?|instructions|reply)\b/i
const history=/\b(?:i|me|my|we|us|our|mine|ours|personally|previously|experience|career|employed|managed|led|approved|achieved|earned|improved|increased|reduced|guarantee[ds]?|promise[ds]?|will|would|was|were|had|did|have|has)\b/i
const directive=/^(?:please )?(?:ask|check|choose|compare|enter|filter|find|head to|go to|include|look up|open|provide|request|search|select|send|try|use)\b/i
const grammar='a an the and or in on of to at for from with by under into then if you your can cannot please both each just this that'
const words=s=>s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
const glue=new Set(words(grammar))
export function sampleRequest(label,reference){
  return !!reference?.note&&assignment.test(label)&&
    /\b(?:shop|dealer|reader|user|customer|client|member|patient|supplier|vendor|visitor|guest|subscriber|partner)s?\b/i.test(label)&&
    !/\b(?:prior|previous|past|history|describe your|you (?:worked|used|wrote|created|sent|built))\b/i.test(label)&&!history.test(label.replace(/\bour\b/gi,'').replace(/\bwe use\b/gi,'').replace(/\bhas the ([a-z]+) changed\?$/i,''))
}
export function sampleCopy(label,reference,text){
  if(!sampleRequest(label,reference)||!text.trim()||history.test(text)||text!==text.normalize('NFKC'))return false
  const facts=reference.note.split(/(?<=[.!?])\s+/)
  const vocabulary=new Set(words([grammar,reference.note,label].join(' ')))
  // Audience directions can include a second imperative. Restrict the
  // action and keep its objects tied to the task or the dated note.
  if(/\bprojector\b/i.test(reference.note))vocabulary.add('projected')
  return text.trim().split(/(?<=[.!?])\s+|[\r\n]+/).every(line=>{
    if(facts.includes(line))return true
    if(!directive.test(line)||!/^[‘’\p{L} '“”,.-]+$/u.test(line))return false
    const content=line.replace(directive,'').replace(/\band (?:use|check|select|find) the\b/i,'and the')
      .replace(/\bto (?:see|check|find) (?:where|how|when) to (?:look for|use|find|send)\b/i,'to')
      .replace(/\bwhen the (\p{L}+) (?:clear|open|close|end)\b/iu,'$1')
    const body=words(content)
    return body.length>0&&body.every(w=>vocabulary.has(w))&&body.some(w=>!glue.has(w))
  })
}
export const sampleGuide='For a requested customer writing sample with a dated reference, give the copy directly. Cite no personal IDs. Use complete, verbatim sentences from the dated note for facts, codes and numbers. For requests use plain imperatives such as “Please send”, “Try”, “Filter” or “Use”, with words from the question and note. No applicant history, introductions, promises or unsupported details.'
