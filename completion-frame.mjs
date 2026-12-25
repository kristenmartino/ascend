import {pictureLimit} from './completion-view.mjs'
import {visibleStep} from './visible-step.mjs'

// Capture only the reviewed form on the dedicated, short-lived employer page.
// Never capture sign-in, codes, popups, browser chrome or challenge content.
function region(){
  const f=document.querySelector('form#application-form')
  const dialogs=document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog]')
  if(!f||[...dialogs].some(el=>el.getClientRects().length&&el.checkVisibility())||
    document.querySelector('input[type=password],input[autocomplete=one-time-code]')||
    f.querySelector('iframe,video,canvas,object,embed'))return null
  const {x,y,width,height}=f.getBoundingClientRect()
  if(width<180||width>1280||height<60||height>4800)return null
  return {x:Math.max(0,x+scrollX),y:Math.max(0,y+scrollY),width,height,scale:Math.min(1,800/width,2000/height)}
}
export async function viewStep(page,url,emit,stage){
  const safe=async()=>page.url()===url&&await page.evaluate(visibleStep)==='monitoring'&&page.url()===url
  if(!await safe())return false
  let image
  if(stage==='answers'||stage==='attached'){
    const clip=await page.evaluate(region)
    if(clip){
      const jpeg=await page.screenshot({type:'jpeg',quality:67,clip,encoding:'base64',captureBeyondViewport:true})
      if(!await safe())return false
      if(jpeg.length<=pictureLimit)image=jpeg
    }
  }
  return emit(stage,image)
}
