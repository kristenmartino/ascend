import {projectStatement,projectPurpose} from './phrasing.mjs'
import {equivalentMeasure} from './measure.mjs'
import {equivalentAgency} from './agency.mjs'
import {placementDuration,equivalentObservation,equivalentQualification} from './qualifications.mjs'

// Compare the complete wording from a single cited item. Never combine
// partial matches from separate sources. The final reviewer still sees
// the entire passage, source and limits.
export function equivalent(e,line){
  if(!line||line.length>1000||e.text.length>1000||!Array.isArray(e.limits)||
    !e.limits.every(x=>typeof x==='string')||/[;\r\n]/.test(line))return false
  return projectStatement(e)===line||projectPurpose(e)===line||placementDuration(e,line)||equivalentQualification(e,line)||equivalentMeasure(e,line)||equivalentAgency(e,line)||equivalentObservation(e,line)
}
