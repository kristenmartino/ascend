import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewedPlan,summary,identify} from '../executor/reviewed.mjs'
import {hash} from '../review/material.mjs'
import {workdayDraft} from '../adapters/workday-draft.mjs'
import {visualPlanner,runBrowser} from './browser-host.mjs'
import {readLibrary} from './library.mjs'

const portal='https://fiction.wd22.myworkdayjobs.com',home=portal+'/en-US/External'
const scope={portal,tenant:'External',home,mode:'login',purpose:'draft',approved:true,delivery:true,
 posting:home+'/job/remote/Analyst_Ab12',reqId:'Ab12',expires:Date.now()+60000,
 mailbox:'person@example.invalid',applicant:'fixture',account:'example'}
const bytes=Buffer.from('%PDF-sample'),doc={name:'sample.pdf',sha256:hash(bytes),bytes:bytes.length}
const packet={materials:{documents:{resume:doc}},files:{'sample.pdf':bytes.toString('base64')}}
const text='current step 3 of 3 Review Work history Manager resume sample.pdf 5 KB Back Submit'
const fields=[{id:7,label:'Work history',type:'text',selected:'Manager'},{id:17,type:'file',label:'Resume'}]
const [a,b]=identify(fields)
const map={version:1,summary:summary(text,doc.name),screens:[{controls:[{key:a.key,value:'Manager',edit:true},{key:b.key,document:'resume'}]}]}
const step={intermediate:true,fields,text:'sample.pdf Successfully Uploaded!'}
const review={review:true,text}

test('No authority on open, only a user action can present a single version for approval',async()=>{
 const calls=[]
 const invoke=(action,input)=>readLibrary({base:'https://fixture.invalid',key:'test'},{access_token:'fiction',user:{id:'test'}},action,input,
  async(url,o)=>{calls.push([url,JSON.parse(o.body)]);return Response.json({state:'held'})})
 await assert.rejects(invoke('approval',{action:'send',id:doc.sha256}))
 await assert.rejects(invoke('approval',{action:'approve-once',id:'stale'}))
 await invoke('approval',{action:'check',id:doc.sha256})
 assert.deepEqual(calls,[['/api/approved-draft',{action:'check',id:doc.sha256}]])
})
test('review requires a verified upload, the whole form and exact text',()=>{
 assert.throws(()=>reviewedPlan(map,packet)(review))
 assert.throws(()=>reviewedPlan(map,packet)({...step,fields:[...fields,{type:'checkbox',label:'New'}]}))
 assert.throws(()=>reviewedPlan(map,{...packet,files:{'sample.pdf':'AAAA'}}))
 for(const s of [review,{...review,text:text.replace('Manager','Director')},{...review,invalid:true}]){
  const decide=reviewedPlan(map,packet)
  assert.equal(decide(step).kind,'file')
  assert.equal(decide(step,{verified:17}).kind,'advance')
  if(s===review)assert.equal(decide(s,{pressed:'advance'}).kind,'final')
  else assert.throws(()=>decide(s,{pressed:'advance'}))
 }
})
test('one bound application only, even if the button is clicked again',()=>{
 for(const delivery of [true,false]){
  const policy=workdayDraft({...scope,delivery})
  const root=portal+'/wday/cxs/fiction/jobapplication/'+'a'.repeat(32)
  policy.edit(false)
  assert(policy.permits(root+'/initialize','POST'))
  const final=root+'/finalize'
  assert(!policy.permits(final,'POST'))
  assert(!policy.takeFinal(final,'POST'))
  if(!delivery){assert.throws(()=>policy.armFinal());continue}
  policy.armFinal()
  for(const url of [final+'?x=1',final.replace('fiction','different'),final.replace('aaa','bbb')])assert(!policy.takeFinal(url,'POST'))
  assert(!policy.takeFinal(final,'GET'))
  assert(policy.takeFinal(final,'POST'))
  assert(!policy.takeFinal(final,'POST'))
  assert.throws(()=>policy.armFinal())
 }
})
test('metered planner sees only a control image, no portal data',async()=>{
 const actions=[],host={enabled:true,actors:['owner'],ledger:async(auth,id,op)=>{
  actions.push(op);return op==='inspect'?'pending':true
 },send:async({model},body)=>{
  assert(!body.includes(scope.mailbox)&&!body.includes(scope.portal))
  return {model,usage:{input_tokens:100,output_tokens:15},status:'completed',output:[{type:'message',content:[{text:'{"action":"advance","button":1}'}]}]}
 }}
 const plan=visualPlanner(host,'fixture','owner')
 await assert.rejects(plan('not an image',false))
 assert.equal((await plan('iVBORw0KGgo',false)).action,'advance')
 assert.deepEqual(actions,['reserve','inspect','settle'])
})
test('private transport never delegates decisions to the scheduled account worker',async()=>{
 const put=[],gates=[]
 const input={scope,packet,current:()=>true,authorize:async x=>{gates.push(x);return true},
  release:async()=>({inventory:map,entry:{owner:'fixture',ref:'example',email:scope.mailbox,portal,tenant:scope.tenant}})}
 const resp=[{gate:'upload'},{gate:'final'}]
 const box={writeFiles:async ([{path}])=>put.push(path),runCommand:async({args})=>{
   assert.deepEqual(args,['accounts/draft-runtime.mjs'])
   return {wait:async()=>({exitCode:0})}
  },readFileToBuffer:async({path})=>{
   const v=path.endsWith('/end')?{receipt:doc.sha256}:resp.shift()
   return v&&Buffer.from(JSON.stringify(v))
  }}
 assert.equal(await runBrowser(input,null,(_,start)=>start(box)),doc.sha256)
 assert.deepEqual(gates,['upload','final'])
 assert.deepEqual(put,['/dev/shm/task.json','/dev/shm/in1','/dev/shm/in2'])
})

test('discarded proposals are replanned, verified inputs and actual presses are never repeated',()=>{
 const blank={...step,fields:[{...fields[0],selected:''},fields[1]]}
 const plan=reviewedPlan(map,packet)
 assert.equal(plan(blank).kind,'fill')
 assert.equal(plan(blank,{changed:true}).kind,'fill')
 assert.equal(plan(step,{verified:7}).kind,'file')
 assert.equal(plan(step,{changed:true}).kind,'file')
 assert.equal(plan(step,{verified:17}).kind,'advance')
 assert.equal(plan(step,{changed:true}).kind,'advance')
 assert.equal(plan(review,{pressed:'advance'}).kind,'final')
 const stale=reviewedPlan(map,packet)
 stale(blank)
 assert.throws(()=>stale(blank,{verified:7}),/changed/)
 const repeat=reviewedPlan(map,packet)
 repeat(step)
 repeat(step,{verified:17})
 assert.throws(()=>repeat(step,{pressed:'advance'}),/repeat/)
 const missing=reviewedPlan(map,packet)
 missing(step)
 missing(step,{verified:17})
 assert.throws(()=>missing(review,{changed:true}),/review/)
})

test('distinguish a denied login from a service interruption without retrying delivery',async()=>{
 const calls=[]
 const perform=(action,status)=>readLibrary({base:'https://fixture.invalid',key:'test'},
  {access_token:'fiction',user:{id:'test'}},'approval',{action,id:doc.sha256},async()=>{
   calls.push(action)
   return new Response(null,{status})
  })
 assert.deepEqual(await perform('check',403),{state:'session'})
 await assert.rejects(perform('check',409))
 await assert.rejects(perform('approve-once',403))
 await assert.rejects(perform('approve-once',409))
 assert.deepEqual(calls,['check','check','approve-once','approve-once'])
})

test('partial observations are only accepted in preparation, never for final review',()=>{
 const partial={...map,summary:undefined}
 assert.throws(()=>reviewedPlan(partial,packet))
 const plan=reviewedPlan(partial,packet,false,true)
 assert.equal(plan({...step,text:'Attach résumé'}).kind,'file')
 assert.throws(()=>reviewedPlan(partial,packet,false,true)(step))
 assert.throws(()=>reviewedPlan(map,packet,false,true)(review))
})
test('only the exact draft-only action is allowed in the library',async()=>{
 let calls=0
 const invoke=action=>readLibrary({base:'https://fixture.invalid',key:'test'},{access_token:'fiction',user:{id:'a'}},'approval',
  {id:doc.sha256,action},async(url,o)=>{
    calls++
    assert.equal(JSON.parse(o.body).action,'continue')
    return Response.json({state:'visited',stage:'assessment'})
  })
 await assert.rejects(invoke('continue-and-send'))
 assert.equal((await invoke('continue')).stage,'assessment')
 assert.equal(calls,1)
})
