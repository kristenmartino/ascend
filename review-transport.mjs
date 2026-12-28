// A readable public form does not prove that its submission body can be checked.
// Only the independent server inspection can authorize the actual transport.
export function twoStepReview(check){
  return check?.screen===true&&!check.verificationRequired&&check.literalMultipart===false&&check.twoStepReady===true&&
    check.menusCheckedOffline===true&&!check.liveTitle&&!check.reviewOnly&&
    !check.preview&&!check.reason&&!check.blocked&&
    (check.letter===false&&check.questions?.length===6||
     check.letter===true&&check.twoFilesReady===true&&[7,8,13].includes(check.questions?.length))
}
export function manualFinish(target,check){
  return target?.provider==='greenhouse'&&check?.screen===true&&(check.verificationRequired===true||check.literalMultipart!==true&&!twoStepReview(check))
}
export const verificationNotice='Automatic completion paused. This browser cannot run the Greenhouse verification check. No personal action has been confirmed. Check MyGreenhouse and your email for an existing application. If the outcome is unclear, do not resubmit.'
export const manualNotice='Manual finish required. You can edit and review the answers and download your files here. Ascend cannot verify how this form sends them. Approval saves the review only.'
export function changedReview(job,check){
  const approved=job?.versions?.at(-1)?.reviewedForm
  if(twoStepReview(check)&&job?.status==='Approved'&&!approved)return true
  return !!(approved&&check?.screen&&(approved.digest!==check.digest||approved.letter!==check.letter||
    approved.answers?.length!==check.answers?.length||approved.answers?.some((a,i)=>a!==check.answers?.[i])))
}

export function reviewNotice(check){
  if(check?.verificationRequired)return verificationNotice
  if(twoStepReview(check)&&check.letter)return 'Approval only saves this review. Greenhouse uploads your résumé and cover letter separately. Ascend checks both PDFs against this review and requires employer acceptance and a matching confirmation page before marking the application submitted.'
  if(check?.letter)return manualNotice
  if(twoStepReview(check))return 'Approval only saves this review. Greenhouse uploads your résumé before sending the application. Ascend requires both an employer response accepting the application and a matching confirmation page before marking it submitted.'
  return check?.menusCheckedOffline===true&&check?.literalMultipart===false
    ? 'Manual finish required. Ascend tested the three dropdowns offline with sample answers. Greenhouse uploads your résumé separately. Approval saves your review without sending anything.'
    : manualNotice
}
