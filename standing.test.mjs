import test from 'node:test'
import assert from 'node:assert/strict'
import {defaults,fields,suggest} from './standing.mjs'

const us={country:'US',location:'Remote',company:'Example'}
const prefs={...defaults,workUS:'Yes',sponsorUS:'No',preferredName:'Sam',pronouns:'They/them',sms:'No',background:'Yes',
  driving:'Yes',privacy:'Acknowledge at review',demographic:'Skip optional, decline required',pay:'Negotiable, ask for a number',startDate:'Three weeks'}
const ask=(label,extra={},p=prefs,job=us)=>suggest(job,{label,kind:'combo',choices:['Yes','No'],...extra},p)
test('standing preferences have no applicant-specific defaults',()=>{
  assert.deepEqual(Object.keys(defaults),fields.map(f=>f.key))
  assert(Object.values(defaults).every(x=>x===''))
  for(const f of fields)assert(f.choices.length?!f.choices.includes(''):f.maxLength>0)
  assert.equal(ask('Preferred Name',{kind:'text',choices:[]},defaults),null)
  assert.equal(ask('Are you willing to complete a background check?',{},Object.create(prefs)),null)
  assert.equal(ask('Privacy Policy Acknowledgement',{},defaults),null)
})
test('ordinary eligibility is exact and scoped to the country and sponsorship period',()=>{
  const auth='Are you authorized to work in the United States?'
  assert.deepEqual(ask(auth),{key:'workUS',value:'Yes',kind:'answer'})
  assert.equal(ask(auth,{},prefs,{country:'Canada'}),null)
  assert.equal(ask('Are you a U.S. citizen?'),null)
  assert.equal(ask('Are you legally authorized to work in the country where this job is located without any restrictions?'),null)
  assert.equal(ask('Will you now or in the future require sponsorship?').value,'No')
  const future='Will you require immigration sponsorship at any point in the future to maintain authorization to work in the United States?'
  assert.equal(ask(future).value,'No')
  assert.equal(ask(future,{},{...prefs,sponsorUS:'Yes'}),null)
  assert.equal(ask(auth,{choices:['Yes','YES','No']}),null)
  assert.equal(ask(auth,{blocked:true}),null)
  assert.equal(ask(auth,{personal:true}),null)
})
test('names use a valid private preference and only fit a matching control',()=>{
  const q={kind:'text',choices:[]}
  assert.deepEqual(ask('Preferred Name',q),{key:'preferredName',value:'Sam',kind:'answer'})
  for(const label of ['Legal name','Preferred name and date of birth','Full name','Preferred name and pronouns'])assert.equal(ask(label,q),null)
  for(const preferredName of ['Sam\nTest','<b>Sam</b>', 'x'.repeat(61),false,{}])assert.equal(ask('Preferred Name',q,{preferredName}),null)
  assert.equal(ask('Preferred Name',{...q,limit:2}),null)
})
test('personal prompts return reminders only, never signatures or screening releases',()=>{
  assert.deepEqual(ask('Are you willing to undergo a background check?',{personal:true}),{key:'background',value:'Yes',kind:'review'})
  assert.equal(ask('Do you consent to receiving follow up communication via text message (or SMS message) regarding your application to the phone number you provided? *').value,'No')
  for(const label of ['I authorize the background investigation','Sign here','I authorize credit checks',
    'Do you consent to receiving advertisements via text?','I acknowledge the candidate privacy notice and agree to arbitration.',
    "Applicant's Statement",'Acknowledge/Accept','I consent to demographic data processing','I certify my answers are true.'])assert.equal(ask(label),null)
  assert.equal(ask('What is your desired salary?').kind,'review')
  assert.equal(ask('What is your available start date?').kind,'review')
})
test('only narrow required notices get an acknowledgment suggestion',()=>{
  const label="I acknowledge and agree to Zip’s candidate privacy statement."
  assert.deepEqual(ask(label,{personal:true}),{key:'privacy',value:'Yes',kind:'acknowledgment'})
  assert.equal(ask(label,{required:false}),null)
  assert.equal(ask(label,{choices:['Yes and send marketing','No']}).value,'')
  assert.deepEqual(ask('',{reason:'consent'}),{key:'privacy',value:'',kind:'review'})
  assert.equal(ask('',{reason:'consent'},defaults),null)
})
test('demographic answers never disclose identity and pronouns require explicit input',()=>{
  const q={personal:true,choices:['They/them/theirs','I prefer not to say']}
  assert.deepEqual(ask('Pronouns',q),{key:'pronouns',value:'They/them/theirs',kind:'review'})
  assert.equal(ask('Pronouns',q,defaults),null)
  assert.equal(ask('Pronouns',{...q,required:false},{pronouns:'Prefer not to say'}),null)
  assert.equal(ask('Pronouns',q,{pronouns:'Prefer not to say'}).value,'I prefer not to say')
  assert.equal(ask('How would you describe your gender identity?',q).value,'I prefer not to say')
  assert.equal(ask('Gender',{...q,required:false}),null)
  assert.equal(ask('Gender',{...q,required:false},{demographic:'Decline when offered'}).value,'I prefer not to say')
  assert.equal(ask('Veteran status').value,'')
})
test('unrestricted eligibility is separate and never implies citizenship',()=>{
  const label='Are you legally authorized to work in the country where this job is located without any restrictions?'
  const p={...prefs,workFreeUS:'Yes'}
  assert.equal(ask(label,{},p).value,'Yes')
  assert.equal(ask(label,{},p,{country:'UK'}),null)
  assert.equal(ask(label,{},{...p,workUS:'No'}),null)
  assert.equal(ask('Are you a U.S. citizen?',{},p),null)
})
test('numeric salary uses a selected strategy and an unambiguous annual band or asks',()=>{
  const salary='What is your desired salary?'
  const p={pay:'Negotiable, use midpoint'},job={...us,pay:'$101,200–$126,500 / year'}
  const n={kind:'number',choices:[]}
  assert.equal(ask(salary,n,p,job).value,'113850')
  assert.equal(ask(salary,n,{pay:'Negotiable, use lower end'},job).value,'101200')
  assert.equal(ask(salary,n,p,{...us,pay:'Researched: $100,000-$120,000'}).value,'110000')
  assert.equal(ask(salary,n,prefs,job).value,'')
  assert.equal(ask(salary,{kind:'text',choices:[]},p,job).value,'Negotiable')
  for(const pay of ['$20–$30/hr','CAD $110000-$120000','','$240000-$120000','Bonus $100000-$120000'])
    assert.equal(ask(salary,n,p,{...us,pay}).value,'')
  assert.equal(ask(salary,{choices:['$101,000 - 110,000','$111,000 - 120,000']},p,job).value,'$111,000 - 120,000')
  assert.equal(ask(salary,{choices:['$101,000 - 120,000','$111,000 - 120,000']},p,job).value,'')
})
test('availability, travel threshold and willingness to discuss relocation are distinct',()=>{
  const p={startDate:'ASAP',travel:'Under 20%',relocation:'Yes, discuss terms'}
  assert.equal(ask('What is your available start date?',{kind:'text',choices:[]},p).value,'ASAP')
  assert.equal(ask('Are you willing to travel up to 19%?',{},p).value,'Yes')
  for(const n of [20,25,100])assert.match(ask('Are you willing to travel '+n+'%?',{},p).value,/Reconsider/)
  assert.equal(ask('Are you willing to relocate?',{},p).kind,'review')
  assert.equal(ask('Will you relocate before starting?',{},p),null)
})
