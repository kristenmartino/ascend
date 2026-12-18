// Deterministic edits only. The caller validates the complete draft again
// and submits the edited passages to the independent audit.
function shortName(ctx,e){
  const short=name=>name?.replace(/, Inc\.$/,'')
  const name=short(e.employer)
  if(!name||name===e.employer||!/^[A-Za-z0-9 &-]+$/.test(name))return
  const jobs=ctx.profile.jobs.filter(j=>short(j.name)?.toLowerCase()===name.toLowerCase())
  if(jobs.some(j=>j.id===e.job)&&jobs.every(j=>j.name===e.employer))return name
}

// Keep the source verbatim. When the record specifies the audience, make
// the same limitation explicit in the final résumé alongside that source.
export function internalAudience(e){
  return e.contribution==='personal'&&e.limits?.some(s=>/^(?:software|product|system) was internal-customer-facing[.]?$/i.test(s))&&
    /^Developed and tested customer-facing [a-z -]+ features in [^;.\n]+; [^;.\n]+\.$/.test(e.text)
}

function restoreBullet(ctx,first,draft){
  const matches=[]
  for(const e of ctx.evidence.filter(internalAudience)){
    if(!e.employer||/[\r\n]/.test(e.text+e.employer)||ctx.profile.jobs.filter(j=>j.name===e.employer).length!==1)continue
    const [main,tail]=e.text.split(';')
    const scoped=main.replace('customer-facing ','').replace(' features in ',' features for internal customers in ')
    const head=e.employer+'\n• '
    const named=(s,t)=>s.split('\n\n').filter(p=>p===head+t).length===1
    if(!named(first.resume,e.text))continue
    // Only the audience moved. A retained second clause must match in full.
    for(const line of [scoped+'.',scoped+';'+tail]){
      if(named(draft.resume,line))matches.push({e,line})
    }
  }
  if(matches.length!==1)return
  const {e,line}=matches[0]
  draft.resume=draft.resume.split('\n\n').map(p=>p===e.employer+'\n• '+line?e.employer+'\n• '+e.text:p).join('\n\n')
  return 'résumé'
}

// Remove only an optional introduction to a complete, reversible discovery
// paraphrase. Require the original approved answer and the same cited role.
export function discoveryAnswer(ctx,first,draft,evidence,review){
  if(ctx.strategy.questions.length!==1||draft?.answers?.length!==1||first?.answers?.length!==1||
    !review.repairs.some(r=>r.part==='answer 1'))return
  // A question about the employer needs the original attribution. Limit
  // omission to discovery and priority prompts, including multi-part ones.
  const question=ctx.strategy.questions[0].label
  if(!/\b(?:discovery|feedback|prioriti\w*)\b/i.test(question)||
    /\b(?:where|compan(?:y|ies)|employ\w*|organi[sz]ations?|firms?|business(?:es)?|work(?:ed|ing)? (?:at|for)|for (?:whom|who)|payroll|workplace|name|identify)\b/i.test(question))return
  const ids=draft.notes?.answerIds?.[0],prior=first.notes?.answerIds?.[0]
  if(!Array.isArray(ids)||ids.length!==1||!Array.isArray(prior)||prior.length!==1||prior[0]!==ids[0])return
  const sources=evidence.filter(e=>e.id===ids[0])
  const e=sources[0]
  if(sources.length!==1||e.contribution!=='personal'||e.others||first.answers[0]!==e.firstPerson)return
  const name=shortName(ctx,e)
  if(!name||ctx.profile.jobs.some(j=>j.name!==e.employer&&j.name?.toLowerCase().startsWith(name.toLowerCase())))return
  const parts=/^Conducted regular discovery conversations with (internal customers in [A-Za-z &,/-]+) to understand their ([a-z -]+), ([^,.;!?\n]+), and (help [^,.;!?\n]+)\.$/.exec(e.text)
  if(!parts||e.firstPerson!=='I conducted '+e.text.slice('Conducted '.length))return
  const [,audience,problem,action,contribution]=parts
  const answer='I spoke regularly with '+audience+'. I used their descriptions of '+problem+' to '+action+' and '+contribution+'.'
  if(draft.answers[0]==='At '+name+', '+answer&&answer.length<=ctx.strategy.questions[0].limit)return answer
}

// Remove the optional company introduction only for an exact, complete
// first sentence owned by a single cited role. Leave all other text alone.
function intro(ctx,draft,sources){
  const paragraphs=draft.coverLetter.split('\n\n')
  const matches=[]
  for(const e of sources){
    const name=shortName(ctx,e)
    if(!name||e.contribution!=='personal'||!/^Owned [^.!?;\n]+\. /.test(e.text))continue
    const opening='I owned '+e.text.slice(6,e.text.indexOf('.')+1)
    const prefix='At '+name+', '
    for(const [i,p] of paragraphs.entries()){
      if(p.startsWith(prefix+opening+' I '))matches.push({i,prefix})
    }
  }
  if(matches.length!==1)return
  const {i,prefix}=matches[0]
  paragraphs[i]=paragraphs[i].slice(prefix.length)
  draft.coverLetter=paragraphs.join('\n\n')
  return 'letter'
}

function validationParts(ctx,e){
  const name=shortName(ctx,e)
  const parts=/^Owned (the [^.;!?\n]+) for (the [\w -]+ implementation); wrote SQL to (validate [^.;!?\n]+)\.$/.exec(e.text)
  if(!name||!parts||!/^[-A-Za-z ]+ (?:implemented|built|developed) [^.;!?]+\.$/.test(e.others)||/\b(?:I|me|my|our|we|us)\b/i.test(e.others)||/\b(?:where did|where was|company|employer|organization)\b/i.test(ctx.strategy.questions[0].label))return false
  const [,owned,project,action]=parts
  return {name,owned,project,action,complete:'I owned '+owned+' for '+project+'. I wrote SQL to '+action+'. '+e.others}
}

// A project-first answer can move the employer and implementation onto the
// SQL clause. Restore only an exact permutation including the team credit.
function restoreValidation(ctx,draft,evidence){
  const ids=draft.notes.answerIds?.[0]
  if(ctx.strategy.questions.length!==1||draft.answers.length!==1||ids?.length!==1)return false
  const matches=evidence.filter(e=>e.id===ids[0])
  const e=matches[0]
  if(matches.length!==1||e.contribution!=='personal'||!e.others)return false
  const match=validationParts(ctx,e)
  if(!match)return false
  const {name,project,action,owned,complete}=match
  const expected='For '+project+' at '+name+', I wrote SQL to '+action+'. I owned '+owned+'. '+e.others
  if(draft.answers[0]!==expected)return false
  draft.answers[0]=complete
  return true
}

// A complete validation example has moved from its source into both
// pieces. Require an exact reversible clause order and the complete credit.
// Leave the letter's independent source intact, including its qualifiers.
function separateValidation(ctx,draft,sources){
  if(ctx.strategy.questions.length!==1||sources.length!==2)return false
  const ids=draft.notes.answerIds?.[0]
  if(ids?.length!==1)return false
  const e=sources.find(x=>x.id===ids[0]),other=sources.find(x=>x.id!==ids[0])
  if(!e||!other?.firstPerson||other.firstPerson.includes('\n')||e.contribution!=='personal'||other.contribution!=='personal'||!e.others)return false
  const match=validationParts(ctx,e)
  if(!match)return false
  const {name,owned,project,action,complete}=match
  const line='At '+name+', I wrote SQL to '+action+' for '+project+'.'
  const answer='I owned '+owned+'. '+e.others
  if(draft.answers[0]!==line+' '+answer)return false
  const blocks=draft.coverLetter.split('\n\n')
  const repeated=other.firstPerson+' '+line
  if(blocks.filter(p=>p===repeated).length!==1||draft.coverLetter.split(line).length!==2)return false
  blocks[blocks.indexOf(repeated)]=other.firstPerson
  draft.coverLetter=blocks.join('\n\n')
  draft.answers[0]=complete
  draft.notes.letterIds=[other.id]
  return true
}

export function finishDraft(ctx,first,draft,request,review){
  if(!review.flags.length||typeof draft?.resume!=='string'||typeof first?.resume!=='string'||
    typeof draft.coverLetter!=='string'||!Array.isArray(draft.notes?.letterIds)||!Array.isArray(draft.answers))return []
  const ids=draft.notes.letterIds
  const sources=request.evidence.filter(e=>ids.includes(e.id))
  if(sources.length!==ids.length)return []
  if(review.flags.length===2&&review.repairs.length===2&&review.repairs.some(r=>r.part==='letter')&&
    review.repairs.some(r=>r.part==='answer 1')&&separateValidation(ctx,draft,sources))return ['letter','answer 1']
  if(review.flags.length===1&&review.repairs.length===1&&review.repairs[0].part==='answer 1'&&
    restoreValidation(ctx,draft,request.evidence))return ['answer 1']
  const restored=[]
  if(review.flags.some(f=>f.startsWith('Check résumé text and employer')))restored.push(restoreBullet(ctx,first,draft))
  if(review.repairs.some(r=>r.part==='letter'))restored.push(intro(ctx,draft,sources))
  return restored.filter(Boolean)
}
