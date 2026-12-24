import test from 'node:test'
import assert from 'node:assert/strict'
import {takeInvitation,acceptInvitation,mayApprove,requiresApplicant,sharedRole} from './helper-access.mjs'
import {sharedStore,contactKey} from './shared-service.mjs'

const config={base:'https://example.invalid',key:'test'}
const address='invited@example.invalid'
const invite={hash:'a'.repeat(45)}
const user={id:'sample',email:address,invited_at:'before',email_confirmed_at:'after'}
const result=data=>({ok:true,json:async()=>data})
test('A root invitation is removed before display and only a single invitation hash is accepted',()=>{
  for(const [hash,expected] of [['#invite='+invite.hash,invite],['#invite=short',null],
    ['#access_token=test&type=invite',null],['#invite='+invite.hash+'&invite=again',null]]){
    const seen=[]
    assert.deepEqual(takeInvitation({location:{pathname:'/',hash},history:{replaceState:(...args)=>seen.push(args)}}),expected)
    assert.deepEqual(seen,[[null,'','/']])
  }
})
test('Only a verified, pending invite may set a password and activate once',async()=>{
  for(const mode of ['active','mismatch','expired','taken','revoked']){
    const seen=[]
    const request=async (url,init)=>{
      seen.push(init.method+' '+new URL(url).pathname)
      assert.equal(init.redirect,'error')
      assert.equal(init.credentials,'omit')
      assert.equal(init.cache,'no-store')
      if(seen.length===1){
        assert.equal(init.headers.Authorization,undefined)
        assert.deepEqual(JSON.parse(init.body),{type:'invite',token_hash:invite.hash})
        return result({access_token:'fictional'})
      }
      assert.equal(init.headers.Authorization,'Bearer fictional')
      return result([null,null,mode==='expired'?{...user,email_confirmed_at:null}:user,mode!=='taken',user,mode!=='revoked'][seen.length])
    }
    const pending=acceptInvitation(config,{...invite},mode==='mismatch'?'else@example.invalid':address,'fictional input',request)
    if(mode==='active')assert.equal(await pending,true)
    else await assert.rejects(pending)
    assert.deepEqual(seen,['POST /auth/v1/verify','GET /auth/v1/user','POST /rest/v1/rpc/pending_shared_helper',
      'PUT /auth/v1/user','POST /rest/v1/rpc/accept_shared_helper'].slice(0,mode==='taken'?3:['expired','mismatch'].includes(mode)?2:5))
  }
})
test('No implied assignment from workspace membership, incomplete form or prior attempt',async()=>{
  assert.equal(await sharedRole(config,{access_token:'fictional'},async()=>result('admin')),'member')
  for(const [role,complete,prior,result] of [['member',true,false,false],['helper',false,false,false],
    ['helper',true,true,false],['helper',true,false,true],['applicant',true,true,true]])
    assert.equal(mayApprove(role,complete,prior),result)
  for(const label of ['I declare this is accurate','I attest to the following','Identity verification','Applicant’s statement','I confirm','Electronic signature'])
    assert.ok(requiresApplicant({label}))
  assert.ok(requiresApplicant({label:'Select one',choices:['I accept']}))
  assert.equal(requiresApplicant({label:'Describe the SQL project.'}),false)
})
test('The verified caller and assignment must persist, single job only, no prior exception',async()=>{
  const owner='e13de93c-f0c2-49b5-8633-6117bf9a0001',caller='ceec8040-5e6e-45d3-9c5e-1ccb62eb6295'
  const account={owner:()=>caller,candidate:id=>id===caller,account:async()=>address}
  const auth={applicant_id:owner,initiator:address,applicant:'owner@example.invalid',approver:address,assignment:caller,seal:'witness'}
  let calls=0
  const channel={mode:'delivery',call:async()=>{calls++;return {...auth}}}
  const input={intent:'apply-now',scope:'single',revision:6,id:'abc',email:auth.applicant}
  const start=over=>sharedStore(account,{...input,...over},address,channel,{timeout:()=>500})
  for(const scope of ['rechecked','batch',undefined])await assert.rejects(start({scope}))
  assert.equal(calls,0)
  const store=await start({})
  assert.equal(store.owner(),owner)
  assert.equal(store.shared.accepts({id:'abc',status:'Approved',versions:[{approvedBy:address,reviewedForm:{},dispatch:{state:'manual'}}]}),false)
  assert.equal(await store.account(),address)
  auth.seal='changed'
  await assert.rejects(store.account())
  auth.initiator=auth.applicant
  await assert.rejects(start({}))
  const contact={first:'Sample',last:'Applicant',phone:'2025550100',email:auth.applicant}
  assert.notEqual(contactKey(contact),contactKey({...contact,email:address}))
})
