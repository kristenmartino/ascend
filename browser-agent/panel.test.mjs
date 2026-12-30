import test from 'node:test'
import assert from 'node:assert/strict'
import {selectReviewers,digestComments} from './panel.mjs'
import {finishResume} from './writing.mjs'
test('four core roles and a named recipient when work is delivered to one',()=>{
 assert.deepEqual(selectReviewers({description:'Test web pages.'}),['recruiter','manager','peer','leadership'])
 for(const description of ['Develop procedures and documentation for internal teams','Prepare reports for external clients','Provide insights to sales directors'])assert.equal(selectReviewers({description})[4],'customer')
})
test('all reviewers contribute even when secondary points cannot fit',()=>{
 const text=digestComments(Array.from({length:5},(_,i)=>['r'+i,['idea'+i,'a'.repeat(3000)]]))
 for(let i=0;i<5;i++)assert(text.includes('idea'+i))
 assert(!text.includes('aaaa'))
 assert.throws(()=>digestComments([['r',['x'.repeat(2500)]]]))
})
test('a completed credential beyond position four is kept once and omissions fail closed',()=>{
 const profile={education:['1','2','3','4','KEEP'],learning:{credentials:[{id:'k',label:'KEEP',status:'Completed'}]}}
 const result={resume:'EDUCATION & CREDENTIALS\n1\n2\n3\n4',trace:{employmentWork:[]},coverLetter:'Good day'}
 const args={result,profile,requiredCredentials:['k','k']}
 const {resume}=finishResume(args)
 assert.equal(resume.split('KEEP').length,2)
 assert.equal(finishResume({...args,result:{...result,resume}}).resume,resume)
 profile.learning.credentials[0].status='Started'
 assert.throws(()=>finishResume(args))
})
