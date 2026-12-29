import {viewerPort} from './viewer-port.cjs'
import {visibleStep} from './visible-step.mjs'
import {setTimeout as sleep} from 'node:timers/promises'

// Chromium can temporarily change the input coordinate scale while capturing
// a frame. Drain an existing capture and keep new captures out until mouseup.
// The viewer still answers reads with its original blank frame during input.
export function frameGuard(current){
  let held=false,finished=false,pending
  async function capture(take){
    if(held||finished)return null
    if(pending)throw Error('Capture already active')
    pending=Promise.resolve().then(take)
    try{return await pending}finally{pending=null}
  }
  async function acquirePointer(){
    if(held||finished||!current())throw Error('Pointer unavailable')
    held=true
    try{
      if(pending)await pending
      if(finished||!current())throw Error('Viewer unavailable')
      let released=false
      return ()=>{if(!released){held=false;released=true}}
    }catch(error){held=false;throw error}
  }
  // The confirmation navigation destroys the original document. Finish
  // any read before navigation and never expose the destination in a frame.
  async function finishFrames(){
    if(finished||!current())return false
    finished=true
    if(pending)await pending
    return current()
  }
  return {capture,acquirePointer,finishFrames}
}

// No remote control of the form. The only pointer input is a fresh
// applicant action inside a visible, original verification surface.
export async function deliveryView(page,origin,running,mayWait){
  let lease,driven=false,lost=false,last=0,original,url,previous,waiting=false,manualUntil=0
  const blank=await page.screenshot({type:'jpeg',encoding:'base64'})
  function current(){
    if(driven&&!lost&&running()&&lease?.()&&performance.now()-last<5200&&!page.isClosed())return true
    if(driven)lost=true
    return false
  }
  const frames=frameGuard(current)
  const same=async()=>!!original&&page.url()===url&&await original.evaluate(([d,f])=>
    d===document&&f?.isConnected===true&&document.querySelector('form#application-form')===f&&
    document.querySelectorAll('form#application-form').length===1)
  const step=async()=>await same()?page.evaluate(visibleStep):'none'
  let end=0
  const promptLive=()=>waiting&&performance.now()<end&&mayWait()&&current()
  const waitForApplicant=async(ms=20000)=>{
    if(!Number.isFinite(ms)||ms<=0||waiting)return false
    end=performance.now()+Math.min(ms,20000)
    if(waiting||!current()||!mayWait()||await step()!=='human')return false
    waiting=true
    try{
      while(promptLive()){
        await sleep(Math.max(1,Math.min(120,end-performance.now())))
        if(!promptLive())return false
        const now=await step()
        if(now!=='human')return now==='monitoring'&&promptLive()
      }
      return false
    }finally{waiting=false;manualUntil=0}
  }
  const manualActive=()=>promptLive()&&performance.now()<manualUntil
  function onJoin(valid){
    if(driven&&performance.now()-last>=5200)lost=true
    lease=valid
    previous=null
  }
  async function display(cmd,valid,frame){
    const live=()=>valid()&&valid===lease&&running()&&!lost&&(!driven||current())
    const previousFrame=previous
    previous=null
    try{
      if(!live())throw Error()
      if(cmd.type!=='read'){
        if(cmd.type!=='point'||!waiting||!previousFrame?.attention||cmd.frame!==previousFrame.frame||
           performance.now()-previousFrame.time>2500||await step()!=='human'||!mayWait())throw Error()
        const x=cmd.x/0.75,y=cmd.y/0.75
        const safe=await page.evaluate(({x,y})=>{
          const element=document.elementFromPoint(x,y)
          if(!(element instanceof HTMLIFrameElement)||element.closest('button,a,label'))return false
          const src=new URL(element.src),r=element.getBoundingClientRect()
          return ['https://www.google.com','https://www.recaptcha.net'].includes(src.origin)&&
            src.pathname.startsWith('/recaptcha/')&&r.width>120&&r.height>90&&
            /verification challenge|recaptcha challenge|security challenge/i.test(element.title)
        },{x,y})
        if(!safe||!promptLive()||!live())throw Error()
        manualUntil=performance.now()+4500
        await page.mouse.click(x,y)
      }
      const picture=await frames.capture(async()=>{
        if(!original||page.url()!==url)return null
        const before=await step()
        if(before!=='monitoring'&&!(before==='human'&&promptLive()))return null
        const image=await page.screenshot({type:'jpeg',encoding:'base64',quality:65})
        if(image.length>350000||await step()!==before||before==='human'&&!promptLive())return null
        return {image,attention:before==='human'}
      })
      const {image,attention}=picture||{image:blank,attention:false}
      if(!live())throw Error()
      last=performance.now()
      previous={frame,attention,time:last}
      driven=true
      return {image,attention}
    }catch{lost=true;throw Error()}
  }
  const port=await viewerPort({origin,display,onJoin})
  return {port,current,waitForApplicant,manualActive,acquirePointer:frames.acquirePointer,
    finishFrames:frames.finishFrames,
    retain(handle,address){if(original||!current())throw Error();original=handle;url=address}}
}
