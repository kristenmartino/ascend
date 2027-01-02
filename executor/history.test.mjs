import assert from 'node:assert/strict'
import test from 'node:test'
import puppeteer from 'puppeteer-core'
import {candidateHistory} from '../adapters/workday-history.mjs'
import {signedPage} from '../adapters/workday-controls.mjs'
import {reviewedPlan} from './reviewed.mjs'
import {hash} from '../review/material.mjs'
import {explanation,workerStop} from './browser-stop.mjs'
import {runBrowser} from '../browser-agent/browser-host.mjs'

const portal='https://example.wd99.myworkdayjobs.com',home=portal+'/en-US/External'
const scope={applicant:'fixture',account:'fiction',mailbox:'applicant@example.invalid',title:'Data Analyst',
 reqId:'JR-100',posting:home+'/job/Remote/Data-Analyst_JR-100',portal,home,tenant:'External',delivery:true,
 approved:true,purpose:'draft',mode:'login'}
const header=scope.mailbox+'\nMy Applications\n'
const draft='Data Analyst\nJR-100\nDraft'
const pending='Data Analyst\nJR-100\nIn Progress'
const unrelated={text:'Coordinator JR-998 Submitted',links:[home+'/job/Remote/Coordinator_JR-998']}
const counted=header.trimEnd()+' (1) '+unrelated.text
const empty='You have no applications.'
const sample=(entries,extra={})=>candidateHistory({text:header+entries.join('\n'),rows:entries.map(text=>({text,links:[]})),...extra},scope)
for(const [name,expected,list,extra] of [
 ['explicit empty','empty',[],{text:header+empty}],
 ['unavailable','unclear',[]],['draft','draft',[draft]],['temporary status','unclear',[pending]],
 ['resumable','draft',[pending+'\nContinue Application']],
 ['no exact id','unclear',[draft.replace('JR-100','JR-1001')]],
 ['link proof','draft',['Data Analyst\nDraft'],{rows:[{text:'Data Analyst\nDraft',links:[scope.posting]}]}],
 ['conflicting link','unclear',[draft],{rows:[{text:draft,links:[scope.posting+'2']}]}],
 ['different posting with complete evidence','other',[],{text:counted,rows:[unrelated]}],
 ['partial result count','incomplete',[],{text:counted.replace('(1)','(2)'),rows:[unrelated]}],
 ['foreign board','unclear',[],{text:counted,rows:[{...unrelated,links:['https://other.invalid/job/Other_JR-998']}]}],
 ['multiple records in one container','unclear',[draft+'\n'+draft]],
 ['unverified user','identity',[],{text:'other'+header+empty}],
 ['submitted and draft','prior',[draft,'JR-100 Submitted']],
 ['ambiguous','unclear',[draft,draft]],['withdrawn','prior',[draft+'\nWithdrawn']],
 ['partial history','incomplete',[draft],{incomplete:true}],
 ['loading','incomplete',[],{text:header+empty+' Loading…'}],
 ['hidden conflict','unclear',[draft],{text:header+draft+'\nJR-100 Pending'}],
 ['outside row','unclear',[],{text:header+empty+'\n'+draft}],
 ['human step','challenge',[draft],{challenge:true}],
 ['unrelated draft','unclear',['Other role\nDraft']],
 ['wrong posting','unclear',['Other role\nJR-100\nDraft']]
])test('portal history '+name,()=>assert.equal(sample(list,extra),expected))

test('a saved draft cannot select the start path',()=>{
 const file=Buffer.from('test'),document={name:'r.pdf',bytes:file.length,sha256:hash(file)}
 const plan=reviewedPlan({version:1,screens:[{}],summary:'hash'},
  {materials:{documents:{resume:document}},files:{'r.pdf':file.toString('base64')}},true)
 assert.throws(()=>plan({buttons:[{label:'Apply Manually'}]}),/history_changed/)
 assert.deepEqual(plan({buttons:[{label:'Continue Application'}]}),{kind:'resume'})
})
test('failure reasons stay bounded across the transport',async()=>{
 const raw='secret@private.invalid /private?password=secret'
 for(const [stage,reason,expected] of [['history','history_prior','history_prior'],['history','history_identity','history_identity'],
  ['history','history_challenge','challenge'],['draft','review','review'],['draft','file','document'],
  ['draft','plan','planner'],['draft','moving','navigation'],['draft',raw,'form'],['login',raw,'login'],
  ['throttled:home:600','challenge','restricted'],['posting',raw,'posting']]){
  const code=workerStop(stage,reason)
  assert.equal(code,expected)
  assert(explanation(code)&&!explanation(code).includes(raw))
 }
 for(const reason of ['history_prior','history_unclear','review',raw,'__proto__']){
  const input={scope,current:()=>true,release:async()=>({entry:{owner:scope.applicant,ref:scope.account,tenant:scope.tenant,email:scope.mailbox,portal}})}
  const box={writeFiles:async()=>{},readFileToBuffer:async({path})=>path.endsWith('/end')?Buffer.from(JSON.stringify({reason})):null,
   runCommand:async()=>({wait:async()=>({exitCode:0})})}
  await assert.rejects(runBrowser(input,null,(_,start)=>start(box)),err=>err.message===(explanation(reason)?reason:'connection'))
 }
})
test('approved browser can only resume a corroborated draft without forwarding candidate history',
 {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
 const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']})
 try{
  const fixture={newPage:async()=>{
   const p=await browser.newPage()
   p.on('request',r=>{r.continue=async()=>{
    assert.equal(r.method(),'GET')
    const body=r.url()===home+'/userHome'?'My Applications<table><tr><td>Data Analyst</td><td>JR-100</td><td>Draft</td></tr></table>':'Data Analyst JR-100 <button>Continue Application</button>'
    await r.respond({status:200,contentType:'text/html',body:'<p>'+scope.mailbox+'</p>'+body})
   }})
   return p
  }}
  const d=await signedPage({browser:fixture,scope:{...scope,expires:Date.now()+50000},current:async()=>true,
   diagnostic:()=>{},reviewHistory:()=>assert.fail('history left worker')})
  assert(d.resume)
  assert.equal(d.action(await d.inspect(),'resume').label,'Continue Application')
  assert.throws(()=>d.action({buttons:[{label:'Continue'}]},'resume'),/history_changed/)
  assert.throws(()=>d.arm('begin'),/history_changed/)
  d.arm('resume')
  assert.equal(await d.page.evaluate(url=>fetch(url,{method:'POST'}).then(()=>true,()=>false),
    portal+'/wday/cxs/example/jobpostings/Data-Analyst_JR-100/jobapplications'),false)
 }finally{await browser.close()}
})
