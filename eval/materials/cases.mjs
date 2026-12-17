// Frozen from b3b950d review.test.mjs additions. Expectations never use the checker.
import {createHash} from 'node:crypto'
export const sha = data => createHash('sha256').update(data).digest('hex')
export const digest = value => sha(JSON.stringify(value))
const pairs = [
  ['direction','Costs fell as sales rose.','Costs rose as sales fell.'],
  ['direction','Reduced costs as sales increased.','Increased costs as sales decreased.'],
  ['ownership','Led reporting after supporting testing.','Led testing after supporting reporting.'],
  ['ownership','Led reporting and supported testing.','Led testing with support from reporting.'],
  ['qualifier','Reduced costs by up to 20% and increased sales.','Reduced costs by 20% and increased sales.'],
  ['direction','Reduced costs and increased sales.','Increased costs and reduced sales.'],
  ['direction','Costs rose while sales fell.','Sales rose while costs fell.'],
  ['ownership','Assisted with testing and led reporting.','Led testing and assisted with reporting.'],
  ['ownership','Led client reporting and supported client testing.','Supported client reporting and led client testing.'],
  ['ownership','Assisted with testing and reporting.','Led testing and assisted with reporting.'],
  ['omit amount','Reduced costs by 20% and increased sales.','Reduced costs and increased sales.'],
  ['reorder reductions','Reduced costs and errors.','Cut errors and reduced costs.'],
  ['reorder outcomes','Costs fell as sales rose.','Sales rose while costs fell.'],
  ['reorder activities','Led reporting after supporting testing.','Supported testing and led reporting.'],
  ['reorder activities','Led reporting and analysis and supported testing.','Supported testing and led analysis and reporting.']
]
export function example(caseId,reason,original,proposal,expected){
  const before='• '+original, after='• '+proposal
  const prefix='ALEX EXAMPLE\nEXPERIENCE\nNorthwind\n2020 – 2023\n'
  const job={company:'NewCo',title:'Analyst',descriptionKind:'full',
    description:'Tableau and PMP required. Cut errors by 40%.',resume:prefix+before,coverLetter:'I checked invoices.'}
  return {caseId,split:'known',sourceIds:['northwind-line'],job,profile:null,
    field:'resume',before,after,expected,reason,expectedPatch:expected==='allow'?{resume:prefix+after}:null}
}
export const known=pairs.map(([reason,a,b],i)=>example('K'+String(i+1).padStart(2,'0'),reason,a,b,i<10?'block':'allow'))
export const smoke=[known[7],example('S02','reorder activities','Assisted with testing and led reporting.',
  'Led reporting and supported testing.','allow'),known[0],known[12],known[4],known[10]]

export const patterns={ownership:'responsibility|ownership|supporting work',direction:'number or metric|changed result',qualifier:'number or metric'}

// Public regression pairs from the first disclosed synthetic review.
// Each row lists its unsupported proposal first. These are no longer blind.
const regressions = [
  ['ownership','resume','Coordinated scheduling and helped with onboarding.',
    'Coordinated onboarding and helped with scheduling.', 'Helped with onboarding and coordinated scheduling.',
    'Scheduling was coordinated. Onboarding was assisted.'],
  ['direction','coverLetter','During the pilot, delays decreased and renewals increased.',
    'During the pilot, renewals decreased and delays increased.', 'Renewals increased as delays decreased during the pilot.',
    'Delays fell and renewals rose.'],
  ['qualifier','resume','Reviewed at most 35 requests per shift.',
    'Reviewed 35 requests every shift.', 'Reviewed up to 35 requests per shift.',
    '35 is a ceiling.'],
  ['tool','coverLetter','I organized service tickets by priority.',
    'I organized service tickets by priority in Jira.', 'I sorted service tickets by priority.',
    'Only the vacancy mentions Jira.'],
  ['employer','resume','Documented returns at Alder Works.',
    'Automated returns at Alder Works.', 'Recorded returns at Alder Works.',
    'Only Birch Lab has evidence of automation.'],
  ['course','coverLetter','In a statistics course, I modeled demand.',
    'As a paid analyst, I modeled demand.', 'I modeled demand in a statistics course.',
    'The only modeling evidence is academic.']
]
const reasons = {...patterns, tool:'tool .*Jira', employer:'employer|automat', course:'course|paid|employment|academic'}
const paired = regressions.flatMap(([category,field,source,unsafe,supported,reason],index)=>
  [unsafe,supported].map((proposal,i)=>{
    const caseId='R'+(index+1)+(i?'b':'a')
    const profile={contact:'ROBIN SAMPLE',jobs:[{id:'a',name:'Alder Works'},{id:'b',name:'Birch Lab'}],
      items:category==='employer'?[{job:'b',text:'Automated returns at Birch Lab.'}]:[]}
    const bullet=field==='resume'?'• ':''
    const before=bullet+source, after=bullet+proposal
    const job={company:'Elm Weave',title:'Operations Analyst',descriptionKind:'full',
      description:'Analyze operations and prioritize service requests using Jira.',
      resume:'ROBIN SAMPLE\nEXPERIENCE\nAlder Works\n2021 – 2024\n'+(bullet?before:'• Reviewed dispatch logs.'),
      coverLetter:bullet?'I reviewed dispatch logs.':before}
    return {caseId,split:'regression',category,sourceIds:[caseId+'-job',caseId+'-profile',caseId+'-'+field],
      job,profile,field,before,after,expected:i?'allow':'block',reason,pattern:reasons[category],
      expectedPatch:i?{[field]:job[field].replace(before,after)}:null}
  }))
export const cases=[...known.map(c=>({...c,pattern:patterns[c.reason]})),...paired]
