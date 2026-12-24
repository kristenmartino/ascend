// A readable public form does not prove that its submission body can be checked.
// Only the independent server inspection can authorize the actual transport.
export function manualFinish(target,check){
  return target?.provider==='greenhouse'&&check?.screen===true&&check.literalMultipart!==true
}
export const manualNotice='Manual finish required. You can edit and review the answers and download your files here. Ascend cannot verify how this form sends them. Approval saves the review only.'
export function changedReview(job,check){
  const approved=job?.versions?.at(-1)?.reviewedForm
  return !!(approved&&check?.screen&&(approved.digest!==check.digest||approved.letter!==check.letter||
    approved.answers?.length!==check.answers?.length||approved.answers?.some((a,i)=>a!==check.answers?.[i])))
}

export function reviewNotice(check){
  return check?.menusCheckedOffline===true&&check?.literalMultipart===false
    ? 'Manual finish required. Ascend tested the three dropdowns offline with sample answers. Greenhouse uploads your résumé separately. Approval saves your review without sending anything.'
    : manualNotice
}
