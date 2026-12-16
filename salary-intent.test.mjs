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
