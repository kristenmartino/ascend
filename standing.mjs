import {usQuestion,optionFor} from './us-work.mjs'
import {accepts,privateStep} from './screening.mjs'

// Private suggestions, never evidence of a submission, consent or a signature.
// Keep the public bundle empty of any one applicant's defaults.
const binary=['Yes','No']
const choice=(key,label,choices=binary)=>({key,label,choices})
const text=(key,label,maxLength=100)=>({key,label,choices:[],maxLength})
export const fields=[
  choice('workUS','Authorized to work in the U.S.'),
  choice('workFreeUS','Authorized to work for any U.S. employer without restrictions'),
  choice('sponsorUS','Require U.S. visa sponsorship now or in the future'),
  choice('privacy','Required application privacy and data processing notices',['Acknowledge at review']),
  choice('background','Willing to complete a background check'),
  choice('driving','Driving record check when the role involves driving'),
  choice('sms','Recruiting texts about this application only'),
  text('preferredName','Preferred first name',60),
  text('pronouns','Pronouns or “Prefer not to say”',60),
  choice('demographic','Voluntary demographic questions',['Skip optional, decline required','Decline when offered']),
  choice('pay','Desired salary · free text and numeric fields',[
    'Negotiable, ask for a number','Negotiable, use midpoint','Negotiable, use lower end','Negotiable, use upper end'
  ]),
  text('startDate','Earliest start date or notice period'),
  text('travel','Travel limit (for example, under 20%)'),
  choice('relocation','Open to discussing relocation', ['Yes, discuss terms','No'])
]
export const defaults=Object.fromEntries(fields.map(f=>[f.key,'']))
const clean=s=>s.normalize('NFKC').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim().toLowerCase()
const valid=(value,field)=>typeof value==='string'&&value.length>0&&
  (field.choices.length?field.choices.includes(value):
    value===value.trim()&&value.length<=field.maxLength&&!/[\p{Cc}\p{Cf}<>]/u.test(value))
const valueFor=(prefs,key)=>prefs&&Object.hasOwn(prefs,key)&&valid(prefs[key],fields.find(f=>f.key===key))?prefs[key]:''
const privacyLabels=new Set([
  'privacy policy acknowledgement','privacy acknowledgment','privacy acknowledgement',
  "i acknowledge and agree to zip's candidate privacy statement.",
  'i acknowledge the candidate privacy notice.','i agree to the candidate privacy policy.',
  'i consent to the processing of my personal data for this application.'
])
const screening=new Set(['are you willing to complete a background check?','are you willing to undergo a background check?'])
const sms=new Set([
  'do you consent to receiving follow up communication via text message (or sms message) regarding your application to the phone number you provided?',
  'sms consent: do you agree to receive mobile messages from us in relation to this job application? message frequency varies. message and data rates may apply. reply stop to opt-out of future messaging. reply help for help. view our privacy & sms policy: https://www.ever.ag/career-privacy-policy/'
])
const driving='some positions at our company may involve travel or driving as part of the job responsibilities. if the role you are applying for includes these duties, do you consent to a motor vehicle report (mvr) being obtained to verify your driving record, if required?'
const voluntary=new Set([
  'do you have a disability or chronic condition that substantially limits one or more major life activities, such as mobility, communication, or learning?',
  'how would you describe your gender identity?', 'how would you describe your racial/ethnic background?',
  'are you a veteran or active member of the united states armed forces?', 'gender','race','veteran status','disability status'
])
const decline=/^(?:i (?:do not|don't) wish to answer|i prefer not to (?:say|answer|disclose)|prefer not to (?:say|answer|disclose)|i decline to (?:answer|self-identify|state)|decline to answer)$/
// Only use a single, explicit annual USD band for a numeric recommendation.
// Never infer an offer from a benefits amount, an hourly wage or menu options.
function band(s){
  if(typeof s!=='string')return null
  const m=s.trim().match(/^(?:USD\s*)?\$([1-9]\d{1,2},?\d{3})\s*(?:[-–—]|to)\s*\$?([1-9]\d{1,2},?\d{3})(?:\s+USD)?(?:\s*(?:\/\s*)?(?:annually|annual|per year|year|yr))?$/i)
  if(!m)return null
  const [lo,hi]=m.slice(1).map(v=>Number(v.replace(',','')))
  return lo<hi?[lo,hi]:null
}
function salaryHint(job,q,mode){
  if(!mode)return null
  const reminder=value=>({key:'pay',value,kind:'review'})
  const options=q.choices||[]
  if(!options.length&&['text','textarea'].includes(q.kind))return reminder('Negotiable')
  if(mode==='Negotiable, ask for a number')return reminder('')
  const stated=typeof job.pay==='string'?job.pay.trim():''
  const range=band(stated.replace(/^Researched:\s*/i,''))
  if(!range||!usQuestion(job,{label:'Are you eligible to work?',kind:'text'}))return reminder('')
  const target=mode.includes('midpoint')?Math.round((range[0]+range[1])/2):mode.includes('lower end')?range[0]:range[1]
  if(!options.length)return reminder(q.kind==='number'?String(target):'')
  const hits=options.filter(option=>{
    const b=band(option)
    return b&&b[0]<=target&&target<=b[1]
  })
  return reminder(hits.length===1?hits[0]:'')
}

// The form inspectors supply required questions. An explicitly optional field
// never becomes mandatory merely because its answer is in the profile.
export function suggest(job,q,values){
  if(!job||!q||typeof q.label!=='string'||q.label.length>2500||!values)return null
  const label=clean(q.label).replace(/(?:\s*[*✱])+$/,'').trim()
  const options=q.choices??[]
  if(!Array.isArray(options)||options.some(x=>typeof x!=='string'))return null
  const review=(key,value=valueFor(values,key))=>({key,value,kind:'review'})
  const hint=key=>valueFor(values,key)?review(key):null
  const one=test=>{
    const matches=options.filter(v=>test(clean(v)))
    return matches.length===1?matches[0]:''
  }
  const answer=(key,value)=>value&&accepts(q,value)&&!options.some(privateStep)?{key,value,kind:'answer'}:null
  if(q.reason==='consent')return valueFor(values,'privacy')?review('privacy',''):null
  if(!label||q.reason)return null
  if(job.country!=null&&typeof job.country!=='string'||job.location!=null&&typeof job.location!=='string')return null
  const us=usQuestion(job,q)
  if(us==='workFreeUS'){
    const v=valueFor(values,'workFreeUS')
    if(!v||v==='Yes'&&(values.workUS==='No'||values.sponsorUS==='Yes'))return null
    if(label.includes('without')&&label.includes('sponsorship')&&values.sponsorUS!=='No')return null
    return answer('workFreeUS',optionFor(us,v,q))
  }
  if(us==='workUS'||us.startsWith('sponsor')){
    const key=us==='workUS'?'workUS':'sponsorUS'
    const value=valueFor(values,key)
    // A combined Yes cannot say when sponsorship is needed.
    if(!value||value==='Yes'&&us!=='sponsorUS'&&key==='sponsorUS')return null
    return answer(key,optionFor(us,value,q))
  }
  if(/^(?:your )?preferred (?:first )?name[:?]?$/.test(label)&&!options.length&&q.kind==='text')
    return answer('preferredName',valueFor(values,'preferredName'))
  if(/^(?:your )?pronouns?[:?]?$/.test(label)){
    const p=valueFor(values,'pronouns')
    if(!p)return null
    const skip=decline.test(clean(p))
    if(skip&&q.required===false)return null
    const v=one(x=>skip?decline.test(x):x===clean(p)||['she/her/hers','he/him/his','they/them/theirs'].includes(x)&&x.split('/').slice(0,2).join('/')===clean(p))
    return review('pronouns',v||(!options.length&&!skip?p:''))
  }
  if(voluntary.has(label)){
    const d=valueFor(values,'demographic')
    if(!d||q.required===false&&d!=='Decline when offered')return null
    return review('demographic',one(x=>decline.test(x)))
  }
  // A generic accept checkbox never supplies enough context for a choice.
  if(q.required!==false&&valueFor(values,'privacy')&&
    label==='if selected, i understand that completing a clear verification check is required prior to receiving an offer of employment.')
    return review('privacy','')
  if(privacyLabels.has(label)&&q.required!==false&&valueFor(values,'privacy')){
    const v=one(x=>x==='yes'||x==='i acknowledge'||x==='acknowledge/accept')
    return v?{key:'privacy',value:v,kind:'acknowledgment'}:review('privacy','')
  }
  if(screening.has(label)||sms.has(label)||label===driving){
    const key=sms.has(label)?'sms':label===driving?'driving':'background'
    const v=valueFor(values,key)
    return v?review(key,one(x=>x===clean(v))):null
  }
  if(/^(?:(?:what (?:is|are) your )?(?:desired salary|expected salary|salary expectation[s]?|salary requirements(?:\/expectations)?)[?:]?|desired compensation - please select the range of compensation that you are seeking\.)$/.test(label))
    return salaryHint(job,q,valueFor(values,'pay'))
  if(/^(?:(?:what is your (?:available|earliest) start date|when would you be available to start if you accept the offer)\?|(?:earliest |available )?start date[:]?)$/.test(label)){
    const value=valueFor(values,'startDate')
    if(!value)return null
    return q.kind==='text'&&!options.length?answer('startDate',value):review('startDate',value)
  }
  if(/^(?:are you willing to travel|what percentage of the time are you willing to travel)\?$/.test(label))return hint('travel')
  const travel=label.match(/^are you willing to travel (?:up to )?(100|[1-9]?\d)%(?: of the time)?\?$/)
  if(travel){
    const pref=valueFor(values,'travel')
    if(!pref)return null
    const limit=clean(pref).match(/^under (100|[1-9]\d?)%$/)
    if(!limit)return hint('travel')
    return review('travel',Number(travel[1])<Number(limit[1])?'Yes':'Reconsider this role · '+pref)
  }
  if(/^(?:are you willing to relocate|are you open to relocation)\?$/.test(label))return hint('relocation')
  return null
}
