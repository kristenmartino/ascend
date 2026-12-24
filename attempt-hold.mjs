// A historical client-side "clear" was only an acknowledgement. Neither
// elapsed time nor editing a newer version can establish non-delivery.
const unresolved=run=>['uncertain','running','cleared'].includes(run?.state)
export function openAttempt(job){
  if(unresolved(job?.dispatch))return job.dispatch
  return job?.versions?.findLast(v=>unresolved(v?.dispatch))?.dispatch
}
export const onHold=job=>!!openAttempt(job)
