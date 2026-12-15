// Keep this release on hold until the receipt, retry and duplicate checks
// (#42, #43, #44) pass together. Removing the hold alone cannot opt anyone in.
export const submissionHold = true
export const pauseMessage = 'Automated submissions are paused for everyone in this workspace.'
export const workspacePaused = data => data?.automatedSubmissionsPaused !== false
export const submissionsPaused = data => submissionHold || workspacePaused(data)
