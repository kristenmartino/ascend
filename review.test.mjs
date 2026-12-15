import test from 'node:test'
import assert from 'node:assert/strict'
import {answerIndex,collectAnswers,commonAnswer,restoreAnswers,withAnswers} from './answer-memory.mjs'
import {draftAnswers} from './answer-drafts.mjs'
import {askReview,passages,reviewInput,reviewMode,revise} from './review-ai.mjs'
import {screenStatus} from './screening.mjs'
const job={id:'1',company:'Northwind',title:'Analyst',url:'https://job-boards.greenhouse.io/example/jobs/1234',
  description:'Analyze sales with SQL. Contact hiring@example.org.',resume:'ALEX TAYLOR\nOrlando, FL | 202-555-0100 | alex@example.org\n\nEXPERIENCE\n• Built Power BI dashboards to reconcile sales.\n• Led SQL projects for retail teams.'}
const other={...job,id:'2',company:'Southwind',url:job.url+'5'}
const work={key:'a',label:'Are you authorized to work in the United States?',choices:['Yes','No'],kind:'combo'}
const pay={key:'b',label:'Desired salary',kind:'number',choices:[]}
const essay={key:'c',label:'Describe a Power BI project',kind:'textarea',choices:[],limit:120}
const choice={key:'d',label:'Gender',kind:'text',choices:[]}
const check={screen:true,at:Date.now(),digest:'a'.repeat(64),questions:[work,pay,essay],answers:['Yes','100000','I built reports.'],confirmed:true}
const blank={...check,answers:['','',''],confirmed:false}
const data={jobs:[job,other],goal:{min:10,max:20},other:'preserve'}
const save=(check,base=data)=>withAnswers(base,collectAnswers([{job,check}],answerIndex(base)))
const index=answerIndex(JSON.parse(JSON.stringify(save(check))))

test('save persists eligible fields only, separate from approvals and confirmation',()=>{
  const next=save({...check,questions:[...check.questions,choice,{...essay,blocked:true},pay],
    answers:[...check.answers,'private','blocked','invalid']})
  assert.equal(next.jobs,data.jobs)
  assert.equal(next.other,data.other)
  assert.equal(next.answerBook.length,3)
  assert.equal(data.answerBook,undefined)
  assert(!/private|blocked|invalid|digest|confirmed/.test(JSON.stringify(next.answerBook)))
  const restored=restoreAnswers(job,blank,index)
  assert.deepEqual(restored.answers,check.answers)
  assert(!restored.confirmed)
  assert(!screenStatus(restored).proof)
  assert(screenStatus({...restored,confirmed:true}).proof)
  assert.equal(collectAnswers([{job,check:restored}],index).changes.size,0)
})
test('common fields follow the candidate but pay and stories require the same role and question',()=>{
  for(const role of [other,{...job,title:'Lead'},{...job,url:other.url},{...job,company:'Other'}]){
    assert.deepEqual(restoreAnswers(role,blank,index).answers,['Yes','',''])
  }
  const questions=[{...work,choices:['True','False']},{...pay,label:'Minimum rate'},{...essay,limit:3}]
  assert.deepEqual(restoreAnswers(job,{...blank,questions},index).answers,blank.answers)
  assert.equal(commonAnswer({...work,label:'Are you authorized to work in Canada?'}),'')
  assert.equal(commonAnswer({...essay,label:'How many years of experience do you have with our company?'}),'')
  assert(commonAnswer({...essay,label:'How many years of experience do you have with SQL?'}))
})
test('respect user edits, cleared fields, expired forms and independently confirmed answers',()=>{
  for(const f of [{...blank,confirmed:true},{...blank,reason:'changed'},{...blank,at:0},{...blank,liveTitle:'Another job'}])
    assert.equal(restoreAnswers(job,f,index),f)
  assert.deepEqual(restoreAnswers(job,{...blank,edited:{1:true},answers:['No','','']},index).answers,['No','','I built reports.'])
  assert.equal(save({...check,at:0}).answerBook.length,0)
  assert.equal(save({...check,liveTitle:'Another job'}).answerBook.length,0)
})
test('a later profile draft never overrides a stored answer',async()=>{
  const city={label:'City',kind:'city',key:'city',choices:[]}
  const r={...blank,questions:[city],answers:['Miami, FL']}
  const restored=restoreAnswers(job,{...r,answers:['']},answerIndex(save(r)))
  assert.deepEqual((await draftAnswers(job,restored)).answers,['Miami, FL'])
})
test('updates replace the stored value, removal stops reuse and batch conflicts are explicit',()=>{
  const updated={...check,answers:['No','','']}
  const next=save(updated,save(check))
  assert.equal(next.answerBook.length,3)
  assert.deepEqual(restoreAnswers(other,blank,answerIndex(next)).answers,['No','',''])
  const reduced={...next,answerBook:next.answerBook.filter(x=>x.company)}
  assert.deepEqual(restoreAnswers(other,blank,answerIndex(reduced)).answers,blank.answers)
  const plan=collectAnswers([{job,check},{job:other,check:updated}],index)
  assert.throws(()=>withAnswers(data,plan))
})
test('AI context uses relevant evidence with no contact header, unrelated responses or protected questions',()=>{
  const turns=Array(5).fill({request:'Why?',feedback:'Be clear.',draft:'A clearer answer.'})
  const input=reviewInput({job,q:essay,text:'I built a report.',request:'Make it shorter',turns})
  assert.equal(input.conversation.length,3)
  assert(input.evidence.length>0)
  assert(!JSON.stringify(input).includes('@'))
  assert(!JSON.stringify(input).includes('555-0100'))
  assert.equal(reviewMode(choice),'off')
  assert.throws(()=>reviewInput({job,q:choice,text:'',request:'Explain',turns}))
  assert.equal(reviewInput({job,q:pay,text:'123456',request:'Explain',turns:[]}).current,'')
})
test('only the selected passage changes and invalid edits never apply',()=>{
  const parts=passages('resume',job.resume)
  assert.equal(parts.length,2)
  assert.equal(revise(job.resume,parts[0],'• Revised.'),job.resume.replace(parts[0].text,'• Revised.'))
  assert.throws(()=>revise('changed',parts[0],'New'))
  assert.throws(()=>revise('',{start:0,text:''},'x'.repeat(121),essay))
  assert.throws(()=>revise('',{start:0,text:''},'Yes',work))
  assert.equal(revise('',{start:0,text:''},'Edited answer',essay),'Edited answer')
})
test('assistant returns a preview only, ignores ineligible proposals and releases sessions on failure',async()=>{
  let destroyed=0
  const run=(q,reply)=>askReview({create:async()=>({prompt:async()=>reply,destroy:()=>destroyed++})},
    reviewInput({job,q,text:'',request:'Help',turns:[]}),new AbortController().signal,()=>{})
  const reply=JSON.stringify({feedback:'Be specific.',draft:'A suggested answer.'})
  assert.equal((await run(essay,reply)).draft,'A suggested answer.')
  assert.equal((await run(work,reply)).draft,'')
  assert.equal((await run({...essay,choices:['A','B']},reply)).draft,'')
  await assert.rejects(()=>run(essay,'invalid'))
  assert.equal(destroyed,4)
})
