// A historical client-side "clear" was only an acknowledgement. Neither
// elapsed time nor editing a newer version can establish non-delivery.
const unresolved=run=>['uncertain','running','cleared'].includes(run?.state)
export function openAttempt(job){
  if(unresolved(job?.dispatch))return job.dispatch
  return job?.versions?.findLast(v=>unresolved(v?.dispatch))?.dispatch
}
export const onHold=job=>!!openAttempt(job)

// A read-only form check cannot resolve an earlier attempt, even after
// editing moves its evidence from the job to a previous version.
export function hasAttempt(job){
  const recorded=v=>!!(v?.dispatch||v?.attemptIds?.length||v?.submittedAt||v?.appliedOn||v?.externalSubmission||v?.responses||v?.contact)
  return recorded(job)||!!job?.versions?.some(recorded)
}

// Keep the exact manual stop on reassessed drafts. Its version number
// always points to the earlier approval, including after further edits.
export function retainedManual(job){
  const run=job?.dispatch, versions=job?.versions
  if(run?.state!=='manual'||!['questions','changed'].includes(run.reason)||
    !run.id||!run.by||!Number.isSafeInteger(run.version)||run.version<1||
    !Array.isArray(versions)||job.attemptIds?.length)return false
  const v=versions[run.version-1]
  return !!(v?.approvedAt&&v.approvedBy===run.by&&v.number===run.version&&
    (['Preparing','Saved'].includes(job.status)||versions.length>v.number)&&
    versions.every((entry,i)=>entry.number===i+1&&!hasAttempt(entry)))
}
