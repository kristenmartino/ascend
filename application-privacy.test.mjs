import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewInput} from './review-ai.mjs'
import {safeQuestions,chat,documents,screeningContext,stageChanges} from './application-chat.mjs'

const job={company:'Example',title:'Payments manager',descriptionKind:'full',description:'Own billing.',
  resume:'ALEX EXAMPLE\n2025550101\nEXPERIENCE\n• Improved provider migrations.',
  coverLetter:'Dear team,\nI support payment providers.\nBest,\nAlex Example',
  answers:'Salary expectations\n$123451\nSponsorship: yes',
  versions:[{number:1,resume:'ALEX EXAMPLE\nEXPERIENCE\n• Tested a billing release.',
    coverLetter:'I work in billing.\nKind regards,\nAlex Example',answers:'Expected pay: $137552'}]}
test('chat protects signatures and free-form answers across current, historical and follow-up context',async()=>{
  const questions=screeningContext({questions:[{kind:'text',label:'Describe a project'},{kind:'text',label:'Salary expectations'}],answers:['Led reporting','$147663']})
  const turns=[{request:'Try again',feedback:'Example',changes:[{after:'Call 2025550102',decision:'rejected'}]}]
  let body
  const model={create:async()=>({destroy(){},prompt:async raw=>{body=raw;return '{"feedback":"Discussed"}'}})}
  await chat({job,questions,turns,request:'Review my application',model,signal:new AbortController().signal,progress(){}})
  assert.match(body,/Tested a billing release/)
  assert.match(body,/Led reporting/)
  assert.doesNotMatch(body,/Alex Example|123451|137552|147663|202555010|Sponsorship/i)
  const rows=documents(job)
  assert(!rows.some(r=>/Best,|Alex Example/i.test(r.text)))
  const letter=rows.find(r=>r.text.startsWith('I support'))
  assert.throws(()=>stageChanges(job,rows,[{id:letter.id,after:'Please call 2025550103.'}]))
  assert(stageChanges(job,rows,[{id:letter.id,after:'I support billing.'}]).coverLetter.endsWith('Best,\nAlex Example'))
})

test('unflagged personal screening answers stay out of the cache, retries, rankings and follow-ups',async()=>{
  const labels=['Street address','Do you need a work permit?','Expected annual earnings','Describe your work on payments']
  const questions=screeningContext({questions:labels.map(label=>({kind:'text',label})),answers:['123 Fiction Street','Yes','USD 123456','Tested invoices']})
  const inputs=[JSON.stringify(questions)]
  const model={create:async()=>({destroy(){},prompt:async body=>{inputs.push(body);return '{"feedback":"Review complete"}'}})}
  const opts={job:{...job,resume:job.resume+'\nPROJECTS\n• Built Atlas for payments testing.'},questions,model,signal:new AbortController().signal,progress(){}}
  const turn=await chat({...opts,turns:[],request:'Review this application'})
  await chat({...opts,turns:[turn],request:'Compare projects'})
  await chat({...opts,turns:[turn],request:'What else?'})
  // Simulate old cached answers reaching a capacity retry without initial filtering.
  const unsafe=questions.map((q,i)=>({...q,answer:['123 Fiction Street','Yes','USD 123456','Tested invoices'][i]}))
  const retry={create:async()=>({destroy(){},prompt:async body=>{
    inputs.push(body)
    if(inputs.length===5)return null
    return JSON.parse(body).source?'Tested invoices':'{"feedback":"Reviewed"}'
  }})}
  const result=await chat({...opts,model:retry,questions:unsafe,turns:[turn],request:'Review again'})
  assert(result.sectioned)
  assert.equal(inputs.length,7)
  for(const body of inputs){
    assert.doesNotMatch(body,/123 Fiction Street|"Yes"|123456/)
    if(JSON.parse(body).projects)assert.doesNotMatch(body,/Tested invoices/)
    else assert.match(body,/Tested invoices/)
  }
})

test('headers and interior thanks preserve body offsets, history and trailing signature',async()=>{
  const coverLetter='Alex Example\r\nDear team,\r\nThank you\r\n  I test payments.\r\nBest,\r\nAlex Example'
  const role={...job,coverLetter,versions:[{resume:job.resume,coverLetter:coverLetter.replace('test','tested')}]}
  const rows=documents(role),body=rows.find(r=>r.text==='I test payments.')
  assert(body)
  assert.equal(stageChanges(role,rows,[{id:body.id,after:'I test invoices.'}]).coverLetter,coverLetter.replace('payments','invoices'))
  assert(!rows.some(r=>/Alex Example|Best,/.test(r.text)))
  let input
  await chat({job:role,questions:[],turns:[],request:'Review',signal:new AbortController().signal,progress(){},
    model:{create:async()=>({destroy(){},prompt:async raw=>{input=raw;return '{"feedback":"Done"}'}})}})
  assert.match(input,/I tested payments/)
  assert.doesNotMatch(input,/Alex Example|Best,/i)
  for(const text of ['Alex Example\nDear team,\nI test payments.','Dear team,\nThank you\nI test payments.'])
    assert(documents({...job,coverLetter:text}).some(r=>r.text==='I test payments.'))
})

test('postal headers, location answers and initials never enter letter review or history',async()=>{
  const {passages}=await import('./review-ai.mjs')
  const header='Alex Q. Example\r\n123 Fiction Street\r\nSpringfield, ZZ 00000\r\n'
  const coverLetter=header+'Dear Dr. Smith,\r\nI test payments.\r\nSincerely,\r\nAlex Q. Example'
  const role={...job,coverLetter,versions:[{resume:job.resume,coverLetter:coverLetter.replace('test','tested')}]}
  assert.deepEqual(passages('coverLetter',coverLetter,job.resume).map(x=>x.text),['I test payments.'])
  const questions=screeningContext({questions:['Home city','Where do you currently live?','Describe your work'].map(label=>({kind:'text',label})),answers:['Springfield','Fictionville','Built reports']})
  let body
  await chat({job:role,questions,turns:[],request:'Review',signal:new AbortController().signal,progress(){},
    model:{create:async()=>({destroy(){},prompt:async raw=>{body=raw;return '{"feedback":"Done"}'}})}})
  assert.doesNotMatch(JSON.stringify([body,questions]),/Springfield|Fiction|Alex Q|Sincerely|00000/i)
  for(const phrase of ['I test payments','I tested payments','Built reports'])assert(body.includes(phrase))
  const rows=documents(role),letter=rows.filter(r=>r.field==='coverLetter'&&r.editable)
  assert.equal(letter.length,1)
  assert.equal(stageChanges(role,rows,[{id:letter[0].id,after:'I test invoices.'}]).coverLetter,coverLetter.replace('payments','invoices'))
})

test('location questions with varied wording withhold the answer but preserve professional state examples',()=>{
  const labels=['What city are you in?','Location','Which state do you live in?','In what region are you based?','Describe the current state of a process you improved']
  const rows=screeningContext({questions:labels.map(label=>({label,kind:'text'})),answers:['Example City','Fictionville','ZZ','Midwest','Automated invoice checks']})
  assert(rows.slice(0,4).every(r=>r.answer==='[personal decision withheld]'))
  assert.equal(rows.at(-1).answer,'Automated invoice checks')
})

test('professional geography and software questions retain evidence without exposing mixed location requests',()=>{
  const work=['Describe a product you launched in a new country market.',
    'Tell us about a multi-location rollout you led.',
    'What experience do you have with location-based services?',
    'Describe your work with city government clients.',
    'Explain a time you localized a product for another country.',
    'Which state management library do you prefer?',
    'Describe an example of using location data to improve delivery.',
    'Describe your experience with multi-country payments.']
  const personal=['What city are you in?','Location','Which state do you live in?','Where are you based?',
    'County of residence','What region are you in?','Your current location data',
    'What is your location and what experience do you have with location-based services?',
    'Describe your location data project and tell us which state you live in.']
  const questions=[...work,...personal].map(label=>({label,kind:'textarea'}))
  const rows=screeningContext({questions,answers:questions.map(()=>'Example')})
  for(const [i,row] of rows.entries())assert.equal(row.answer,i<work.length?'Example':'[personal decision withheld]',row.question)
})

test('personal and mixed answers stay out of both editors, legacy cache replay and ranking retries',async()=>{
  const labels=['What is your full legal name?','Are you legally allowed to work in the US?',
    'What is your desired hourly rate?','Describe a payments project and give your preferred name',
    'Describe your work and whether you are permitted to work here',
    'Describe a project and share your minimum daily rate','What are your wage expectations?',
    'Describe your experience and confirm work authorisation','Describe your project and desired base package']
  const questions=labels.map(label=>({label,kind:'text'}))
  const answers=['Jamie Fiction','Yes','$57',...labels.slice(3).map((_,i)=>'PrivateValue'+i)]
  for(const [i,q] of questions.entries()){
    const input=reviewInput({job,q,text:answers[i],request:'Explain',turns:[]})
    assert.equal(input.current,'',q.label)
  }
  questions.push({label:'Additional information',kind:'textarea'},{label:'Describe a payments project',kind:'text'})
  answers.push('PrivateValueOther','Example rollout')
  const live=screeningContext({questions,answers})
  const legacy=questions.map(({label},i)=>({question:label,answer:answers[i]}))
  assert.deepEqual(safeQuestions(legacy),live)
  assert(live.slice(0,-1).every(x=>x.answer==='[personal decision withheld]'))
  assert.equal(live.at(-1).answer,'Example rollout')
  const calls=[]
  const model={create:async()=>({destroy(){},prompt:async body=>{
    calls.push(body)
    if(calls.length===1)return null
    return JSON.parse(body).source?'Evidence':'{"feedback":"Example rollout","changes":[]}'
  }})}
  const opts={job:{...job,resume:job.resume+'\nPROJECTS\n• Built Atlas for payments testing.'},
    questions:legacy,model,signal:new AbortController().signal,progress(){}}
  const turn=await chat({...opts,turns:[],request:'Review the whole application'})
  assert(turn.sectioned)
  await chat({...opts,turns:[turn],request:'Revise my cover letter'})
  for(const body of calls)assert.doesNotMatch(body,/Jamie Fiction|"Yes"|\$57|PrivateValue/)
  assert.match(calls.at(-1),/Example rollout/)
  calls.length=0
  await chat({...opts,turns:[turn],request:'Compare my projects'})
  assert.equal(calls.length,2)
  for(const body of calls)assert.doesNotMatch(body,/"questions"|Example rollout|Jamie Fiction|"Yes"|\$57|PrivateValue/)
})
