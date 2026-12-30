// Editorial guidance only. Never transform a source, approved text or an
// audited passage. A shorter claim still needs the same evidence.
export const contributionGuide='Use a precise verb for what the applicant did. Omit qualifiers that add no meaning. Treat details about solo and joint tasks as background unless essential to credit or role fit. Preserve assistance, shared ownership, estimates and other material limits.'
export const contributionReview='Flag defensive qualifiers that obscure the actual work. Ask for a precise verb without upgrading participation to leadership or shared results to individual results.'

// Recognize a narrow, repeated construction. Independent work, meaningful
// handoffs and working alongside someone are all legitimate on their own.
const mixed=/\b(?:some\s+[\w-]+\s+independently\s+and\s+others\s+(?:with|alongside)|both\s+independently\s+and\s+(?:with|alongside)|independently\s+on\s+some(?:\s+[\w-]+){0,3}\s+and\s+(?:with|alongside)\s+[^.!?\n]{1,100}\bon\s+others|both\s+(?:with|alongside)\s+[^.!?\n]{1,100}\band\s+independently)\b/i
export function contributionNote(text){
  return typeof text==='string'&&mixed.test(text)
    ? 'Name the work performed. Explain which tasks were independent or shared only when relevant to responsibility or collaboration. Preserve shared credit.'
    : ''
}

// Only shorten generated comparison/review statements before factual review.
// Require the same action and same collaborators in the source. Never delete
// a second duty, supervision, ownership, an estimate or a different outcome.
const split=/^((Reviewed|Evaluated|Checked|Compared|Assessed) [^.!?\n]{12,190}), (?:(?:conducting some (?:checks|reviews|assessments) independently and others|including (?:checks|reviews|assessments)(?: (?:conducted|performed|completed))?) with ([a-z-]+(?: [a-z-]+){0,7})|working independently on some (?:checks|reviews|assessments) and (?:alongside|with) ([a-z-]+(?: [a-z-]+){0,7}) on others|(?:collaborating|working|partnering) (?:with|alongside) ([a-z-]+(?: [a-z-]+){0,7}) on some (?:checks|reviews|assessments))\.$/i
export function trimRoutineSplit(result,brief){
  if(!result.experience)return result
  let changed=false
  const experience=result.experience.map(row=>{
    const match=split.exec(row.text)
    if(!match)return row
    const source=brief.evidence.find(e=>e.id===row.ids[0])
    if(!source||source.text===row.text||!source.text.startsWith(match[2]+' '))return row
    const team=match[3]||match[4]||match[5]
    if(!source.text.endsWith(', both independently and with '+team+'.'))return row
    if(/\b(?:led|owned|solely|all|entire|supervised|directed|managed|alone|every|independently)\b/i.test(match[1]))return row
    changed=true
    return {...row,text:match[1]+'.'}
  })
  return changed?{...result,experience}:result
}

// Give revision one location, never another copy of a private passage.
export function contributionFeedback(first,brief){
  for(const part of ['experience','bullets','summary','letter','answers']){
    const rows=Array.isArray(first[part])?first[part]:[]
    const i=rows.findIndex(row=>contributionNote(row?.text))
    if(i>=0)return 'Review '+part+' entry '+(i+1)+'. '+contributionNote(rows[i].text)
  }
  // A selected employment record can appear unchanged when no edit was proposed.
  if(!brief.employment||!Array.isArray(first.ids))return ''
  const edited=new Set((Array.isArray(first.experience)?first.experience:[]).map(row=>row?.ids?.[0]))
  // An unrepresented position gets a timeline supplement. When its only
  // eligible source has this problem, request a reviewed edit for that row.
  const eligible=new Set(brief.employment.flatMap(group=>group.length===1?group:group.filter(id=>first.ids.includes(id))))
  const i=brief.evidence.findIndex(e=>eligible.has(e.id)&&!edited.has(e.id)&&contributionNote(e.text))
  return i<0?'':'Consider an experience edit for evidence entry '+(i+1)+'. '+contributionNote(brief.evidence[i].text)
}
