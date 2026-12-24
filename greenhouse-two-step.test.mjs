import {test} from 'node:test'
import assert from 'node:assert/strict'
import {accepted,selectedCity,setupFor,attachTwoStep,twoStepDocuments} from './greenhouse-two-step.mjs'

test('two-step uses the reviewed résumé without changing the stored cover letter',()=>{
 const docs=Object.freeze({resume:'Reviewed résumé',coverLetter:'Saved letter',version:2})
 const target={provider:'greenhouse',screen:{letter:false}}
 assert.deepEqual(twoStepDocuments(target,docs),{...docs,coverLetter:''})
 assert.equal(docs.coverLetter,'Saved letter')
 for(const screen of [undefined,{}, {letter:true},{letter:0}])
   assert.equal(twoStepDocuments({...target,screen},docs),null)
 assert.equal(twoStepDocuments(target,{...docs,resume:''}),null)
 assert.equal(twoStepDocuments({...target,provider:'other'},docs),null)
})

test('response must explicitly confirm this application without conflicting fields',()=>{
 const body={job_id:'101',application_id:2001,success:true,message:'Your application was received.'}
 assert(accepted(body,'101'))
 for(const b of [null,{},[],{success:true},{message:'Thank you for applying!'},
     {...body,success:false},{...body,job_id:'102'},{...body,application_id:''},
     {...body,message:'Application received. Processing failed.'},{...body,error:'failed'},
     {...body,message:'Application pending'},{...body,confirmation_url:'example'}])assert(!accepted(b,'101'))
})
test('require one matching US locality and exact finite coordinates',()=>{
 const f={properties:{country_a:'USA',layer:'locality',label:'Orlando, Florida, United States'},
   geometry:{type:'Point',coordinates:[-81,28]}}
 const city=(...features)=>selectedCity({features},'Orlando, FL')
 assert.equal(city(f).latitude,28)
 for(const x of [city(f,f),city(),city({...f,properties:{...f.properties,country_a:'CAN'}}),
   city({...f,geometry:{type:'Point',coordinates:[0,100]}}),city({...f,properties:{...f.properties,label:'Other'}})])assert.equal(x,null)
})
test('cannot arm an unknown board even with client flags',async()=>{
 await assert.rejects(attachTwoStep({}, {url:'https://job-boards.greenhouse.io/fiction/jobs/123',provider:'greenhouse',twoStepReady:true},{}))
})
test('require upload configuration from the correct host and refuse additional form fields',async()=>{
 const fields=Object.fromEntries(['x-amz-server-side-encryption','policy','x-amz-credential','x-amz-algorithm','x-amz-date','x-amz-signature'].map(k=>[k,'example']))
 fields.success_action_status='204'
 const data={url:'https://grnhse-prod-jben-us-east-1.s3.amazonaws.com',resume:{key:'example/document',fields}}
 const config=(delta={})=>setupFor({status:()=>200,fromCache:()=>false,fromServiceWorker:()=>false,
   headers:()=>({'content-type':'application/json'}),request:()=>({redirectChain:()=>[]}),
   content:()=>Buffer.from(JSON.stringify({...data,...delta}))})
 assert.equal(await config({url:'https://example.org'}),null)
 assert.equal(await config({resume:{fields,key:'../other'}}),null)
 const file=await config(),fd=new FormData()
 for(const [k,v] of Object.entries({...fields,key:data.resume.key,utf8:'1',authenticity_token:'','Content-Type':'application/octet-stream'}))fd.set(k,v)
 fd.set('file',new Blob(['test'],{type:'application/pdf'}),'example.pdf')
 assert(file.matches(fd))
 fd.append('key','different')
 assert(!file.matches(fd))
})
