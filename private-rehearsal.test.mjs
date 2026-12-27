// All bearer strings here are inert fixtures consumed by a local stub only.
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {rehearsalHandler} from './private-rehearsal.mjs'
import {validPractice} from './rehearsal-state.mjs'
import {sessionForBrowser} from './browser-owner.mjs'

const project='https://fiction.invalid',origin='https://app.invalid',owner=randomUUID()
Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:project,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fixture',ASCEND_APPLICATION_ORIGIN:origin})
const email='applicant@example.invalid'
const session={iss:project+'/auth/v1',role:'authenticated',sub:owner,session_id:randomUUID(),exp:Math.floor(Date.now()/1000)+600}
const bearer=(s={})=>'Bearer fixture.'+Buffer.from(JSON.stringify({...session,...s})).toString('base64url')+'.invalid'
const frame='a'.repeat(64)
const click={mode:'click',frame,x:480,y:390}
const prompt={state:'prompt',frame,image:'/9j/AAAA',width:960,height:600}
function fixture(){
  const state={who:{id:owner,email,email_confirmed_at:'previously'},members:[{id:owner}],workspace:[{paused:true}],
    calls:[],commands:[],before:()=>{},reply:()=>undefined}
  const handler=rehearsalHandler({
    eligible:async addr=>addr===email,
    async request(url,init){
      assert.equal(init.method,'GET')
      assert.equal(init.cache,'no-store')
      assert.equal(init.redirect,'error')
      assert.equal(init.credentials,'omit')
      state.calls.push(url)
      if(url===project+'/auth/v1/user')return Response.json(state.who)
      if(url===project+'/rest/v1/members?select=id&id=eq.'+owner)return Response.json(state.members)
      if(url===project+'/rest/v1/pipeline?id=eq.1&select=paused:data->automatedSubmissionsPaused')return Response.json(state.workspace)
      assert.fail('No further data access allowed')
    },
    async run(cmd){
      state.commands.push(cmd)
      state.before(cmd)
      return state.reply(cmd)??(cmd.mode==='close'?{state:'closed'}:cmd.mode==='click'?{state:'complete'}:prompt)
    }
  })
  state.invoke=async(body,headers={},method='POST')=>{
    const result={}
    const res={setHeader(k,v){result[k]=v},status(n){result.code=n;return this},end(){},json(v){result.body=v}}
    await handler({method,body,headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json',
      authorization:bearer(),...headers}},res)
    assert.equal(result['Cache-Control'],'private, no-store')
    return result
  }
  return state
}
test('only the isolated exercise protocol passes membership and session guards',async()=>{
  const f=fixture()
  for(const body of [{mode:'open'},{mode:'read'},click,{mode:'close'}]){
    const r=await f.invoke(body)
    assert.equal(r.code,200)
    assert.equal(validPractice(r.body,body.mode),true)
    const binding=f.commands[0].binding
    assert.match(binding,/^[a-f0-9]{64}$/)
    assert.deepEqual(f.commands.at(-1),{...body,binding})
  }
  assert.equal(f.calls.length,24)
  assert.ok(!JSON.stringify(f.commands).includes(owner))
  assert.ok(!JSON.stringify(f.commands).includes(email))
  assert.ok(!JSON.stringify(f.commands).includes(session.session_id))
  await f.invoke({mode:'read'},{authorization:bearer({session_id:randomUUID()})})
  assert.notEqual(f.commands[0].binding,f.commands.at(-1).binding)
  await f.invoke({mode:'read'},{authorization:bearer({exp:session.exp+1})})
  assert.equal(f.commands[0].binding,f.commands.at(-1).binding)
  assert.notEqual(f.commands[0].binding,sessionForBrowser(project,owner,bearer()))
})
test('no GET provisioning, cross-origin requests, additional input, target, attempt or credentials',async()=>{
  const f=fixture(),open={mode:'open'}
  for(const headers of [{origin:'https://other.invalid'},{'sec-fetch-site':'same-site'},{'content-type':'text/plain'},{authorization:''}]){
    assert.ok((await f.invoke(open,headers)).code>=400)
  }
  assert.equal((await f.invoke(open,{},'GET')).code,405)
  for(const value of [null,[],{mode:'submit'},{mode:'resume'},{mode:'focus'},{mode:'type'},
    {...open,attemptId:'test'},{...open,url:project},{...open,binding:frame},{...open,job:'sample'},
    {...click,key:'space'},{...click,text:'x'},{...click,x:0.5},{...click,y:600},{...click,x:960},
    {...click,y:-1},{...click,frame:frame.toUpperCase()},{...click,frame:''},{...click,mode:'read'}]){
    assert.equal((await f.invoke(value)).code,423)
  }
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.commands,[])
})
test('only the verified applicant and a current paused membership can open a rehearsal',async()=>{
  for(const change of [s=>s.who.email='helper@example.invalid',s=>s.who.email_confirmed_at=null,s=>s.who.id=randomUUID(),
     s=>s.members=[],s=>s.members.push({id:owner}),s=>s.workspace=[],s=>s.workspace[0].paused='true',
     s=>s.workspace[0].paused=false]){
    const f=fixture()
    change(f)
    assert.equal((await f.invoke({mode:'open'})).code,403)
    assert.deepEqual(f.commands,[])
  }
  for(const change of [{exp:0},{sub:randomUUID()},{role:'anon'},{iss:origin},{session_id:'unknown'}]){
    const f=fixture()
    assert.equal((await f.invoke({mode:'open'},{authorization:bearer(change)})).code,403)
    assert.deepEqual(f.commands,[])
  }
})
test('access loss withholds the image and closes only the original opening',async()=>{
  for(const change of [s=>s.members=[],s=>s.who.id=randomUUID(),s=>s.workspace[0].paused=false]){
    const f=fixture()
    f.before=()=>change(f)
    const result=await f.invoke({mode:'open'})
    assert.equal(result.code,403)
    assert.equal(result.body,undefined)
    assert.deepEqual(f.commands.map(c=>c.mode),['open','close'])
    assert.equal(f.commands[0].binding,f.commands[1].binding)
  }
})
test('reject unsolicited identity data, dimensions, links, malformed frames and receipt labels',async()=>{
  for(const value of [{state:'confirmed'},{...prompt,who:owner},{...prompt,url:origin},{...prompt,height:599},
    {...prompt,frame:'x'},{...prompt,image:'https://example.invalid'},{...prompt,image:'/9j/'+'A'.repeat(520000)}]){
    const f=fixture()
    f.reply=()=>value
    const r=await f.invoke({mode:'read'})
    assert.equal(r.code,403)
    assert.equal(r.body,undefined)
    assert.deepEqual(f.commands.map(x=>x.mode),['read'])
  }
})

test('a stale image is never accepted as a click result',async()=>{
  const f=fixture()
  f.reply=()=>prompt
  assert.equal((await f.invoke(click)).code,403)
  f.reply=()=>({...prompt,frame:'f'.repeat(64)})
  assert.equal((await f.invoke(click)).body.frame,'f'.repeat(64))
})
