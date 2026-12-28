import {repeatedProse} from './editorial.mjs'
import {checkPassage} from './factual.mjs'
import {projectPurpose} from './phrasing.mjs'

export const overlapIssue='The cover letter repeats 12 or more consecutive words from the résumé.'

// Only send the letter's existing sources. A verbatim first-person suggestion
// can recreate the exact overlap that prompted this correction.
export function rewriteGuidance(ctx,letter,resume){
  letter.guidance='Give each cited example one relevant fact in your own voice and use the space for a decision specific to this job. Preserve qualifications and scope. Use the supplied firstPerson sentence exactly when available. Otherwise write a short supported statement. Never reuse 12 consecutive words from a record. Return the complete letter including its greeting and [NAME] signature.'
  for(const source of letter.sources){
    if(!source.firstPerson||!repeatedProse(source.firstPerson,resume))continue
    delete source.firstPerson
    const alternative=projectPurpose(source)??planningExample(source)
    if(alternative&&!repeatedProse(alternative,resume)&&!checkPassage(ctx,alternative,[source.id]).issues.length)
      source.firstPerson=alternative
  }
}

// An independent second example about presenting reports does not establish
// the audience for the first. Keep the planning purpose and every tracked item.
function planningExample({text,contribution,others}){
  if(contribution!=='personal'||others)return
  const m=/^Built ([A-Za-z ]+) reports for ([a-z ]+ planning), tracking ([a-z ,]+)\. Developed [^.!?;]+ reports and presented [^.!?;]+\.$/.exec(text)
  if(m&&!/\b(?:only|not|never|except|without|but|unless|however)\b/i.test(text))return 'For '+m[2]+', I built '+m[1]+' reports to track '+m[3]+'.'
}
