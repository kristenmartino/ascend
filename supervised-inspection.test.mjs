import test from 'node:test'
import assert from 'node:assert/strict'
import {publicAsset,matchingQuestions,inspectHeldBoard} from './supervised-inspection.mjs'
import {reviewedQuestions} from './greenhouse-menus.mjs'

test('Blank review accepts only cookieless static board assets without query strings',()=>{
  const origin='https://job-boards.cdn.greenhouse.io'
  for(const suffix of ['/assets/chunk-a1.js','/static/page.css','/en/form.json'])
    assert.equal(publicAsset(origin+suffix),true)
  for(const suffix of ['/board','/asset.js?x=a','/file.json#extra','/asset.html','/a/../b.css',
    '/image.png','/upload','.example.invalid/a.js','/file%20name.js',':443/script.js']){
    assert.equal(publicAsset(origin+suffix),false)
  }
  assert.equal(publicAsset('https://boards.greenhouse.io/confirmation.json'),false)
  assert.equal(publicAsset('not a URL'),false)
})
test('No blank match on changed, blocked, personal or partial question sets',()=>{
  const q=Array.from({length:6},()=>({blocked:false,personal:false}))
  const ok={screen:true,digest:reviewedQuestions,questions:q}
  assert.equal(matchingQuestions(ok),true)
  for(const change of [{screen:false},{digest:'changed'},{blocked:'held'},{questions:q.slice(1)},
    {reason:'unavailable'},{questions:[...q.slice(1),{personal:true}]},{questions:[...q.slice(1),{blocked:true}]}])
    assert.equal(matchingQuestions({...ok,...change}),false)
})
test('Review rejects another board or additional fields before opening a browser',async()=>{
  const row={company:'Example',title:'Analyst',url:'https://job-boards.greenhouse.io/example/jobs/123',reqId:'1'}
  for(const input of [null,{},row,{...row,answers:[]},{...row,email:'applicant@example.invalid'}])
    assert.equal(await inspectHeldBoard(input),'changed')
})

import {EventEmitter} from 'node:events'
import {resourceClass,verificationConnection} from './verification-browser.mjs'
const loader='https://www.google.com/recaptcha/enterprise.js?render=example'
const asset='https://www.gstatic.com/recaptcha/releases/example/'
const frame='https://www.recaptcha.net/recaptcha/enterprise/anchor'
function request(url=loader,type='script',extra={}){
  return {method:()=>'GET',hasPostData:()=>false,redirectChain:()=>[],frame:()=>1,
    url:()=>url,resourceType:()=>type,isNavigationRequest:()=>type==='document',
    response:()=>({status:()=>200,fromCache:()=>false,fromServiceWorker:()=>false}),...extra}
}
test('Only anonymous script, stylesheet and child frame reads on the expected origins',()=>{
  assert.equal(resourceClass(request(),true),'script')
  assert.equal(resourceClass(request(frame,'document'),false),'frame')
  assert.equal(resourceClass(request(asset+'file.js'),false),'script')
  assert.equal(resourceClass(request(asset+'file.css','stylesheet'),false),'style')
  for(const url of ['https://www.google.com/','https://www.google.com.example.invalid/recaptcha/enterprise.js',
     'https://www.google.com:443/recaptcha/enterprise.js','https://username@www.google.com/recaptcha/enterprise.js',
     'https://www.google.com/recaptcha/other.js','http://www.google.com/recaptcha/enterprise.js',
     loader+'#secret',asset+'../example/file.js',asset+'x%2Fy.js',asset+'file.html','data:text/plain,content'])
    assert.equal(resourceClass(request(url),true),null)
  for(const [type,extra] of [['fetch',{}],['xhr',{}],['document',{}],['script',{hasPostData:()=>true}],
      ['script',{redirectChain:()=>[{}]}],...['POST','OPTIONS','DELETE','PUT','HEAD'].map(m=>['script',{method:()=>m}])])
    assert.equal(resourceClass(request(loader,type,extra),true),null)
  assert.equal(resourceClass(request(frame,'document'),true),null)
  assert.equal(resourceClass(request(loader),false),null)
})
test('Resource failures, missing responses and late events cannot look like a match',()=>{
  for(const state of ['ok','failed','pending','cached','redirect','stopped','worker','missing','overflow']){
    const page=Object.assign(new EventEmitter(),{mainFrame:()=>1,isClosed:()=>false})
    const ac=new AbortController()
    const connection=verificationConnection(page,ac.signal)
    const r=request(loader,'script',{response:()=>state==='missing'?null:{
      status:()=>state==='redirect'?302:200,fromCache:()=>state==='cached',fromServiceWorker:()=>state==='worker'}})
    assert.equal(connection.accept(r),true)
    if(state!=='pending')page.emit(state==='failed'?'requestfailed':'requestfinished',r)
    if(state==='stopped')ac.abort()
    if(state==='overflow')for(let n=2;n<=25;n++){
      const next=request()
      assert.equal(connection.accept(next),n<=24)
      page.emit('requestfinished',next)
    }
    assert.equal(connection.close(),state==='ok')
    assert.equal(connection.accept(request()),false)
    assert.equal(page.listenerCount('requestfinished')+page.listenerCount('requestfailed'),0)
  }
})
