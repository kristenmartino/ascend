import {useEffect,useRef,useState} from 'react'
import s from './DraftLibrary.module.css'

const recheck:Record<string,string>={
 assessment:'Assessment step detected. Read the instructions in the browser. Ascend hasn’t started the assessment.',
 instructions:'Ascend still can’t verify the instructions. You can inspect the signed-in page again.',
 review:'The employer’s review page is open. Nothing was submitted.'
}

export default function BrowserControl({id,access,disabled}:any){
 const [view,set]=useState<any>({}),[pending,busy]=useState(false),[zoom,enlarge]=useState(false)
 const lock=useRef(false)
 const active=view.state==='view',closed=view.state==='closed'||view.state==='inactive'
 useEffect(()=>{
   if(!view.until||closed)return
   const timer=setTimeout(()=>set({state:'inactive'}),Math.max(0,view.until-Date.now()))
   return ()=>clearTimeout(timer)
 },[view.until,closed])
 const send=async(type:string,point?:any)=>{
   if(disabled||lock.current||closed||(!active&&!['take','close'].includes(type)))return
   lock.current=true
   busy(true)
   try{
    const command=['take','close'].includes(type)?{type}:{type,frame:view.frame,...point}
    const result=await access('approval',{action:'control',id,command})
    if(result.state==='closed')set(result)
    else if(['view','returned'].includes(result.state)&&result.until>Date.now())set(result)
    else set({state:'inactive'})
   }catch{set({state:'inactive'})}
   finally{lock.current=false;busy(false)}
 }
 if(closed)return <p role="status">{view.state==='closed'?'Private browser closed.':'The connection ended. Recheck this saved version for an active window. Nothing will restart automatically.'}</p>
 const off=pending||disabled
 const time=view.until&&new Date(view.until).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})
 return <div className={s.takeover}>
  {!active&&<>
   {view.state==='returned'&&<p role="status">Control returned to Ascend. {recheck[view.stage]}</p>}
   <p>Use the same signed-in browser to inspect the page and expand instructions. This session can’t start a test or submit. {time?'Available until '+time+'.':'Available for up to 30 minutes from sign-in.'}</p>
   <button disabled={off} onClick={()=>send('take')}>Take over browser</button>
  </>}
  {active&&<div role="region" aria-label="Signed-in browser" className={s.window}>
   <div className={s.tools}><strong>You have control</strong><span>Private · until {time}</span>
    <button disabled={off} onClick={()=>send('return')}>Return to Ascend</button>
    <button disabled={off} onClick={()=>send('close')}>Close browser</button>
   </div>
   <p role="status">{pending?'Updating…':view.accepted===false?'That control is unavailable during draft review.':'Select instructions or details to expand them. Test and submission controls are off.'}</p>
   <div className={s.viewport}>
    <img alt="Signed-in employer page" draggable={false} style={{width:zoom?'max(100%,1440px)':'100%'}} src={'data:image/jpeg;base64,'+view.image} onClick={e=>{
      const r=e.currentTarget.getBoundingClientRect()
      send('point',{x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height})
    }}/>
   </div>
   <div className={s.tools}>
    <button disabled={off} onClick={()=>send('up')}>Scroll up</button>
    <button disabled={off} onClick={()=>send('down')}>Scroll down</button>
    <button disabled={off} onClick={()=>send('read')}>Refresh view</button>
    <button onClick={()=>enlarge(!zoom)}>{zoom?'Fit page':'Enlarge'}</button>
   </div>
  </div>}
  {!active&&<button disabled={off} onClick={()=>send('close')}>Close browser</button>}
 </div>
}
