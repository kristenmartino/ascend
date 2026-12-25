import {test} from 'node:test'
import assert from 'node:assert/strict'
import {accepted,citySearch,stopStage,selectedCity,isSetup,setupFor,attachTwoStep,twoStepDocuments} from './greenhouse-two-step.mjs'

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

test('two uploads require the exact ordered pair of setup fields and independent slots',async()=>{
 const req=search=>({method:()=>'GET',resourceType:()=>'fetch',redirectChain:()=>[],
   url:()=>'https://boards.greenhouse.io/uncacheable_attributes/presigned_fields?'+search})
 const fields='fields[]=resume&fields[]=cover_letter'
 assert(isSetup(req(fields),true))
 assert(!isSetup(req(fields)))
 for(const query of ['fields[]=resume','fields[]=cover_letter&fields[]=resume','fields[]=resume%7Ccover_letter&extra=1',
   fields+'&fields[]=cover_letter','fields[]=resume&fields[]=resume'])assert(!isSetup(req(query),true))
 const slot=key=>({key,fields:{'x-amz-server-side-encryption':'fixture',success_action_status:'204',policy:'sample',
   'x-amz-credential':'sample','x-amz-algorithm':'sample','x-amz-date':'sample','x-amz-signature':'sample'}})
 const data={url:'https://grnhse-prod-jben-us-east-1.s3.amazonaws.com',resume:slot('sample/r'),cover_letter:slot('sample/l')}
 const check=delta=>setupFor({status:()=>200,fromCache:()=>false,fromServiceWorker:()=>false,
   headers:()=>({'content-type':'application/json'}),request:()=>({redirectChain:()=>[]}),
   content:()=>Buffer.from(JSON.stringify({...data,...delta}))},true)
 for(const delta of [{resume:null},{cover_letter:null},{cover_letter:data.resume},{extra:slot('sample/x')},
   {cover_letter:slot('sample/%72')},{cover_letter:slot('sample/../r')}])assert.equal(await check(delta),null)
 const pair=await check({}),fd=new FormData()
 for(const [k,v] of Object.entries({...data.resume.fields,key:data.resume.key,utf8:'1',authenticity_token:'','Content-Type':'application/pdf'}))fd.set(k,v)
 fd.set('file',new Blob(['test'],{type:'application/pdf'}),'sample.pdf')
 assert(pair.resume.matches(fd)&&!pair.coverLetter.matches(fd))
 fd.set('key',data.cover_letter.key)
 assert(pair.coverLetter.matches(fd)&&!pair.resume.matches(fd))
})

test('short city query keeps the approved answer and binds the expanded display to a unique US feature',()=>{
 const reviewed='Orlando, FL, United States'
 for(const answer of [reviewed,'Orlando, FL','Orlando, Florida, USA'])assert.equal(citySearch(answer),'Orlando, FL')
 for(const invalid of ['Orlando','Orlando, FL, Canada','Orlando, CA','Orlando, FL, US, FL',null])assert.equal(citySearch(invalid),null)
 const properties={name:'Orlando',locality:'Orlando',label:'Orlando, FL, USA',layer:'locality',
   region:'Florida',region_a:'FL',country:'United States',country_a:'USA'}
 const geometry={type:'Point',coordinates:[-81.3792,28.5383]}
 const select=(...features)=>selectedCity({features},reviewed,true)
 const row={properties,geometry}
 const other={geometry,properties:{...properties,name:'Orlando Island',locality:'Orlando Island',label:'Orlando Island, FL, USA'}}
 assert.deepEqual(select(other,row),{reviewed,label:'Orlando, Florida, United States',longitude:-81.3792,latitude:28.5383})
 assert.equal(select(other),null)
 assert.equal(select(row,{...row,properties:{...properties,label:'Orlando, Florida, United States'}}),null)
 for(const change of [{name:'Orlando Island'},{locality:'Town of Orlando'},{region:'Other'},{region_a:'GA'},
     {country:'Other'},{country_a:'CAN'},{layer:'county'},{label:'Orlando, GA, USA'}]){
   assert.equal(select({geometry,properties:{...properties,...change}}),null)
 }
 for(const coordinates of [[],[2,3,4],[180,91],['-81',28],null,{}]){
   assert.equal(select({properties,geometry:{...geometry,coordinates}}),null)
 }
})
test('stop diagnostics contain only fixed progress labels and distinguish upload from application',()=>{
 const marker='private data must never appear'
 const g={url:marker,error:marker}
 const step=(extra,expected)=>assert.equal(stopStage(Object.assign(g,extra)),expected)
 step({},'before_city_lookup')
 step({lookup:marker},'city_response')
 step({city:marker},'city_selection')
 step({cityChecked:true},'form_answers')
 const ready={name:marker}
 step({expected:marker,ready},'attachment_input')
 for(const [key,stage] of [['req','attachment_body'],['bodyRead','attachment_fields'],
    ['fieldsChecked','attachment_verification'],['sent','attachment_response'],['uploaded','form_readback']]){
   ready[key]=true
   step({},stage)
 }
 step({clicked:true},'application_request')
 step({post:marker},'application_payload')
 step({packetChecked:true},'application_authorization')
 step({postSent:true},'application_response')
 step({accepted:true,responseOK:true},'confirmation')
})
