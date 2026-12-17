import test from 'node:test'
import assert from 'node:assert/strict'
import {privateReview} from './private-review.mjs'
import {parsePreview,formIssue,validDraft} from './question-review.mjs'

const row={label:'Shift',choices:['Day','Night']}
const preview={visible:[row],reasons:['incomplete','location-dependency']}
const partial={status:200,reason:'questions',blocked:'Partial preview',preview}
const material={title:'Planner',company:'Fiction',resume:'Fixture',
  url:'https://jobs.lever.co/fiction/aaaaaaaa-1111-4000-8000-000000000012'}
const job={...material,id:'fiction',status:'Approved',
  versions:[{...material,number:1,approvedAt:'2026-01-01',approvedBy:'fixture'}]}
const snapshot={revision:7,data:{jobs:[job],applicationEmail:'applicant@example.invalid'}}

test('partial Lever labels are display-only even on a save or approval request',async()=>{
  assert.deepEqual(parsePreview(partial),{kind:'partial',visible:[row]})
  assert(formIssue(job,partial))
  assert.equal(validDraft(job,partial,['Day'],true),false)
  const requests=[]
  const context={auth:{user:{id:'fiction'}},snapshot,active:()=>true,latest:async()=>snapshot,
    scan:async()=>partial,request:async()=>{requests.push('storage');throw Error('unexpected record access')}}
  for(const action of ['read','save','confirm','approve']){
    const out=await privateReview(context,job.id,1,action,{revision:0,answers:['Day']})
    assert.deepEqual(out,{report:partial,revision:0,answers:null})
  }
  await assert.rejects(privateReview({...context,latest:async()=>({...snapshot,revision:8})},job.id,1,'read'))
  assert.deepEqual(requests,[])
})

test('a preview cannot accompany proof, disclose identifiers or stand for an empty form',()=>{
  const complete={screen:true,questions:[{kind:'text',key:'shift',label:'Shift',choices:[]}],
    letter:false,digest:'1'.repeat(64),at:Date.now(),blocked:''}
  assert.equal(formIssue(job,complete),'')
  for(const report of [
    {...complete,preview}, {...partial,screen:true}, {...partial,reason:'verification'},
    {...partial,preview:{...preview,visible:[]}},
    {...partial,preview:{...preview,visible:[{...row,key:'hidden'}]}},
    {...partial,preview:{...preview,visible:[{...row,choices:['Day','DAY']}]}},
    {...partial,preview:{...preview,visible:[{...row,label:'Gender'}]}}
  ]){
    assert.equal(parsePreview(report).kind,'stop')
    assert(formIssue(job,report))
    assert.equal(validDraft(job,report,['Day'],true),false)
  }
})
