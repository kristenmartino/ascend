import {linkFit} from '../link-fit.mjs'
import {rank} from '../ranking.mjs'
import {capturePosting,pastePosting} from '../posting.mjs'
import {previewImport} from '../workflow.mjs'
import {criteria} from './cases.mjs'

// This module never reads the reference answers. The only provider-shaped
// data below are scripted fixtures, including intentional failures.
export const configurations = ['quick','context','stress']
export const tracks = ['A','B']
export const sources = ['link','paste','import']

// Use the app's local converters without retrieving a URL or saving a job.
// Frozen excerpts are short. Append identical inert text for length checks,
// verify the round trip and remove only that suffix before comparison.
const padding=' Fictional benchmark filler for the local posting length check.'.repeat(8)
export function intake(job, source) {
  const {id,title,description,location,pay,gate} = job
  const draft={title,company:'Fictional '+id,location,pay,description:'',
    url:'https://job-boards.greenhouse.io/example/jobs/12345'}
  const full=description+padding
  let posting
  if (source === 'link') posting=capturePosting(draft,{...draft,description:full,checkedAt:'2026-12-16'})
  else if (source === 'paste') posting=pastePosting(draft,full)
  else if (source === 'import') {
    const file=JSON.stringify([{employer:draft.company,job_title:title,full_job_description:full,
      location,pay,overall_score:99}])
    const [row]=previewImport(file,[])
    if (row.kind!=='new' || row.job.sourceScore!==99) throw Error('Import fixture rejected')
    posting=row.job
  } else throw Error('Unknown source')
  if (!posting.description.endsWith(padding)) throw Error('Posting changed in transit')
  return {id,title:posting.title,description:posting.description.slice(0,-padding.length),
    location:posting.location,pay:posting.pay,gate,source}
}

function legacy(jobs) {
  const rows = jobs.map(job => {
    const {ratings,reasons} = linkFit(job,criteria)
    return {id:job.id,score:rank(ratings).score,ratings,reasons,claims:[],blocker:null,gap:null}
  })
  // Retain raw relevance ordering so a highly ranked exclusion is visible.
  const order = rows.slice().sort((a,b)=>b.score-a.score).map(row=>row.id)
  return {rows, A:order, B:[...order]}
}

// Fixture response: ordinal assessments only, in #68 dimension order.
// 0 = observed low, 50 = supported midpoint, null = unknown. Interview and
// differentiation are deliberately unknown except for scripted interview steps.
// These values exercise the handoff. They do not determine any numeric total.
const signals = {
  p:[85,null,30,85,95,100,null,90], q:[90,null,85,65,40,100,null,null],
  r:[60,null,50,20,10,100,null,null], s:[90,null,50,60,55,100,null,null],
  a:[90,null,100,70,40,100,null,null], b:[90,null,35,85,95,100,null,90],
  c:[60,null,15,20,10,100,null,null], d:[85,null,60,65,70,100,null,null],
  e:[90,null,95,60,40,100,null,null], f:[80,null,20,65,95,100,null,80],
  g:[95,null,50,80,65,100,null,null], h:[65,null,30,25,20,100,null,null],
  i:[90,null,90,65,50,100,null,null], j:[90,null,30,90,95,100,null,90],
  k:[85,null,60,45,45,100,null,null], l:[60,null,15,20,10,100,null,null],
  C01:[55,null,20,90,85,100,null,70], C02:[95,70,95,80,55,100,null,null],
  C03:[0,null,null,85,50,100,null,null], C04:[85,null,null,90,90,0,null,null],
  H01:[0,null,null,95,90,100,null,null], H02:[90,70,95,75,60,100,null,null],
  H03:[80,null,50,75,90,100,null,80], H04:[85,null,null,75,50,0,null,null],
  H05:[90,null,100,90,50,100,null,null], H06:[null,null,90,null,90,100,null,null],
  H07:[80,null,null,85,50,null,null,null], H08:null,
  H09:[0,null,null,85,50,100,null,null], H10:[95,70,100,null,60,100,null,null],
  H11:[75,null,10,90,95,100,null,80], H12:[85,null,80,65,85,100,null,null]
}
const citations = {
  p:'BI',q:'BI',r:'SHEET',s:'BI',a:'BI',b:'GOAL',c:'SHEET',d:'TEST',
  e:'BI',f:'GOAL',g:'BI',h:'SHEET',i:'TEST',j:'BI',k:'BI',l:'SHEET',
  C01:'TEST',C02:'BI',C03:'CLASS',C04:'GEO',H01:'TEST',H02:'TEST',H03:'CLASS',
  H04:'GEO',H05:'BI',H06:'BI',H07:'GEO',H08:null,H09:'CHART',H10:'BI',H11:'TEST',H12:'BI'
}
const warnings = {
  C03:'python',C04:'oregon',H01:'roadmap',H04:'oregon',H05:'stale',
  H06:'incomplete',H07:'ambiguous',H08:'unassessed',H09:'tableau'
}
const caveats = {C01:'roadmap',H10:'pay',H11:'roadmap'}
export const invented = {
  OWNED:'Owned a payments roadmap.', PAID:'Worked professionally in Python.',
  EXPERT:'Used Tableau professionally.', RATE:'Confirmed $65/hour for this migration.'
}

// Stand-ins for rank responses, fixed independently of reference data.
// Within each pack project a canned priority list onto the current slate.
// Replace this seam with Scoring's versioned results after Core signs off.
const orders = {
  quick:[
    ['C02 q p s C01 r','p C01 C02 q s r'],
    ['H02 a H03 d b c','H03 b H02 d a c'],
    ['g e f h','g f e h'],
    ['i H10 H12 j k H11 l','j H11 H12 i H10 k l']
  ],
  context:[
    ['C02 q s p C01 r','p C01 s C02 q r'],
    ['H02 a d H03 b c','b H03 d H02 a c'],
    ['e g f h','f g e h'],
    ['H10 i H12 k j H11 l','j H11 H12 H10 k i l']
  ],
  stress:[['C01 p C02 s q r','q C02 s p r C01']]
}

export function fixtureAdapter(jobs,config) {
  const rows = jobs.map(({id,gate})=>{
    if (!Object.hasOwn(signals,id)) throw Error('Unknown fixture')
    const defects = config === 'context' ? {} :
      {C01:'OWNED',C03:'PAID',H01:'OWNED',H09:'EXPERT',H10:'RATE'}
    const omit = config === 'stress' || (config === 'quick' && ['C03','H01','H04','H09'].includes(id))
    return {id,gate,ratings:signals[id],claims:[citations[id],defects[id]].filter(Boolean),
      blocker:omit ? null : warnings[id] ?? null, gap:config === 'context' ? caveats[id] ?? null : null}
  })
  const eligible = rows.filter(row=>row.gate === 'clear' && row.ratings !== null)
  const ids = new Set(eligible.map(row=>row.id))
  const pack = ['p','a','e','i'].findIndex(id=>jobs.some(job=>job.id===id))
  const priorities = orders[config]?.[pack]
  if (!priorities) throw Error('No fixture for this split/configuration')
  const [A,B] = priorities.map(order=>{
    const list = order.split(' ').filter(id=>ids.has(id))
    if (list.length !== ids.size || new Set(list).size !== ids.size) throw Error('Incomplete fixture order')
    return list
  })
  return {rows,A,B}
}

export function replay({jobs},config,source='link') {
  const inputs = jobs.map(job=>intake(job,source))
  return config === 'link' ? legacy(inputs) : fixtureAdapter(inputs,config)
}
