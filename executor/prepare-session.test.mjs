import {navigation} from '../adapters/workday-controls.mjs'
import {prepareSession} from './prepare-session.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
test('no navigation after review, changed context, or ambiguous destination',async()=>{
 const state={intermediate:true,buttons:[{label:'Save and Continue'}]}
 assert(navigation(state,'advance'))
 for(const change of [{review:true},{applied:true},{challenge:true},{intermediate:false},{buttons:[{label:'Submit'}]},{buttons:state.buttons.concat(state.buttons)}])
   assert(!navigation({...state,...change},'advance'))
 const driver={valid:async()=>true,inspect:async()=>({...state,review:true}),action:navigation}
 await assert.rejects(prepareSession({current:async()=>true,driver,review:async()=>({kind:'advance'})}),/review/)
 await assert.rejects(prepareSession({current:async()=>false,driver}),/session/)
})

test('repeatable records allow one distinct add control only on an intermediate page',()=>{
 const add={label:'Add Another',type:'add-button'}
 const s={buttons:[add,{type:'add-button',label:'Add'}],intermediate:true}
 assert(navigation(s,'add'))
 for(const diff of [{review:true},{intermediate:false},{buttons:[add,add]},{buttons:[{...add,label:'Submit'}]}])
   assert(!navigation({...s,...diff},'add'))
})

test('late form changes discard the plan before arming or clicking and require another decision',async()=>{
 const state={step:'',buttons:[{label:'Apply Manually'}],fields:[],text:'Loading'}
 const target={evaluate:async()=>true,boundingBox:async()=>({width:110,height:38}),screenshot:async()=>Buffer.from('button'),dispose:async()=>{}}
 const driver={valid:async()=>true,inspect:async()=>structuredClone(state),control:async()=>target,action:navigation,arm:()=>assert.fail('armed')}
 let reviews=0
 await prepareSession({current:async()=>true,driver,vision:async()=>{state.text='Ready';return {button:1,action:'advance'}},
  review:async (view,r)=>{
   if(++reviews===1)return {kind:'begin'}
   assert.equal(view.text,'Ready')
   assert.deepEqual(r,{changed:true})
   return {kind:'stop'}
  }})
 assert.equal(reviews,2)
})
