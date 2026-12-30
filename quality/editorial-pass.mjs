// Only instructions and positions in the approved brief go to the editor.
// No applicant-specific wording, reference drafts or reviewer votes.
export const openingGuide='Open with the practical question or decision that makes this job interesting to the applicant. A short hypothetical customer question can work if the posting supports it. Never invent a quote from an actual person. Connect it immediately to this role in the applicant’s voice. Show one specific check, what failure would look like and what you would recommend. Close briefly without retelling the example.'
export const resumeGuide='Lead with professional identity and two proofs of fit. In skills, prioritize job duties and the tools actually used in validation or reconciliation over incidental languages. Keep the problem and method together.'

export function editorialPass(brief){
  const duty=brief.role.title+' '+brief.role.description
  const notes=[resumeGuide,
    'Synthesize the reviews. Recast each summary clause to avoid 12-word copies. Drop a compound skill unless the linked work supports every component. Match numeric bounds exactly (including + and estimated). Preserve team estimates and what the estimate includes. Use no first person in the résumé.']
  if(brief.bulletIds?.length){
    if(brief.evidence?.some(r=>r.independent&&/\bdemo\b/i.test([r.text,...(r.scopes||[])].join(' '))))
      notes.push('For demo projects, say demo explicitly when mentioning users or feedback. Describe functionality without implying adoption.')
    notes.push('Keep distinct responsibilities in separate bullets. Retain relevant planning deliverables alongside implementation, testing and one concrete capability. Never imply feedback changed a specific feature without evidence.')
  }
  if(brief.employment?.length){
    notes.push('Save selection space for complementary examples within a job. Use the single permitted experience edit for an otherwise unrepresented position. Aim for 180 characters per employment edit, 240 maximum. For routine reviews, use one sentence with the source action and its object. Skip solo/shared logistics, including in closing sentences. Preserve joint credit for results. Do not turn topics discussed into duties.')
    if(/\b(?:data|systems?|process|workflow)\b/i.test(duty)&&/\b(?:validat\w+|test\w*|troubleshoot\w*)\b/i.test(duty)){
      const i=brief.evidence.findIndex(r=>!r.independent&&/\bSQL\b/i.test(r.text)&&
        /\b(?:reconcil\w*|discrepanc\w*|missing records|validat\w*)\b/i.test(r.text))
      if(i>=0)notes.push('Consider evidence entry '+(i+1)+' for a distinct data validation example. Show how a check found or reconciled a discrepancy. Retain the supported tool in the bullet even if the skill list lacks it. Keep the issue distinct from its potential impact.')
    }
  }
  return notes.join(' ')
}
