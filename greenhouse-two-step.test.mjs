import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {settledForProgress,clickOnce,uploadResponseIssue,twoStepShape,verifyBlank,accepted,citySearch,stopStage,selectedCity,isSetup,setupFor,attachTwoStep,twoStepDocuments} from './greenhouse-two-step.mjs'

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

test('bind the two browser substitutions to this upload, PDF and exact final reference',async t=>{
 const {reviewedUpload}=await import('./greenhouse-packet.mjs')
 const now=1798171356478
 t.mock.method(Date,'now',()=>now)
 const url='https://grnhse-prod-jben-us-east-1.s3.amazonaws.com'
 const fields={'x-amz-server-side-encryption':'fixture',success_action_status:'204',policy:'sample',
   'x-amz-credential':'sample','x-amz-algorithm':'sample','x-amz-date':'sample','x-amz-signature':'sample'}
 const template='sample.v1/{timestamp}-{unique_id}/document'
 const setup=key=>setupFor({status:()=>200,fromCache:()=>false,fromServiceWorker:()=>false,
   headers:()=>({'content-type':'application/json'}),request:()=>({redirectChain:()=>[]}),
   content:()=>Buffer.from(JSON.stringify({url,resume:{key,fields}}))})
 const config=await setup(template)
 const name='example.pdf',bytes=Buffer.from('%PDF-test')
 const resolved=template.replace('{timestamp}',String(now)).replace('{unique_id}','d599e25m2zs')
 const form=new FormData()
 form.append('utf8','✓')
 for(const [k,v] of Object.entries(fields))form.append(k,v)
 form.append('key',resolved)
 form.append('authenticity_token','1234')
 form.append('Content-Type','application/octet-stream')
 form.append('file',new Blob([bytes],{type:'application/pdf'}),name)
 const fd=await new Response(form).formData()
 assert(config.matches(fd))
 const attachment=await reviewedUpload(url,fd,name,bytes)
 assert(attachment.matches(url+'/'+resolved,name))
 assert(!attachment.matches(url+'/'+template,name))
 assert(!attachment.matches(url+'/'+resolved.replace('d599','d598'),name))
 assert.equal(await reviewedUpload(url,fd,name,Buffer.from('%PDF-diff')),null)
 for(const key of [template,resolved.replace('sample.v1','sampleXv1'),resolved+'/x',resolved.slice(0,-1),
   resolved.replace(String(now),String(now-1)),resolved.replace(String(now),String(now+1)),
   ...['','../abc','abc+','A90','012345678901234','ab%2f'].map(x=>resolved.replace('d599e25m2zs',x))]){
   fd.set('key',key)
   assert.equal(config.mismatch(fd),'attachment_key')
 }
 fd.set('key',resolved)
 for(const [k,v] of Object.entries(fields)){
   fd.set(k,v+'\r\n')
   assert.equal(config.mismatch(fd),'attachment_setup')
   fd.set(k,v)
 }
 fd.append('key',resolved)
 assert.equal(config.mismatch(fd),'attachment_parts')
 for(const key of ['{timestamp}','{unique_id}',template+'{timestamp}',template+'{other}',template+'%2f',
   template.replace('{timestamp}','{unique_id}'),'../'+template])assert.equal(await setup(key),null)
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

test('only a missing phone search can be a transient single-file layout',()=>{
  const href='https://example.invalid/job'
  const country={id:'country'},city={id:'candidate-location'},auth={id:'question_9206145005'}
  const phone={id:'iti-0__search-input',type:'search'}
  function layout(boxes,probe=true,extra=false){
    const form={method:'get',action:href,target:'',
      querySelector:selector=>selector.startsWith('input[type=hidden]')?extra:true,
      querySelectorAll:selector=>selector.includes('checkbox')?[]:selector.includes('combobox')?boxes:[{}]}
    return runInNewContext('('+twoStepShape.toString()+')(null,probe)',{
      location:{href},probe,document:{querySelector:()=>form}})
  }
  assert.equal(layout([country,city,auth],false),false)
  assert.equal(layout([country,city,auth]),'phone_pending')
  assert.equal(layout([country,phone,city,auth]),true)
  assert.equal(layout([country,city,auth],true,true),false)
  for(const boxes of [[country,phone,auth],[country,city,{}],[country,{},city,auth],
    [country,{...phone,type:'text'},city,auth],[country,phone,city,auth,{}],[]])
    assert.equal(layout(boxes),false)
})

function probe(){
  const secret='private-content-never-log'
  const meta={url:'https://example.invalid/'+secret,withLetter:false,
    screen:{digest:'a'.repeat(64),answers:[secret],at:Date.now()}}
  const gate={pair:null,url:meta.url,config:{secret}}
  const page={url:()=>meta.url,async evaluate(fn){
    if(fn===twoStepShape)return true
    return {letter:false}
  }}
  return {meta,gate,page,check:()=>verifyBlank(page,gate,meta,()=>{})}
}
test('a delayed phone control and configuration must both finish on the original document',async()=>{
  const {page,gate,check}=probe()
  delete gate.config
  let shapes=0
  page.evaluate=async fn=>{
    if(fn!==twoStepShape)return {letter:false}
    if(++shapes===1)return 'phone_pending'
    if(shapes===3)gate.config={}
    return true
  }
  assert.equal(await check(),null)
  assert.equal(shapes,3)
})
test('pre-dispatch diagnostics are fixed labels, and revoked, blocked or changed forms stay closed',async t=>{
  const log=t.mock.method(console,'warn',()=>{})
  for(const [mutate,stage,reason='unverified'] of [
    [x=>x.gate.config=null,'setup_invalid'],
    [x=>x.gate.setupFailed=true,'setup_network'],
    [x=>x.gate.unexpectedWrite=true,'unexpected_write'],
    [x=>x.gate.bad=true,'request_blocked'],
    [x=>x.gate.locked=true,'request_blocked'],
    [x=>x.page.url=()=>'', 'destination_changed'],
    [x=>x.meta.withLetter=true,'document_selection'],
    [x=>x.meta.screen.at=0,'proof_expired'],
    [x=>x.page.evaluate=async()=>false,'form_structure'],
    [x=>x.page.evaluate=async fn=>fn===twoStepShape?'phone_pending':{reason:'verification'},'form_inspection','verification'],
    [x=>x.page.evaluate=async fn=>fn===twoStepShape?'phone_pending':{reason:'prior'},'form_inspection','prior'],
    [x=>x.page.evaluate=async fn=>{x.gate.bad=true;return fn===twoStepShape?true:{letter:false}},'request_blocked'],
    [x=>x.page.evaluate=async fn=>{x.meta.screen.at=0;return fn===twoStepShape?true:{letter:false}},'proof_expired'],
    [x=>{x.gate.pair={};x.meta.withLetter=true;x.page.evaluate=async()=>'phone_pending'},'form_structure']
  ]){
    const x=probe()
    mutate(x)
    const n=log.mock.callCount()
    assert.deepEqual(await x.check(),{reason})
    assert.equal(log.mock.callCount(),n+1)
    assert.deepEqual(log.mock.calls[n].arguments,['Greenhouse delivery stopped',stage])
  }
})
test('late configuration cannot extend the blank-page deadline',async t=>{
  let now=0
  t.mock.method(performance,'now',()=>now)
  const log=t.mock.method(console,'warn',()=>{})
  for(const expected of ['phone_loading','setup_missing','setup_timeout','setup_timeout']){
    const x=probe()
    delete x.gate.config
    if(expected==='setup_timeout')x.gate.setup={}
    x.page.evaluate=async fn=>{
      if(fn===twoStepShape)return expected==='phone_loading'?'phone_pending':true
      now+=15001
      if(log.mock.callCount()===3)x.gate.config={}
      return {letter:false}
    }
    assert.deepEqual(await x.check(),{reason:'unverified'})
    assert.deepEqual(log.mock.calls.at(-1).arguments,['Greenhouse delivery stopped',expected])
  }
})

test('blank review waits for both prerequisites before the offline menu check',async()=>{
  const {reviewReady}=await import('./employer-browser.mjs')
  const {page,meta}=probe()
  let rounds=0
  page.evaluate=async fn=>{
    if(fn===twoStepShape)return ++rounds===1?'phone_pending':true
    return {letter:false}
  }
  assert.deepEqual(await reviewReady(page,meta,()=>rounds===3?true:undefined),{ready:true})
  assert.equal(rounds,3)
  assert.deepEqual(await reviewReady(page,meta,()=>false),{ready:false})
  page.evaluate=async fn=>fn===twoStepShape?'phone_pending':{reason:'consent'}
  assert.deepEqual(await reviewReady(page,meta,()=>true),{reason:'consent'})
  page.evaluate=async()=>false
  assert.deepEqual(await reviewReady(page,meta,()=>true),{ready:false})
  page.url=()=>''
  assert.deepEqual(await reviewReady(page,meta,()=>true),{reason:'changed'})
})

test('setup received past the blank review deadline cannot validate a review',async t=>{
  const {reviewReady}=await import('./employer-browser.mjs')
  const {page,meta}=probe()
  let now=0
  t.mock.method(performance,'now',()=>now)
  page.evaluate=async fn=>{
    if(fn===twoStepShape)return true
    now+=15001
    return {letter:false}
  }
  assert.deepEqual(await reviewReady(page,meta,()=>true),{ready:false})
})

test('anonymous review labels never reveal response details or promote invalid setup',async()=>{
  const {reviewReady}=await import('./employer-browser.mjs')
  const labels=[]
  const record=label=>labels.push(label)
  for(const status of [403,429,500,200]){
    const res={status:()=>status,fromCache:()=>false,fromServiceWorker:()=>false,
      headers:()=>({'content-type':'application/json'}),request:()=>({redirectChain:()=>[]}),
      content:async()=>Buffer.from('{"url":"https://example.invalid/private"}')}
    assert.equal(await setupFor(res,false,record),null)
  }
  const {page,meta}=probe()
  assert.deepEqual(await reviewReady(page,meta,()=>false,record),{ready:false})
  page.evaluate=async()=>false
  assert.deepEqual(await reviewReady(page,meta,()=>true,record),{ready:false})
  assert.deepEqual(labels,['forbidden','limited','status','origin','setup_failed','initial_shape'])
})

test('the three blank form checks tolerate a late phone menu without accepting a missing one',async t=>{
  const {reviewReady}=await import('./employer-browser.mjs')
  let now=0
  t.mock.method(performance,'now',()=>now)
  for(const before of [true,false]){
    const x=probe()
    let polls=0
    x.page.evaluate=async fn=>{
      if(fn!==twoStepShape)return {letter:false}
      if(++polls===1){now+=7200;return 'phone_pending'}
      return true
    }
    const result=before?await reviewReady(x.page,x.meta,()=>true):await x.check()
    assert.deepEqual(result,before?{ready:true}:null)
    assert.equal(polls,2)
  }
  const x=probe(),labels=[]
  x.page.evaluate=async fn=>{
    if(fn!==twoStepShape)return {letter:false}
    now+=15001
    return 'phone_pending'
  }
  assert.deepEqual(await reviewReady(x.page,x.meta,()=>true,label=>labels.push(label)),{ready:false})
  assert.deepEqual(labels,['phone_timeout'])
})

const storeBucket='grnhse-prod-jben-us-east-1'
const endpoint='https://'+storeBucket+'.s3.amazonaws.com/'
const objectKey='fixture/resume123.pdf',objectURL=endpoint+objectKey
const encodedURL=endpoint+encodeURIComponent(objectKey)
const entityTag='"'+'f'.repeat(32)+'"'
const receiptXML='<PostResponse><Location>'+encodedURL+'</Location><Bucket>'+storeBucket+
  '</Bucket><Key>'+objectKey+'</Key><ETag>'+entityTag+'</ETag></PostResponse>'
function responseCase({status=201,expected=201,headers={},xml=receiptXML,request={},response={},file={}}={}){
  const req={url:()=>endpoint,method:()=>'POST',redirectChain:()=>[],...request}
  const res={status:()=>status,request:()=>req,url:()=>endpoint,fromCache:()=>false,fromServiceWorker:()=>false,
    headers:()=>({'content-type':'application/xml',...headers}),content:async()=>Buffer.from(xml),...response}
  const attachment={matches:(ref,name)=>ref===objectURL&&name==='sample.pdf'}
  return uploadResponseIssue(res,{req,config:{status:expected},attachment,name:'sample.pdf',...file})
}
test('201 confirms only the reviewed object with or without a matching Location header',async()=>{
  for(const location of [objectURL,encodedURL,undefined]){
    const headers=location?{location,etag:entityTag}:{}
    assert.equal(await responseCase({headers}),null)
    const xml='<?xml version="1.0" encoding="UTF-8"?>\n'+receiptXML.replaceAll('"','&quot;').replace(encodedURL,objectURL)
    assert.equal(await responseCase({headers,xml}),null)
  }
  for(const value of [objectURL+'.other',objectURL+'?x',objectURL+'#',objectURL.replace('https','http'),
      objectURL.replace('https://','https://other.invalid/'),encodedURL.replace('%2F','%252F'),'/'+objectKey,'']){
    assert.ok(await responseCase({headers:{location:value}}))
    assert.ok(await responseCase({xml:receiptXML.replace(encodedURL,value)}))
  }
})
test('201 refuses unrelated, missing, ambiguous, mismatched and unreadable storage receipts',async()=>{
  for(const xml of ['', '<Error><Code>AccessDenied</Code></Error>', '<!DOCTYPE PostResponse>'+receiptXML,
    receiptXML+receiptXML,receiptXML.replace('<Key>','<Key>extra</Key><Key>'),receiptXML.replace('<Key>','<Key>other/'),
    receiptXML.replace('<Bucket>','<Bucket>another.'),receiptXML.replace(entityTag,'bad'),
    receiptXML.replace('</Location>','</Location><Extra/>'),' '.repeat(16385)+receiptXML,
    Buffer.concat([Buffer.from([255]),Buffer.from(receiptXML)])]){
    assert.match(await responseCase({xml}),/^attachment_(xml|reference|unreadable)$/)
  }
  assert.equal(await responseCase({file:{name:'letter.pdf'}}),'attachment_reference')
  assert.equal(await responseCase({response:{content:async()=>{throw Error('private')}}}),'attachment_unreadable')
  for(const headers of [{'content-type':'text/html'},{'content-length':'NaN'},{'content-length':'16385'},
    {etag:'"other"'}])assert.equal(await responseCase({headers}),'attachment_headers')
})
test('upload status is bound to the original unredirected POST and configured success code',async()=>{
  assert.equal(await responseCase({status:204,expected:204,xml:''}),null)
  assert.equal(await responseCase({status:204,expected:204,headers:{location:objectURL}}),'attachment_location')
  for(const options of [{status:204},{expected:204},{expected:200,status:200},{status:403},
    {status:307,headers:{location:objectURL}},{headers:{refresh:''}},{request:{method:()=>'GET'}},
    {request:{redirectChain:()=>[{}]}},{response:{fromCache:()=>true}},{response:{fromServiceWorker:()=>true}},
    {request:{url:()=>endpoint+'other'}},{response:{url:()=>endpoint+'other'}},{response:{request:()=>({})}}]){
    assert.match(await responseCase(options),/^attachment_(origin|replay|redirect|status)$/)
  }
})

function simulatedPointer(onClick,observed='observed',step='monitoring'){
  let moved=false,pressed=false,armed=false
  return {
    evaluate:async()=>step,
    evaluateHandle:async()=>({evaluate:async(fn,p)=>fn(command=>{
      if(command==='sample')return {x:10,y:20}
      if(command==='arm'){
        assert(moved&&!armed)
        armed=true
        return 'armed'
      }
      return observed
    },p)}),
    mouse:{
      move:async(x,y)=>{assert.deepEqual([x,y],[10,20]);moved=true},
      down:async()=>{assert(armed&&!pressed);pressed=true},
      up:async()=>{assert(pressed);onClick()}
    }
  }
}
test('one observed button click can await a delayed request without a native submit event',async()=>{
  const gate={allowed:()=>true,expected:true}
  let clicks=0
  const page=simulatedPointer(()=>{
    clicks++
    setTimeout(()=>{gate.post={};gate.postSent=true},140)
  })
  assert.equal(await clickOnce(page,gate),true)
  assert.equal(clicks,1)
})
test('failed or misdirected click, validation and expiry never trigger another click',async()=>{
  for(const [state,reason] of [['click','application_click_missed'],['off_target','application_click_off_target'],
    ['multiple','application_click_multiple'],['invalid','application_invalid'],
    ['exception','application_click_failed'],['changed','application_form_changed'],
    ['expired','application_expired'],['timeout','application_request_timeout'],
    ['preflight','application_preflight_timeout']]){
    let clicks=0
    const gate={allowed:()=>state!=='expired'||clicks===0,expected:true}
    const page=simulatedPointer(()=>{
      clicks++
      if(state==='exception')throw Error('never log this')
      if(state==='timeout'||state==='preflight')gate.requestDeadline=0
      if(state==='preflight')gate.preflight={}
    },state)
    assert.equal(await clickOnce(page,gate),false)
    assert.equal(stopStage(gate),reason)
    assert.equal(clicks,1)
    assert.equal(gate.bad,true)
  }
})

test('a visible verification request stops observation without further interactions',async()=>{
  for(const [step,reason] of [['human','application_verification'],['login','application_login'],['email','application_email']]){
    let clicks=0
    const gate={allowed:()=>true,expected:true}
    const page=simulatedPointer(()=>{clicks++},'observed',step)
    assert.equal(await clickOnce(page,gate),false)
    assert.equal(stopStage(gate),reason)
    assert.equal(await clickOnce(page,gate),false)
    assert.equal(clicks,0)
  }
})

import {needsEmployerCheck} from './greenhouse-two-step.mjs'
import {manualFinish,reviewNotice,twoStepReview} from './review-transport.mjs'
test('single-file employer check takes precedence over apparent form readiness',()=>{
  const url='https://www.recaptcha.net/recaptcha/enterprise.js?render=fictional'
  const match=(s=url,method='GET',kind='script')=>needsEmployerCheck({
    url:()=>s,method:()=>method,resourceType:()=>kind
  })
  assert.equal(match(),true)
  assert.equal(match(url.replace('recaptcha.net','google.com')),true)
  for(const other of [url.split('?')[0],url.replace('.net','.net.invalid'),url.replace('enterprise','other'),
    url.replace('https','http'),url.replace('render','other'),url.replace('enterprise.js','badge')])assert.equal(match(other),false)
  assert.equal(match(url,'POST'),false)
  assert.equal(match(url,'GET','image'),false)
  const screen={screen:true,literalMultipart:false,letter:false,menusCheckedOffline:true,twoStepReady:true,questions:Array(6)}
  const target={provider:'greenhouse'}
  assert.equal(twoStepReview(screen),true)
  assert.equal(manualFinish(target,screen),false)
  const held={...screen,verificationRequired:true}
  assert.equal(twoStepReview(held),false)
  assert.equal(manualFinish(target,held),true)
  assert.match(reviewNotice(held),/Automatic completion paused.*Greenhouse verification check.*do not resubmit/)
})
test('an unsupported employer check at entry or during inspection stops before filling',async()=>{
  for(const late of [false,true]){
    const {gate,page,check}=probe()
    gate.verificationRequired=!late
    let fields=0
    page.evaluate=async fn=>{
      if(fn===twoStepShape)return true
      fields++
      gate.verificationRequired=true
      return {letter:false}
    }
    assert.deepEqual(await check(),{reason:'verification'})
    assert.equal(fields,late?1:0)
    assert.equal(stopStage(gate),'employer_verification')
  }
})

test('the original viewer waits for a pending resource and rechecks the visible state',async()=>{
  for(const mode of ['healthy','changed','invalid','failed','lost','expired','blocked']){
    let checks=0,allowed=true,settled=false,failed=false,url='fixture'
    const g={url,active:()=>true,allowed:()=>allowed,
      resources:{healthy:()=>!failed,failed:()=>failed,settled:()=>settled}}
    const page={url:()=>url,evaluate:async()=>++checks>1&&mode==='invalid'?'validation':'monitoring'}
    setTimeout(()=>{
      if(mode==='changed')url='other'
      if(mode==='lost')g.bad=true
      if(mode==='expired')allowed=false
      if(mode==='failed')failed=true
      if(mode==='blocked')g.verificationRequired=true
      settled=true
    },20)
    assert.equal(await settledForProgress(page,g),mode==='healthy',mode)
    if(mode==='healthy'||mode==='invalid')assert.equal(checks,2)
  }
})
test('a pending resource cannot hold the session indefinitely',async()=>{
  const g={resources:{healthy:()=>true,settled:()=>false}}
  assert.equal(await settledForProgress({url:()=>g.url,evaluate:async()=>'monitoring'},g),false)
  assert.equal(stopStage(g),'resource_timeout')
})
test('a rejected upload does not imply that the browser needs human verification',()=>{
  const g={bad:true,expected:{},resources:{healthy:()=>false,failed:()=>false},
    ready:{req:{},bodyRead:true,fieldsChecked:true,authorizing:true}}
  assert.equal(stopStage(g),'attachment_authorization')
  g.ready.authorized=true
  assert.equal(stopStage(g),'attachment_recheck')
  g.ready.sent=true
  g.ready.responseIssue='attachment_location'
  assert.equal(stopStage(g),'attachment_location')
  g.resources.failed=()=>true
  assert.equal(stopStage(g),'employer_verification')
})
test('an intercepted application waits for authorization under the original deadline, once',async()=>{
  for(const mode of ['accepted','rejected','expired']){
    let clicks=0
    const g={allowed:()=>true,expected:true}
    const page=simulatedPointer(()=>{
      clicks++
      g.post={}
      if(mode==='expired')g.requestDeadline=performance.now()-1
      else setTimeout(()=>{if(mode==='accepted')g.postSent=true;else g.bad=true},160)
    })
    assert.equal(await clickOnce(page,g),mode==='accepted')
    if(mode==='expired')assert.equal(stopStage(g),'application_authorization_timeout')
    assert.equal(await clickOnce(page,g),false)
    assert.equal(clicks,1)
  }
})

import {frameGuard} from './delivery-view.mjs'

test('an active viewer capture drains first and no frames can start during the native press',async()=>{
  let current=true,finish
  const guard=frameGuard(()=>current)
  const block=()=>guard.capture(()=>new Promise(resolve=>{finish=resolve}))
  const frame=block()
  const suspended=guard.acquirePointer()
  const denied=()=>guard.capture(()=>assert.fail('overlapping capture'))
  assert.equal(await denied(),null)
  await assert.rejects(guard.acquirePointer())
  finish('original')
  assert.equal(await frame,'original')
  const release=await suspended
  assert.equal(await denied(),null)
  release()
  assert.equal(await guard.capture(()=>'next'),'next')
  const next=await guard.acquirePointer()
  release()
  assert.equal(await denied(),null)
  next()
  const last=block()
  const lost=guard.acquirePointer()
  await denied()
  current=false
  finish('late')
  await last
  await assert.rejects(lost)
  await assert.rejects(guard.acquirePointer())
})

test('confirmation retires original-document reads only and requires the viewer to remain current',async()=>{
  for(const mode of ['valid','lost','read error']){
    let live=true
    const guard=frameGuard(()=>live)
    const started=Promise.withResolvers(),read=Promise.withResolvers()
    const frame=guard.capture(()=>{started.resolve();return read.promise})
    await started.promise
    let finished=false
    const result=guard.finishFrames().then(ok=>{finished=true;return ok})
    const stale=()=>guard.capture(()=>assert.fail('read after navigation'))
    assert.equal(await stale(),null)
    assert.equal(finished,false)
    if(mode==='lost')live=false
    if(mode==='read error'){
      read.reject(Error('failed read'))
      await Promise.all([assert.rejects(frame),assert.rejects(result)])
    }else{
      read.resolve('original frame')
      assert.equal(await frame,'original frame')
      assert.equal(await result,mode==='valid')
    }
    assert.equal(await stale(),null)
    assert.equal(await guard.finishFrames(),false)
    await assert.rejects(guard.acquirePointer())
  }
})

test('the viewer resumes on mouseup, rejection or exception without a second press',async()=>{
  for(const mode of ['ok','edited','exception','lost']){
    const guard=frameGuard(()=>true)
    const log=[]
    const g={allowed:()=>true,expected:{contact:{}},attended:{...guard,current:()=>true}}
    const page=simulatedPointer(()=>{g.post={};g.postSent=true})
    const {move,down,up}=page.mouse
    const during=async step=>{
      log.push(step)
      assert.equal(await guard.capture(()=>log.push('overlap')),null)
    }
    page.mouse.move=async(x,y)=>{await during('move');await move(x,y)}
    page.mouse.down=async()=>{
      await during('down')
      await down()
      if(mode==='exception')throw Error()
    }
    page.mouse.up=async()=>{await during('up');await up()}
    if(mode==='lost')g.attended.acquirePointer=async()=>{throw Error()}
    const review=async()=>{await during('review');return mode!=='edited'}
    assert.equal(await clickOnce(page,g,review),mode==='ok')
    assert.equal(await clickOnce(page,g,review),false)
    assert.equal(await guard.capture(()=>'resumed'),'resumed')
    assert.deepEqual(log,mode==='lost'?[]:mode==='edited'?['move','review']:
      mode==='exception'?['move','review','down']:['move','review','down','up'])
  }
})

test('a stale target invalidates the previous review and never repeats a press',async()=>{
  for(const [mode,reason] of [['edited','application_form_changed'],['revoked','application_expired'],
    ['prompt','application_verification'],['replaced','application_form_changed'],['stable',null]]){
    let live=true,armed=false,checks=0,presses=0,moves=0
    const gate={allowed:()=>live,expected:true}
    const page=simulatedPointer(()=>{})
    page.evaluate=async()=>mode==='prompt'&&checks?'human':'monitoring'
    page.evaluateHandle=async()=>({evaluate:async(fn,p)=>fn(command=>{
      if(command==='sample')return checks&&mode==='replaced'?'changed':{x:10,y:20,scrollX:0,scrollY:0}
      assert.equal(command,'arm')
      assert(!armed)
      if(checks===1)return 'hover'
      armed=true
      return 'armed'
    },p)})
    page.mouse={
      move:async()=>{moves++},
      down:async()=>{assert(armed);presses++},
      up:async()=>{gate.post={};gate.postSent=true}
    }
    const review=async()=>{
      checks++
      if(checks===2&&mode==='revoked')live=false
      return !(checks===2&&mode==='edited')
    }
    assert.equal(await clickOnce(page,gate,review),!reason,mode)
    assert.equal(await clickOnce(page,gate,review),false)
    if(reason)assert.equal(stopStage(gate),reason)
    assert.equal(presses,reason?0:1)
    assert.equal(checks,['prompt','replaced'].includes(mode)?1:2)
    assert.equal(moves,checks)
  }
})

test('native pointer follows only the retained form and a stable, unobstructed control',
  {skip:!process.env.ASCEND_TEST_CHROME},async t=>{
  const {default:puppeteer}=await import('puppeteer-core')
  const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,headless:true,
    pipe:true,args:['--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND']})
  t.after(()=>browser.close())
  const cases={
    delegated:null,hover:null,scroll:null,'short cover':null,
    disabled:'application_button_disabled',covered:'application_button_blocked',
    replaced:'application_form_changed',swapped:'application_form_changed',
    duplicate:'application_form_changed',revoked:'application_expired',edited:'application_form_changed',
    'late reflow':null,'late scroll':null,'lost hover':null,'two shifts':null,
    moving:'application_button_moving','scrolling':'application_button_scrolling',
    'pointer drift':'application_hover_lost','slow review':'application_target_timeout',
    'contact unchanged':null,'phone':'application_form_changed','email':'application_form_changed',
    'first_name':'application_form_changed','last_name':'application_form_changed',
    'edited after reflow':'application_form_changed',prompt:'application_verification'
  }
  for(const [mode,reason] of Object.entries(cases))await t.test(mode,async t=>{
    const page=await browser.newPage()
    t.after(()=>page.close())
    await page.setViewport({width:1280,height:800,deviceScaleFactor:.75})
    let requests=0,live=true
    await page.setRequestInterception(true)
    page.on('request',r=>{requests++;return r.abort()})
    const g={allowed:()=>live&&!g.bad,expected:true}
    await page.setContent('<!doctype html><style>body{margin:0}button{width:240px;height:48px;margin-left:100px}</style>'+
      '<form id="application-form"><button type="submit"><span>Submit application</span></button></form>')
    const contactCase=['contact unchanged','phone','email','first_name','last_name'].includes(mode)
    if(contactCase){
      g.expected={contact:{first:'Alex',last:'Taylor',email:'a@example.invalid',phone:'2025550111'}}
      await page.evaluate(()=>{
        document.querySelector('form').insertAdjacentHTML('afterbegin',
          '<input id="first_name" value="Alex"><input id="last_name" value="Taylor">'+
          '<input id="email" value="a@example.invalid"><input id="phone" value="+1 (202) 555-0111">')
      })
    }
    g.original=await page.evaluateHandle(()=>[document,document.querySelector('form')])
    await page.evaluate(mode=>{
      const button=document.querySelector('button'),form=button.form
      if(mode==='scroll'){form.style.paddingTop='1750px';document.body.style.scrollBehavior='smooth'}
      if(['late scroll','scrolling'].includes(mode))form.style.padding='1700px 0'
      if(mode==='disabled')button.disabled=true
      if(mode==='duplicate')form.append(button.cloneNode(true))
      if(mode==='swapped')form.replaceWith(form.cloneNode(true))
      if(mode==='covered'||mode==='short cover'){
        const cover=document.createElement('aside')
        cover.style.cssText='position:fixed;inset:0;background:white'
        document.body.append(cover)
        if(mode==='short cover')setTimeout(()=>cover.remove(),150)
      }
      button.onpointerover=()=>{
        if(mode==='hover')button.style.marginLeft='550px'
        if(mode==='replaced')button.replaceWith(button.cloneNode(true))
        if(mode==='prompt')document.body.insertAdjacentHTML('beforeend',
          '<div role="dialog">Verify you are human<button type="button">Test</button></div>')
      }
      window.counts={button:0,other:0,submit:0}
      document.addEventListener('click',event=>{
        event.preventDefault()
        if(event.isTrusted)window.counts[event.composedPath().includes(button)?'button':'other']++
        if(mode==='delegated')event.stopImmediatePropagation()
      },true)
      form.onsubmit=event=>{window.counts.submit++;event.preventDefault()}
    },mode)
    // Simulate a delayed request only after a genuine observed button click.
    // No submit event, application request, or employer response is generated.
    let pending
    const up=page.mouse.up.bind(page.mouse)
    t.mock.method(page.mouse,'up',async()=>{
      await up()
      if(await page.evaluate(()=>window.counts.button===1))
        pending=setTimeout(()=>{g.post={};g.postSent=true},160)
      else g.bad=true
    })
    t.after(()=>clearTimeout(pending))
    let checks=0,presses=0
    const down=page.mouse.down.bind(page.mouse)
    t.mock.method(page.mouse,'down',async()=>{presses++;await down()})
    const review=async()=>{
      checks++
      if(mode==='revoked')live=false
      if(contactCase&&mode!=='contact unchanged')await page.evaluate(id=>{
        document.getElementById(id).value=''
        document.querySelector('button').style.marginLeft='112px'
      },mode)
      if(mode==='moving'||mode==='two shifts'&&checks<=2||
         ['late reflow','edited after reflow'].includes(mode)&&checks===1)
        await page.evaluate(n=>document.querySelector('button').style.marginLeft=(n%2?112:100)+'px',checks)
      if(mode==='scrolling'||mode==='late scroll'&&checks===1)
        await page.evaluate(()=>window.scrollBy({top:12,behavior:'instant'}))
      if(mode==='pointer drift'||mode==='lost hover'&&checks===1)await page.mouse.move(1,1)
      if(mode==='slow review')await new Promise(resolve=>setTimeout(resolve,1830))
      if(mode==='edited after reflow'&&checks===2)return false
      return mode!=='edited'
    }
    const first=clickOnce(page,g,review)
    assert.equal(await clickOnce(page,g,review),false)
    assert.equal(await first,!reason)
    if(reason)assert.equal(stopStage(g),reason)
    assert.equal(await clickOnce(page,g,review),false)
    assert.equal(presses,reason?0:1)
    if(['late reflow','late scroll','lost hover','edited after reflow'].includes(mode))assert.equal(checks,2)
    if(['moving','scrolling','pointer drift','two shifts'].includes(mode))assert.equal(checks,3)
    assert.deepEqual(await page.evaluate(()=>window.counts),{button:reason?0:1,other:0,submit:0})
    assert.equal(requests,0)
  })
})
