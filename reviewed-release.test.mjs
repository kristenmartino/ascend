import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

// Test both the build setting and the independent runtime setting. These
// environment changes only affect this isolated Node test process.
test('reviewed builds require an explicit workspace opt-in, one send and current proof',async()=>{
  delete process.env.ASCEND_REVIEWED_DELIVERY
  process.env.VERCEL_ENV='production'
  assert.equal((await import('./next.config.mjs?production')).default.env.ASCEND_REVIEWED_DELIVERY,'single')
  delete process.env.VERCEL_ENV
  assert.equal((await import('./next.config.mjs?unknown')).default.env.ASCEND_REVIEWED_DELIVERY,'held')
  process.env.ASCEND_REVIEWED_DELIVERY='single'
  process.env.VERCEL_ENV='preview'
  assert.equal((await import('./next.config.mjs?preview')).default.env.ASCEND_REVIEWED_DELIVERY,'held')
  delete process.env.VERCEL_ENV
  assert.equal((await import('./next.config.mjs?local')).default.env.ASCEND_REVIEWED_DELIVERY,'single')
  const {submissionHold,submissionsPaused}=await import('./submission-pause.mjs')
  const {receiptSyncHold,canRecover}=await import('./recovery-policy.mjs')
  assert.equal(submissionHold,false)
  assert.equal(receiptSyncHold,true)
  for(const value of [true,undefined,null,'false',0,false]){
    const data={automatedSubmissionsPaused:value}
    assert.equal(submissionsPaused(data),value!==false)
    assert.equal(canRecover(data),false)
  }
  const url='https://posting.invalid/fake'
  const hook=registerHooks({resolve(name,ctx,next){
    if(name==='./greenhouse-menus.mjs'&&ctx.parentURL.endsWith('/release-service.mjs'))
      return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent('export const boardMatches=url=>url==='+JSON.stringify(url))}
    return next(name,ctx)
  }})
  const {windowRequest,releaseStore}=await import('./release-service.mjs')
  hook.deregister()
  const {formKey}=await import('./release-window.mjs')
  const input={intent:'apply-now',approval:'approve-and-apply',scope:'single',revision:85,id:'fictional',version:2,
    destination:url,email:'applicant@example.invalid',screen:{digest:formKey,letter:false,answers:Array(6).fill('test'),at:Date.now()},reviewDigest:'a'.repeat(64)}
  for(const phase of ['check','send']){
    assert.equal(windowRequest(input,phase),true)
    for(const change of [{approval:undefined},{scope:'batch'},{version:3},{revision:79},{revision:81},{revision:82},{destination:url+'2'},
      {screen:{...input.screen,at:1}},{retryRunId:'x'},{reviewDigest:null}])
      assert.equal(windowRequest({...input,...change},phase),false)
    let calls=0
    const store={held:false,candidate:()=>true,owner:()=>1,account:async()=>input.email,
      read:async()=>({revision:85,data:{automatedSubmissionsPaused:true,jobs:[]}})}
    await assert.rejects(releaseStore(store,input,phase,input.email,{mode:'delivery',expires:Date.now()+600000,call(){calls++}},{}))
    assert.equal(calls,0)
  }
})
