import test from 'node:test'
import assert from 'node:assert/strict'
import {chat,intent,asksPay} from './application-chat.mjs'

const job={company:'MockCo',title:'Payments Manager',url:'https://job-boards.greenhouse.io/mockco/jobs/12345',descriptionKind:'full',description:'Manage payments. '.repeat(2200)+'\nSalary range $105,000–$115,000 USD annually.'}
const opts={job,signal:new AbortController().signal,turns:[],questions:[],request:'What is the listed salary?',progress(){}}
test('whole chat quotes salary in a long posting and verifies follow-ups without a model',async()=>{
  const out=await chat(opts)
  assert.match(out.feedback,/\$105,000–\$115,000 USD annually/)
  assert.deepEqual(out.changes,[])
  const next=await chat({...opts,turns:[out],request:'Are you sure?'})
  assert.equal(next.feedback,out.feedback)
  assert.equal(asksPay('Pay attention to my projects'),false)
})
test('partial pay lookup checks only the exact role and signals uncertainty on mismatch',async()=>{
  const partial={...job,description:'Source summary only',descriptionKind:'summary'}
  const ok=await chat({...opts,job:partial,readPosting:async url=>{assert.equal(url,job.url);return job}})
  assert.equal(ok.partial,false)
  assert.match(ok.feedback,/\$105,000/)
  const missing=await chat({...opts,job:partial,readPosting:async()=>({...job,company:'Elsewhere'})})
  assert(missing.partial)
  assert.match(missing.feedback,/couldn’t verify/)
  assert.doesNotMatch(missing.feedback,/\$105,000/)
})
test('discussion vetoes edit verbs and affirmative follow-ups enable staging',()=>{
  for(const s of ["Don't suggest edits just yet","I don't want you to rewrite it","Should I rewrite my summary?",'What would you revise?','Rewrite later, feedback only'])assert.equal(intent(s),'discuss',s)
  for(const s of ['Apply the changes we discussed','Please use the second suggestion','Revise both documents','Rewrite without adding facts'])assert.equal(intent(s),'edit',s)
})
test('factual lookups leave project comparisons and mixed questions in whole-application chat',()=>{
  assert(asksPay('What does this role pay?'))
  assert(!asksPay('Compare my projects for a pay transparency platform'))
  assert(!asksPay('What are the salary and travel requirements?'))
})

test('posting salary phrasing and follow-up use verified text without model inference',async()=>{
  for(const request of ['What does the posting list for salary?','What does the employer offer for compensation?','What does the job pay?']){
    const out=await chat({...opts,request,model:{create(){throw Error('Unexpected model call')}}})
    assert.match(out.feedback,/105,000–\$115,000/)
    assert.equal((await chat({...opts,turns:[out],request:'What is the range?'})).feedback,out.feedback)
  }
  assert(!asksPay('What does the posting say about salary and benefits?'))
})
const advice={...opts,job:{...job,resume:'ALEX\nEXPERIENCE\n• Built reports.',coverLetter:'I test payments.'},
  model:{create:async()=>({destroy(){},prompt:async body=>{
    const letter=JSON.parse(body).current.find(r=>r.id.startsWith('L'))
    return JSON.stringify({feedback:'Focus',changes:[{id:letter.id,after:'I test invoices.',why:'Clarity'}]})
  }})}}
test('advice discards valid unsolicited edits but explicit revision permits them',async()=>{
  for(const request of ['How can I improve my resume?','How do I rewrite my summary?'])
    assert.deepEqual((await chat({...advice,request})).changes,[])
  assert.equal((await chat({...advice,request:'Please rewrite both documents'})).changes.length,1)
})
test('content constraints permit edits, vetoes forbid them and line review filters compact phones',async()=>{
  assert.equal(intent('Rewrite my summary but do not mention Java'),'edit')
  assert.equal(intent("Revise both but don’t include metrics"),'edit')
  assert.equal(intent('Do not rewrite my summary'),'discuss')
  const {passages}=await import('./review-ai.mjs')
  assert.deepEqual(passages('coverLetter','Contact me directly at 2025550101.'),[])
})

test('asking for tips never stages a rewrite',async()=>{
  assert.deepEqual((await chat({...advice,request:'Any tips to improve my resume?'})).changes,[])
  assert.equal(intent('Please improve my resume'),'edit')
})

test('salary advice uses both documents even after a verified posting lookup',async()=>{
  const lookup=await chat(opts)
  for(const request of ['Does my experience justify asking for a higher salary?',
    'Is the salary competitive?', 'How can I negotiate compensation?', 'What is the salary and am I a fit?',
    'Is this pay fair for my background?', 'Should I mention wages in my letter?']){
    const out=await chat({...advice,turns:[lookup],request,model:{create:async()=>({destroy(){},prompt:async body=>{
      const {current}=JSON.parse(body)
      assert(current.some(x=>x.id.startsWith('R')))
      assert(current.some(x=>x.id.startsWith('L')))
      return '{"feedback":"Discuss scope."}'
    }})}})
    assert.equal(out.feedback,'Discuss scope.',request)
    assert.deepEqual(out.changes,[])
  }
  for(const request of ['Salary?', 'What’s the posted salary range?', 'How much does this position pay?',
    'Does the posting include a salary range?', 'Show me the base pay for this role.']){
    assert(asksPay(request),request)
  }
})

test('conversational posting questions still work offline without capturing advice or mixed requests',async()=>{
  const facts=['What is the salary listed in the posting?', 'What salary range is listed?',
    'Can you tell me the salary?', 'Does it list a salary?', 'How much does it pay?',
    'What does this role pay per year?', 'Please show me the pay band for this position.',
    'What compensation does the employer offer?', 'Is a salary range provided in this listing?']
  for(const request of facts){
    const reply=await chat({...opts,request})
    assert.equal(reply.payLookup,true,request)
    assert.match(reply.feedback,/105,000–\$115,000/)
    assert.deepEqual(reply.changes,[])
  }
  for(const request of ['What salary should I ask for?', 'What is the salary expectation?',
    'Does it pay enough for my experience?', 'Can you tell me the salary and assess my fit?',
    'How much does it pay compared with my current job?', 'What salary range is realistic for me?',
    'Can you tell me the salary? Should I negotiate?']){
    assert.equal(asksPay(request,[{payLookup:true}]),false,request)
  }
})

test('factual salary variants still quote the posting without invoking a model',async()=>{
  for(const request of ['What is the salary per year?','Is there salary information?',
    'What is the salary for this position according to the job posting?',
    'Can you check the posting for salary?','What is the pay range for this role in USD?',
    'Does the job posting mention salary or compensation?','Is a salary listed in the job post?']){
    assert.equal(asksPay(request),true,request)
    const out=await chat({...opts,request})
    assert.match(out.feedback,/105,000–\$115,000/)
    assert.deepEqual(out.changes,[])
  }
  for(const request of ['Check the posting for salary and advise me','Is there salary information I should add?',
    'What is the salary per year I should ask for?','Does the job posting mention salary or benefits?'])
    assert.equal(asksPay(request),false,request)
})
