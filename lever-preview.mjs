import {inspectForm} from './employer-browser.mjs'
import {privateStep} from './screening.mjs'

import {observeLever} from './submission/engine/lever-observe.mjs'

// null delegates to the existing complete editor. A preview never supplies
// identifiers, choices' machine values, a screen, an approval or an empty proof.
export async function leverPreview(page,meta){
  const stop={reason:'questions'}
  if(meta?.provider!=='lever'||!meta.title||!meta.url||meta.liveTitle)return {reason:'changed'}
  const blank={provider:'lever',title:meta.title,url:meta.url,screened:true}
  const read=async()=>{
    const gate=await page.evaluate(inspectForm,blank)
    if(gate.reason)return {reason:gate.reason}
    const state=await page.evaluate(observeLever,blank.url)
    if(state.reason)return {reason:state.reason}
    if(state.visible.some(q=>[q.label,...q.choices].some(privateStep)))return stop
    return state
  }
  try{
    const first=await read()
    if(first.reason)return first
    await new Promise(resolve=>setTimeout(resolve,100))
    const second=await read()
    if(second.reason)return second
    if(JSON.stringify(first)!==JSON.stringify(second))return {reason:'changed'}
    const {visible,reasons}=second
    if(!visible.length||visible.length>40)return stop
    if(!reasons.length&&visible.every(q=>!q.choices.length))return null
    return {reason:'questions',blocked:'Partial preview',preview:{visible,reasons:[...reasons,'incomplete'].sort()}}
  }catch{return stop}
}
