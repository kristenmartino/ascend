import {submissionHold} from './submission-pause.mjs'

// Separate opt-in. A delivery release must never silently resume receipt sync.
export const receiptSyncHold=true
export const canRecover=data=>!submissionHold&&!receiptSyncHold&&data?.automatedSubmissionsPaused===true

export function resolution(job,revision,decision,evidence,appliedOn){
  const run=job.dispatch
  if(!run?.id||!['running','uncertain'].includes(run.state)||run.version!==job.versions?.at(-1)?.number||
    !Number.isSafeInteger(revision)||revision<0)throw Error('Refresh and check the original attempt.')
  const base={id:job.id,runId:run.id}
  if(decision==='check')return {...base,intent:'sync-receipt'}
  if(!['received','undelivered','unresolved'].includes(decision)||
    decision!=='unresolved'&&!['portal','employer'].includes(evidence)||
    decision==='received'&&!/^\d{4}-\d{2}-\d{2}$/.test(appliedOn))throw Error('Check the evidence for this attempt.')
  return {...base,intent:'resolve-attempt',version:run.version,revision,decision,
    ...(decision!=='unresolved'?{evidence}:{}),...(decision==='received'?{appliedOn}:{})}
}
