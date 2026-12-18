// A paraphrase can imply more precision than the evidence gives. Restore
// approved wording instead of certifying that implication. Match the whole
// response, NEVER an arbitrary span, and recheck the replacement as new copy.
const days='Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ')
const numbers='zero one two three four five six seven eight nine ten eleven twelve'.split(' ')
const quantity=n=>numbers[n]??String(n)
function trial({text,limits},draft){
  const run=/^I completed a dry run of the ([a-z ]+) ([a-z]+) on ([A-Z][a-z]+)\. The ([a-z ]+) opened the \2 to ([a-z]+)s on ([A-Z][a-z]+)\.$/.exec(text)
  if(!run)return false
  const [,what,item,first,actor,user,last]=run
  const span=days.indexOf(last)-days.indexOf(first)
  if(days.indexOf(first)<0||span<1||!limits.includes('I participated only in the dry run.')||
    !limits.includes('No '+user+' used the '+item+' in that dry run.'))return false
  const n=quantity(span)
  // Weekdays alone do not prove a precise elapsed interval.
  return draft===n[0].toUpperCase()+n.slice(1)+(span===1?' day':' days')+' before the '+actor+' opened the '+item+' to '+user+'s, I tested the '+what+' '+item+' without '+user+'s.'
}
function threshold({text,limits},draft){
  const approval=/^I authorized replacement of ([a-z ]+) ([a-z]+)s costing less than (\d+) (dollars|euros|pounds) each\. I referred \2s costing \3 \4 or more to the ([a-z ]+) for approval\.$/.exec(text)
  if(!approval)return false
  const [,,item,value,currency,owner]=approval
  const amount=value+' '+currency
  // Preserve the original restriction on the type of item replaced.
  return limits.includes('The threshold applied to each '+item+' individually.')&&
    limits.includes('I could not approve a replacement costing exactly '+amount+'.')&&
    draft==='I approved individual '+item+' replacements below '+amount+' and referred replacements at or above '+amount+' to the '+owner+'.'
}
function hours({text,limits},draft){
  const duty=/^I covered the [a-z ]+['’]s ([a-z ]+) from noon until ([a-z]+), but my authority to issue ([a-z ]+) ([a-z]+)s ended at ([a-z]+) when the [a-z ]+ took over that duty\.$/.exec(text)
  const time=/^At (12|[1-9]|1[01]):[0-5]\d p\.m\. I was still authorized to issue ([a-z ]+) from the ([a-z ]+)\.$/.exec(draft)
  if(!duty||!time)return false
  const [,place,end,type,item,until]=duty
  const cutoff=numbers.indexOf(until),finish=numbers.indexOf(end)
  // The staffing period alone is not proof of authority at a specific minute.
  return time[2]===type+' '+item+'s'&&time[3]===place&&cutoff>0&&finish<=11&&cutoff<=finish&&Number(time[1])%12<cutoff&&
    limits.includes('I staffed the '+place+' from noon to '+finish+' p.m.')&&limits.includes('My '+item+' authority expired at '+cutoff+' p.m.')
}
function change({text,limits},draft){
  const result=/^I ([a-z]+ed) ([a-z ]+) for a [a-z]+ pilot\. The pilot team measured a fall in ([a-z ]+) from (\d{1,8}) per (day|week|month) to (\d{1,8}) per \5\.$/.exec(text)
  if(!result)return false
  const [,action,item,metric,start,period,end]=result
  const delta=Number(start)-Number(end)
  // Disclaim measuring the separate outcome, not the existence of a change.
  return delta>1&&limits.includes('The figures were counts, not percentages.')&&
    limits.includes('I did not measure a change in the number of members.')&&
    draft==='I '+action+' '+item+'. The team recorded '+quantity(delta)+' fewer '+metric+' per '+period+', with no change in membership measured by me.'
}
export function approvedRestatement(e,draft){
  if(e.text.length>800||draft.length>800||!Array.isArray(e.limits)||e.limits.length!==2)return
  if(change(e,draft))return e.text+' I did not measure a change in the number of members.'
  if(trial(e,draft)||hours(e,draft)||threshold(e,draft))return e.text
}

// This is part of the single correction pass. Invalid source selections,
// mixed evidence and structural errors are never repaired here.
function originalParagraph(ctx,source,current,approved){
  // Only remove a redundant employer introduction when the paragraph
  // otherwise matches a complete prechecked personal passage byte for byte.
  if(source.contribution!=='personal'||typeof current!=='string')return
  const short=name=>name?.replace(/, Inc\.$/,'')
  const name=short(source.employer)
  if(!name||name===source.employer||!/^[-A-Za-z0-9 &]+$/.test(name))return
  const employers=ctx.profile.jobs.filter(j=>short(j.name)?.toLowerCase()===name.toLowerCase())
  // A second role with the same legal employer is not a second company.
  if(!employers.some(j=>j.id===source.job)||employers.some(j=>j.name!==source.employer))return
  const line=approved.find(e=>e.id===source.id&&e.text===source.text)?.firstPerson
  if(!line?.startsWith('I ')||/[\r\n]/.test(line))return
  const paragraphs=current.split('\n\n'),expected='At '+name+', '+line
  if(paragraphs.filter(s=>s===expected).length!==1)return
  return paragraphs.map(s=>s===expected?line:s).join('\n\n')
}

export function restoreSource(ctx,draft,review,approved=[]){
  const restored=[]
  if(!review.flags.length||review.repairs.length!==review.flags.length)return restored
  for(const part of new Set(review.repairs.map(r=>r.part))){
    const letter=part==='letter',i=Number(part.slice(7))-1
    const ids=letter?draft.notes.letterIds:draft.notes.answerIds[i]
    if(!Array.isArray(ids)||ids.length!==1)continue
    const source=ctx.evidence.find(e=>e.id===ids[0])
    if(!source)continue
    const current=letter?draft.coverLetter:draft.answers[i]
    const replacement=approvedRestatement(source,current)??
      (letter&&originalParagraph(ctx,source,current,approved))
    if(!replacement||(!letter&&replacement.length>ctx.strategy.questions[i].limit))continue
    const mentionsOther=ctx.profile.jobs.some(j=>j.id!==source.job&&j.name&&
      current.toLowerCase().includes(j.name.toLowerCase()))
    if(mentionsOther)continue
    if(letter)draft.coverLetter=replacement
    else draft.answers[i]=replacement
    restored.push(part)
  }
  return restored
}
