import test from 'node:test'
import assert from 'node:assert/strict'
import {greenhouseQuestions} from './public-questions.mjs'
import {privateMenuReview} from './greenhouse-review.mjs'
const target={provider:'greenhouse',url:'https://job-boards.greenhouse.io/fiction/jobs/12345'}
const job={title:'Test Analyst',company:'Example',reqId:'A',hasLetter:false}
function sample(){
 const basics=['first_name','last_name','email','phone','resume'].map(name=>({required:true,label:name,fields:[{name,type:name==='resume'?'input_file':'input_text'}]}))
 const extra=['Authorized to work?','Will sponsorship be needed?'].map((label,i)=>({label,required:true,
   fields:[{name:'question_'+i,type:'multi_value_single_select',values:[{label:'Yes',value:1},{label:'No',value:0}]}]}))
 const record={id:12345,title:job.title,company_name:job.company,absolute_url:target.url,requisition_id:'A',
   content:'A fictional role',questions:[...basics,...extra],data_compliance:[],
   compliance:[{type:'eeoc',questions:[{required:false,fields:[{name:'gender'}]}]}]}
 const view={url:target.url,layout:[target.url,'get','application/x-www-form-urlencoded',[]],
   menus:[{kind:'dial',key:'country',choices:['Canada +1','United States +1']},
     ...extra.map(q=>({kind:'combo',key:q.fields[0].name,label:q.label,choices:['Yes','No']}))]}
 return {record,view}
}
const review=({record,view})=>privateMenuReview(target,job,record,view,greenhouseQuestions)
test('requires an explicit country and two choices, no prefilled decision or execution',()=>{
 const r=review(sample())
 assert.equal(r.reviewOnly,true)
 assert.deepEqual(r.questions.map(q=>q.choices),[['United States +1'],['Yes','No'],['Yes','No']])
 assert.deepEqual(r.questions.map(q=>q.answer),[undefined,undefined,undefined])
 assert.equal(r.answers,undefined)
 assert.equal(r.questions.some(q=>q.key==='gender'),false)
})
test('changed form, conditional choices, mismatch or required voluntary field all hold',()=>{
 for(const change of [
   a=>a.record.compliance[0].questions[0].required=true,
   a=>a.record.compliance[0].type='other',
   a=>a.record.data_compliance.push({type:'gdpr',requires_consent:true}),
   a=>a.view.menus[0].choices=['Canada +1','Mexico +52'],
   a=>a.view.menus[1].choices.reverse(),
   a=>a.view.menus[2].label='Different',
   a=>a.view.menus.pop(),
   a=>a.view.url+='2',
   a=>a.view.menus[1].blocked=true,
   a=>a.view.menus[2].personal=true
 ]){const a=sample();change(a);assert.deepEqual(review(a),{reason:'questions'})}
})
test('changes to provider evidence invalidate a prior private review',()=>{
 const a=sample(),digest=review(a).digest
 a.record.compliance[0].description='Updated optional notice'
 assert.notEqual(review(a).digest,digest)
})
import {validDraft} from './question-review.mjs'
test('existing draft validation requires three explicit decisions and forbids other dial values',()=>{
 const r=review(sample())
 const j={...job,url:target.url,id:'job',status:'Approved',resume:'fictional'}
 j.versions=[{...j,number:1,approvedBy:'example',approvedAt:'2026-01-01'}]
 assert(validDraft(j,r,['United States +1','Yes','No'],true))
 for(const v of [['','Yes','No'],['Canada +1','Yes','No'],['United States +1','Yes','']]){
   assert(!validDraft(j,r,v,true))
 }
 assert(!validDraft(j,{...r,reviewOnly:false},['United States +1','Yes','No'],true))
})
