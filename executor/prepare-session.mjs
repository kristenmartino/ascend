import {Halt,checkedClick,requireStep as need,normalize} from './observe.mjs'
import {choose} from './vision.mjs'
import {hash} from '../review/material.mjs'
import {setTimeout as wait} from 'node:timers/promises'

// High-level host decisions only. No script, arbitrary URL, selector or coordinate input.
export async function prepareSession({page,current,driver,vision,review,authorize,beforeFile,stopAtReview=false}){
 let readback,started=false,prior='',last='',reopening=false
 const valid=async()=>await current()&&await driver.valid()
 for(let round=0;round<100;round++){
  need(await valid(),'session')
  const state=await driver.inspect()
  need(!state.challenge,'challenge')
  need(!state.applied,'history_prior')
  // An applicant-only step is terminal even if a generic Next button
  // appears. Never give test content or navigation to the planner.
  if(state.handoff==='assessment'){
   need(await valid(),'session')
   if(authorize)throw new Halt('assessment')
   return {state:'handoff',reason:'assessment',instructions:state.instructions}
  }
  if(stopAtReview&&state.review){
   need(!authorize&&started&&await valid(),'review')
   return {state:'handoff',reason:'review'}
  }
  const key=hash(state)
  const plan=await review(state,readback)
  if(plan.kind==='stop')return
  need(await valid(),'session')
  if(plan.kind==='refresh'||key!==hash(await driver.inspect())){readback={changed:true};continue}
  if(plan.kind==='reopen'){
   need(state.review&&!reopening,'review')
   reopening=true
   await driver.reopen()
   continue
  }
  if(plan.kind==='final'){
   need(started&&state.review&&!state.invalid&&typeof authorize==='function','review')
   const button=driver.finalControl(state)
   need(button?.kind==='final','button')
   const target=await driver.control(button)
   try{
    await target.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}))
    const rect=await target.boundingBox()
    need(rect&&rect.width<680&&rect.height<140,'size')
    const png=await target.screenshot({type:'png'})
    await choose({modal:false,rows:[]},[{...button,png}],true,vision)
    const exact=async()=>await valid()&&key===hash(await driver.inspect())&&
     await target.evaluate(e=>e.isConnected)&&normalize(await target.evaluate(e=>e.innerText))===normalize(button.label)
    need(await exact()&&await authorize('final')===true,'approval')
    await checkedClick(page,target,exact,()=>driver.armFinal())
    return await driver.receipt()
   }finally{await target.dispose()}
  }
  need(!state.review,'review')
  if(plan.kind==='fill'||plan.kind==='file'){
   need(started&&state.intermediate,'step')
   if(plan.kind==='file'&&(beforeFile||authorize))need(await (beforeFile||authorize)('upload')===true&&await valid()&&key===hash(await driver.inspect()),'approval')
   try{readback=await driver.enter(plan,valid)}catch(e){readback={halt:e.name,reason:e instanceof Halt?e.message:'control'};await wait(800)}
   continue
  }
  if(plan.kind==='add')need(started&&state.intermediate,'step')
  const action=driver.action(state,plan.kind)
  need(action&&action.label&&action.kind==='advance','action')
  if(plan.kind==='begin'){
    need(!started||reopening,'used')
  }
  if(plan.kind==='advance')need(started&&state.intermediate&&!state.invalid,'incomplete')
  const tag=hash([state.location,state.step,action.label,plan.kind==='add'?state.fields.length:null])
  need(tag!==last&&tag!==prior,'repeat')
  const target=await driver.control(action)
  try{
   await target.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}))
   const box=await target.boundingBox()
   need(box&&box.width<680&&box.height<140,'size')
   const png=await target.screenshot({type:'png'})
   const result=await choose({modal:false,rows:[]},[{...action,id:0,png}],false,vision)
   need(result.id===0,'plan')
   const unchanged=async()=>await valid()&&key===hash(await driver.inspect())&&
     await target.evaluate(e=>e.isConnected)&&normalize(await target.evaluate(e=>e.innerText))===normalize(action.label)
   // A transient prompt may disappear during visual planning. Discard the
   // proposed action and obtain a new decision on the actual page.
   if(!await unchanged()){readback={changed:true};continue}
   driver.arm(plan.kind,state)
   let stale=false
   try{
    await checkedClick(page,target,async()=>{
     stale=!await unchanged()
     return !stale
    })
   }catch(e){
    // Only a rejected pre-press check is recoverable. Never repeat a press.
    if(!stale||!(e instanceof Halt)||e.message!=='changed'||!['advance','add'].includes(plan.kind))throw e
    readback={changed:true}
    continue
   }
   if(plan.kind==='resume'||plan.kind==='begin')started=true
   prior=last;last=tag
   readback={pressed:plan.kind}
   await wait(4000)
  }finally{await target.dispose()}
 }
 throw Error('limit')
}
