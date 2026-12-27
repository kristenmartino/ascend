export function focusOf(job){
  const title=job.title
  if(/\b(?:implementation|onboarding|deployment)\b/i.test(title)&&/\b(?:manager|lead|specialist|consultant)\b/i.test(title))return 'rollout'
  if(/\bproduct (?:owner|manager)\b/i.test(title)&&/\b(?:backlog|user stories|acceptance criteria)\b/i.test(job.description))return 'backlog'
  if(/\b(?:data analyst|bi analyst|business intelligence|reporting analyst)\b/i.test(title)&&/\b(?:dashboards?|reports?|reporting)\b/i.test(job.description))return 'reporting'
}
