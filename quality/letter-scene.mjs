// Keep prior letters private. Store only a short normalized prefix in the
// batch, never send a previous letter or a company name to another prompt.
export function openingKey(line,company){
  const words=line.toLowerCase().replaceAll(company.toLowerCase(),'').replace(/[’']/g,'').match(/[a-z]+/g)||[]
  return words.slice(0,5).join(' ')
}
export function sceneConcern(first,last,company,starts){
  if(typeof first!=='string'||typeof last!=='string')return 'Write both paragraphs.'
  if(/^(?:imagine|picture yourself|put yourself|let.s say)\b|\b(?:what would you do|you.re (?:the|an?)|we.re working on)\b/i.test(first.trim()))
    return 'Stay in my own voice as an applicant. No role play or pretend employment.'
  const key=openingKey(first,company)
  if(key&&starts.has(key))return 'The lead repeats an earlier letter. Start from the object of the work or its effect on someone.'
  const text=first+' '+last
  if(/\b(?:pay(?:ing)? (?:very |particular |close |special )?attention to|want to learn (?:more )?(?:about|from)|a specific (?:example|instance)|I (?:am|was) drawn to|I['’]m drawn to|our (?:current|own|existing|internal)|the importance of|informed decisions|aligns? (?:perfectly )?with|I['’]d be interested in learning|make (?:a |an )?(?:meaningful )?impact|as (?:it|this) (?:directly )?relates to)\b/i.test(text))
    return 'Remove commentary on your interest. Open with the substance of the work and show what the reader could decide.'
  if(/\b(?:when|where|how) (?:your |the (?:company|team|department|system|process)|it |you |they )[^.!?]{0,85}\b(?:caught|fixed|failed|lost|solved|missed|resolved|made a mistake|occurred|went wrong)\b/i.test(text)||
    /\b(?:likely involves?|current pain points|your internal|already (?:have|use)|the steps (?:that )?were taken|why (?:the|your) .{1,40} (?:broke|failed))\b/i.test(text))
    return 'No past incident or internal practice is documented. Use a prospective action within the scope of this job.'
  return ''
}

// Prefer concrete recurring nouns in both the selected work and the source.
// Single-topic overlaps should guide the example, not inflate a general verb.
export function objectScore(duty,detail,record){
  const parts=s=>new Set((s.toLowerCase().match(/[a-z]{4,}/g)||[]).map(w=>w.replace(/ies$/,'y').replace(/s$/,'').slice(0,6))
    .filter(w=>w.length>=4&&!/^(?:commen|depart|inform|perfor|implem|system|produc|servic|platfo|config|custom|featur|design|includ|across|succes|provid|update|autom|global|team|role|stakeh|client|manage|improv|build|using|partne|databa|compan|design|delive|analy|data|proces|activi|techn|avail|creat|drive|work|develop|with|their|that|which|these|from|into|about|detail|busine|again|approv|track|assist|transf|engage|contin|perfor|specif|other|review|based|help|requi|attrib|report)/.test(w)))
  const work=parts(duty),history=parts(record)
  const hits=[...parts(detail)].filter(w=>history.has(w))
  return Math.min(10,hits.reduce((n,w)=>n+(work.has(w)?7:3),0))
}
