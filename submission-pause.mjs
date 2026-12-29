// Fail closed unless the build explicitly supports reviewed, individual
// submissions. This switch never changes the workspace setting or sends.
export const submissionHold = process.env.ASCEND_REVIEWED_DELIVERY !== 'single'
export const pauseMessage = 'Automated submissions are paused for everyone in this workspace.'
export const workspacePaused = data => data?.automatedSubmissionsPaused !== false
export const submissionsPaused = data => submissionHold || workspacePaused(data)

// Only the reviewed Evio route is available during this release.
export const otherApplicationsHeld = true
