import {checkPassage} from './factual.mjs'
import {focusOf} from './selection.mjs'

// These are prospective exercises, never evidence of past performance.
// Require both a suitable role and signals from the supplied posting.
export function scenario(role){
  const text=role.description,kind=focusOf(role)
  if(kind==='rollout'&&/\b(?:clinic|practice)s?\b/i.test(text)&&/\b(?:communications?|reminders?|messaging)\b/i.test(text)){
    return [
      'Before go-live, I would ask someone at the front desk to walk me through a missed appointment reminder. Where would they look first, and how would they know whether to call the client?',
      'I would use the same example to test the configuration and the training. If the reminder goes out but the team cannot tell, the next step is to make the status easier to find. If it never goes out, I would trace the setup and agree on a time to report back to the practice.'
    ]
  }
  if(kind==='backlog'&&/\b(?:safety|compliance|incident)\b/i.test(text)&&/\b(?:configur\w+|permissions?|access|roles?)\b/i.test(text)){
    return [
      'If a supervisor cannot find a safety report, I would start by asking who filed it and who should be able to see it. A missing report and a permissions issue can look identical to the person waiting for an answer.',
      'I would bring two cases to refinement. The supervisor who needs to act should see the report, and someone outside the review group should not. That gives Engineering and QA a way to reproduce the problem and check that the fix preserves access boundaries.'
    ]
  }
  if(kind==='reporting'&&/\baudiences?\b/i.test(text)&&/\bcampaigns?\b/i.test(text)&&/\bCRM\b/i.test(text)){
    return [
      'When a campaign report and a CRM export disagree on audience size, the most useful thing I can show the campaign owner is which records account for the difference.',
      'I would compare the lists by customer, separate intentional exclusions from unexplained losses and check the remaining records against the campaign rules. If eligible customers disappear during transfer, I would flag the affected segment before the next send.'
    ]
  }
}

export function coverageNote(label,text){
  if(!text)return ''
  const checks=[]
  if(/\b(?:outcome|result|completion)\b/i.test(label)&&!(/\b(?:completed|resolved|recovered|reduced|increased|prevented|saved|enabled|went live|resulted|improved|delivered|restored)\b/i.test(text)))
    checks.push('Check the outcome separately. Scope and activity alone do not show what changed.')
  if(/competing priorit|balancing|trade.?off/i.test(label))
    checks.push('Check which priority changed, how you tracked the decision and what happened for the customer.')
  if(/business problem|decision/i.test(label))
    checks.push('Check who used this work and which decision it informed.')
  return checks.join(' ')
}

export function narrative(ctx,source){
  // A report description can contain unrelated executive findings in a
  // separate sentence. Use the complete planning sentence when it stands alone.
  const text=source.firstPerson
  const first=text.split(/(?<=\.) /)[0]
  if(focusOf(ctx.role)==='reporting'&&/^I built .*reports? for /i.test(first)&&
      /\. Developed .*reports? and presented /i.test(text)&&!checkPassage(ctx,first,[source.id]).issues.length)return first
  return text
}
