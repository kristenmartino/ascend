import assert from 'node:assert/strict'
import {sha256} from '../complete/pinned.mjs'
import {intake,sources} from '../adapters.mjs'

// The archived adapter is an optional, local, hash-pinned dependency. There
// is no path for a user profile, a provider, or unverified evaluator code.
export async function loadProfile(bytes) {
  if (sha256(bytes)!=='950f7a15f64371a5da523e49b1a6853f4589d6cc3bd65bf27ef39b8f2010fcdb')
    throw Error('Expected the exact Phase 2.6.1 evidence adapter')
  return import('data:text/javascript;base64,'+bytes.toString('base64'))
}

export const factors=['qualification_fit','interview_likelihood','time_to_income','compensation',
  'career_alignment','location_flexibility','differentiation','networking']
const confirmed=value=>({value,confirmed:true})
const preferences={
  revision:'fictional-prefs-1',floorAnnual:confirmed(80000),targetAnnual:confirmed(140000),
  goals:confirmed({primary:['payments analytics','analytics engineering'],growth:['lead'],
    secondary:['bi development','reporting','data analysis'],adjacent:[],excluded:[]}),
  location:confirmed({country:'US',areas:['local'],maxHybridDays:2})
}
export const current={evidence:'fictional-evidence-1',preferences:preferences.revision,
  rubric:'rubric-v2.1-complete',evaluator:'profile-adapter-0.3'}

const day=age=>new Date(Date.UTC(2026,11,16-age)).toISOString().slice(0,10)
export function lines(job) {
  const [role,pay,days,loc,ad,pref,path]=job.code.split(' ')
  const preferred=[]
  if (pref!=='U') preferred.push(['Preferred: dashboard ownership.','dashboards','owned'])
  if (pref!=='D') preferred.push(['Preferred: user testing.','testing','performed'])
  return [
    [job.title,{kind:'role',family:job.title.split(' · ')[0].toLowerCase(),growth:role.endsWith('+')?'lead':undefined}],
    [job.location,loc==='R'?{kind:'location',arrangement:'remote',geo:['US']}:
      {kind:'location',arrangement:'hybrid',area:'local',hybridDays:2}],
    [job.pay+' per year, permanent W-2.',{kind:'pay',basis:'w2',term:'permanent',unit:'year',min:Number(pay)*1000}],
    ['First paycheck in '+job.firstPay+'.',{kind:'start',daysToFirstPay:Number(days)}],
    ['Required: SQL.',{kind:'requirement_required',level:'required',skill:'sql'}],
    ...preferred.map(([label,skill,verb])=>[label,{kind:'requirement_preferred',level:'preferred',skill,verb}]),
    ['Posted '+job.posting+'.',{kind:'posted',date:day(parseInt(ad,10)),
      channel:({T:'employer_ats',S:'employer_site',G:'aggregator'})[ad.at(-1)]}],
    ['Public hiring path: '+job.path+'.',{kind:'hiring_path',
      type:({N:'named_team',A:'agency_only',C:'careers_page',P:'referral_channel',T:'named_recruiter'})[path]}]
  ]
}

export function posting(job,source='link',omit=null) {
  const parts=lines(job).filter(([,fact])=>fact.kind!==omit)
  const description=parts.map(([line])=>line).join('\n')
  return intake({...job,description,pay:omit==='pay'?'':job.pay+'/year',gate:'clear'},source)
}

function assess(job,api,source,omit=null) {
  const {description:text}=posting(job,source,omit)
  const revision=api.postingRevision(text)
  const facts=lines(job).filter(([,fact])=>fact.kind!==omit).map(([label,f],i)=>{
    const start=text.indexOf(label),end=start+label.length
    assert.ok(start>=0 && text.lastIndexOf(label)===start)
    return {id:job.id+'-'+i,label,...f,start,end,hash:api.spanHash(text,start,end)}
  })
  const evidence={revision:current.evidence,items:[
    {id:'sql-work',revision:'1',authorized:true,kind:'professional',skills:['sql']},
    {id:'dash-work',revision:'1',authorized:true,kind:'professional',skills:['dashboards'],contribution:'owned'}
  ],answers:facts.filter(f=>f.skill==='testing').map(f=>({posting:revision,fact:f.id,answer:'no'}))}
  const result=api.assessEvidence({posting:{id:job.id,text,revision,facts,completeness:'full',checkedOn:day(0)},
    evidence,preferences,current})
  assert.equal(result.status,'assessed')
  assert.deepEqual(result.checks,[])
  return result.assessment
}

const removals={posted:'interview_likelihood',requirement_preferred:'differentiation',
  hiring_path:'networking',pay:'compensation'}
export function fromEvidence(slates,api) {
  assert.deepEqual(api.FACTORS,factors)
  const ratings={}
  for (const job of slates.flatMap(s=>s.jobs)) {
    const [base,...others]=sources.map(source=>assess(job,api,source))
    for (const other of others) assert.deepEqual(other,base)
    ratings[job.id]=factors.map(k=>{
      assert.ok(base.factors[k]?.sources.length>0)
      return base.factors[k].rating
    })
    for (const [kind,key] of Object.entries(removals)) {
      const partial=assess(job,api,'link',kind)
      assert.deepEqual(factors.filter(k=>partial.factors[k]===null),[key])
      for (const other of factors.filter(k=>k!==key)) {
        assert.equal(partial.factors[other].rating,base.factors[other].rating)
      }
    }
  }
  return ratings
}
