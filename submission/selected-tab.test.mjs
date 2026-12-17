import test from 'node:test'
import assert from 'node:assert/strict'
import {companionId,observeTab} from './selected-tab.mjs'
const listing='https://jobs.lever.co/example/aaaaaaaa-1111-4000-8000-000000000012'
const destination=listing+'/apply',id='a'.repeat(32)
function fixture(overrides={}){
 let checked,receive,disconnect,opened=0,closed=0,current=true
 const states=[]
 const close=observeTab({id,listing,destination,show:s=>states.push(s),active:()=>current,
   connect:(app,{name})=>{
     assert.equal(app,id);assert.equal(name,'ascend-review-tab-v1')
     opened++
     return {name,onMessage:{addListener:f=>receive=f,removeListener(){}},
       onDisconnect:{addListener:f=>disconnect=f,removeListener(){}},
       postMessage:m=>{checked=m},disconnect:()=>closed++}
   },...overrides})
 if(opened){
   assert.deepEqual(Object.keys(checked).sort(),['challenge','type'])
   assert.equal(checked.type,'check')
   assert.match(checked.challenge,/^[a-f0-9]{64}$/)
 }
 const answer=(changes={})=>receive({type:'selected',destination,challenge:checked.challenge,
   documentId:crypto.randomUUID(),until:Date.now()+80000,...changes})
 return {states,opened,answer,disconnect,close,closed:()=>closed,leave:()=>current=false}
}
test('missing configuration, wrong destination and inactive views prevent a connection',()=>{
 assert.equal(companionId,'nfmedgkbiedibikphjebhhgenjkflhap')
 for(const change of [{id:null},{id:'fake'},{active:()=>false},{listing:listing+'/'},
   {destination:destination+'?tracking=1'},{destination:destination.replace('/example/','/alias/')}]) {
   const f=fixture(change)
   assert.equal(f.opened,0)
   assert.deepEqual(f.states,['unavailable'])
 }
})
test('old, different or overbroad responses cannot select the tab',()=>{
 for(const edit of [{type:'fill'},{challenge:'x'},{documentId:'x'},{until:Date.now()-1},
   {until:Date.now()+130000},{until:Infinity},{submit:false},{destination:destination+'/'},
   {destination:destination.replace('/example/','/other/')}]){
   const f=fixture()
   f.answer(edit);f.answer()
   assert.deepEqual(f.states,['unavailable'])
   assert.equal(f.closed(),1)
 }
})
test('closed views, changes and repeated responses cannot revive a match',()=>{
 for(const change of ['second','disconnect','leave','close']){
   const f=fixture()
   if(change==='leave')f.leave()
   if(change==='close')f.close()
   f.answer()
   if(change==='disconnect')f.disconnect()
   f.answer();f.close()
   assert.deepEqual(f.states,change==='close'?[]:change==='leave'?['unavailable']:['matched','unavailable'])
   assert.equal(f.closed(),1)
 }
})
