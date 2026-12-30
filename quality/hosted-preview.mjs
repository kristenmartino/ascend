import {hostedStrategy} from './hosted-strategy.mjs'

// Adapt the custom application preview to the same hosted writer, revision
// and audit used by Tailor, batch comparisons and read-only form review.
export async function hostedPreview(ctx,models,signal,status){
  const {profile,role:job,plan,reference,style,strategy}=ctx
  const result=await hostedStrategy({profile,job,research:reference?{reference}:null,
    questions:strategy.questions,models,signal,status,
    settings:{plan,style,preferredId:strategy.preferredId}})
  const {resume,coverLetter,answers,trace,critique,verdicts}=result
  return {draft:{resume,coverLetter,answers},feedback:critique,trace,
    notes:{letterIds:[...new Set(trace.letter.flat())],answerIds:trace.answerSources||[],gaps:[result.strategy.gap]},
    auditRows:verdicts.map(({part,reason,quotes})=>({part,reason,
      citations:Object.entries(quotes).map(([id,quote])=>({id,quote}))})),
    limitations:[],samples:[],proposals:[],corrected:[],restored:[]}
}
