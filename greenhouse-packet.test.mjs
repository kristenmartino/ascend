import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const destination='https://job-boards.greenhouse.io/fiction/jobs/100'
const fixtureHash=createHash('sha256').update(destination).digest('hex')
import {reviewedQuestions as digest,menuLayout,verifyMenusOffline} from './greenhouse-menus.mjs'
import {pairedAnswers,reviewedUpload,matchesApplication} from './greenhouse-packet.mjs'
import {manualFinish,reviewNotice,changedReview} from './review-transport.mjs'
test('offline menu check cannot authorize Greenhouse dispatch or survive form changes',async()=>{
 const t={url:destination,provider:'greenhouse'}
 const r={digest,questions:Array(6),screen:true,letter:false,literalMultipart:false,menusCheckedOffline:true}
 assert(!menuLayout(t,r))
 assert(menuLayout(t,r,fixtureHash))
 assert(manualFinish(t,r))
 assert.match(reviewNotice(r),/offline/)
 assert(!menuLayout(t,{...r,digest:'b'.repeat(64)},fixtureHash))
 assert(!menuLayout({...t,url:destination+'1'},r,fixtureHash))
 let sealed=false
 assert(!await verifyMenusOffline({url:()=>destination,setOfflineMode:async()=>{},evaluate:async()=>true},t,r,()=>{sealed=true}))
 assert(!sealed)
})
test('bind file bytes to one exact reference, six answers, city and contact',async()=>{
 const origin='https://grnhse-prod-jben-us-east-1.s3.amazonaws.com'
 const url='https://boards.greenhouse.io/fiction/jobs/100'
 const fd=new FormData(), name='example.pdf',bytes=Buffer.from('%PDF-test')
 fd.set('key','example')
 fd.set('file',new Blob([bytes],{type:'application/pdf'}),name)
 const attachment=await reviewedUpload(origin,fd,name,bytes)
 assert(attachment)
 assert.equal(await reviewedUpload(origin,fd,name,Buffer.from('%PDF-fail')),null)
 const contact={first:'Alex',last:'Taylor',phone:'2025550100',email:'alex@example.org'}
 const city={reviewed:'Orlando, FL',label:'Orlando, Florida, United States',latitude:28.5383,longitude:-81.3792}
 const screen={digest,letter:false,at:Date.now(),answers:['United States +1',city.reviewed,'First','Second','https://example.org','Yes']}
 const args={destination,screen,contact,city,attachment}
 const answers_attributes=Object.fromEntries(['9206342005','9206343005','9206143005','9206145005'].map((question_id,priority)=>
   [question_id,{question_id,priority,...(priority===3?{boolean_value:1}:{text_value:screen.answers[priority+2]})}]))
 const job={first_name:contact.first,last_name:contact.last,email:contact.email,phone:'+1'+contact.phone,answers_attributes,
    demographic_answers:[],data_compliance:{},attachments:{},from_job_board_renderer:true,employments:[],location:city.label,
    latitude:String(city.latitude),longitude:String(city.longitude),resume_url:origin+'/example',resume_url_filename:name,
    educations:[],mapped_url_token:null,appcast_click_id:null,time_zone:'UTC'}
 const matches=(delta={},request=url)=>matchesApplication(args,request,{job_application:{...job,...delta}},fixtureHash)
 assert(!matchesApplication(args,url,{job_application:job}))
 assert(matches())
 for(const delta of [{email:'wrong'},{location:'Other'},{longitude:'0'},{resume_url:origin+'/other'},{resume_url_filename:'other.pdf'},
   {extra:1},{answers_attributes:{}},{demographic_answers:['extra']}])assert(!matches(delta))
 assert(!matches({},url+'1'))
 for(let i=0;i<6;i++){
   const answers=screen.answers.with(i,i===5?'No':'Other')
   assert(!matchesApplication({...args,screen:{...screen,answers}},url,{job_application:job},fixtureHash))
 }
})
test('two-step review explains the separate upload only on the verified inspection',()=>{
 const t={provider:'greenhouse'}
 const check={screen:true,literalMultipart:false,letter:false,menusCheckedOffline:true,twoStepReady:true,questions:Array(6)}
 assert(!manualFinish(t,check))
 assert(changedReview({status:'Approved',versions:[{}]},check))
 assert.match(reviewNotice(check),/Approval only saves this review/)
 assert.match(reviewNotice(check),/matching confirmation page/)
 for(const delta of [{twoStepReady:false},{menusCheckedOffline:false},{letter:true},{questions:[]},{reason:'changed'},{preview:true}]){
   assert(manualFinish(t,{...check,...delta}))
 }
})

test('two-file answers retain optional blanks, text, selected option IDs, order and false booleans',()=>{
 const pair={city:false,count:5,ids:['1','2','3','4','5'],options:{3:['31','32'],4:['41','42']}}
 const questions=[{kind:'dial'},{key:'question_2',kind:'combo',choices:['Yes','No']},
  {key:'question_3',kind:'combo',choices:['Yes','No']},{key:'question_4[]',kind:'range',choices:['0-1 years','2+ years']},
  {key:'question_5',kind:'text'}]
 const answers=['United States +1','No','No','0-1 years','No']
 const pick=question_option_id=>({answer_selected_options_attributes:{0:{question_option_id}}})
 const values=Object.fromEntries(pair.ids.map((question_id,priority)=>[question_id,{question_id,priority,
   ...[{}, {boolean_value:0},pick('32'),pick('41'),{text_value:'No'}][priority]}]))
 const matches=(id,delta)=>pairedAnswers(pair,questions,answers,{...values,[id]:{...values[id],...delta}})
 assert(pairedAnswers(pair,questions,answers,values))
 for(const [id,change] of [['1',{text_value:'added'}],['2',{boolean_value:1}],['3',pick('31')],['4',pick('42')],
    ['4',{answer_selected_options_attributes:{0:{question_option_id:'41'},1:{question_option_id:'42'}}}],
    ['5',{text_value:'Yes'}],['5',{priority:3}],['5',{question_id:'6'}]])assert(!matches(id,change))
 assert(!pairedAnswers(pair,questions,answers,{...values,6:{}}))
})
test('two-document review remains manual until both slots and the exact form are verified',()=>{
 const target={provider:'greenhouse'}
 const check={letter:true,screen:true,literalMultipart:false,menusCheckedOffline:true,twoStepReady:true,twoFilesReady:true,questions:Array(8)}
 assert(!manualFinish(target,check))
 assert.match(reviewNotice(check),/both PDFs/)
 for(const delta of [{twoFilesReady:false},{twoStepReady:false},{menusCheckedOffline:false},{preview:true},{questions:Array(6)}]){
   assert(manualFinish(target,{...check,...delta}))
   assert.match(reviewNotice({...check,...delta}),/Manual finish required/)
 }
})
