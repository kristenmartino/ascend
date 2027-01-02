// An applicant operates the retained document. No planner, arbitrary URLs,
// selectors, scripts, key injection, form submission or general desktop.
import {randomUUID} from 'node:crypto'
import {readFile,writeFile,rename,readdir,unlink} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {requireStep as need} from './observe.mjs'

export const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s)
export function commandOK(c){
 if(!c||typeof c!=='object')return false
 const keys=Object.keys(c).sort().join()
 if(['take','close'].includes(c.type))return keys==='type'
 if(!uuid(c.frame))return false
 if(['return','read','up','down'].includes(c.type))return keys==='frame,type'
 return c.type==='point'&&keys==='frame,type,x,y'&&[c.x,c.y].every(n=>Number.isFinite(n)&&n>=0&&n<1)
}

// Run in the top document only. A click can reveal local instructions, never
// launch a test, edit a field, consent, follow a link or advance an application.
export function applicantInput(c){
 if(c.type==='up'||c.type==='down'){
   window.scrollBy({top:Math.round(innerHeight*.68)*(c.type==='up'?-1:1),behavior:'instant'})
   return true
 }
 if(c.type!=='point')return true
 const hit=document.elementFromPoint(c.x*innerWidth,c.y*innerHeight)
 const el=hit?.closest('summary,button,[role=button],[role=tab]')
 if(!el||el.disabled||el.closest('a,[contenteditable],form button:not([type=button]),[aria-disabled=true]')||
    el.querySelector('a,input,select,textarea,iframe'))return false
 const label=(el.innerText||el.getAttribute('aria-label')||'').replace(/\s+/g,' ').trim()
 const disclosure=el.matches('summary,[aria-expanded],[role=tab]')||el.type==='button'
 if(!disclosure||!/^(?:(?:view|show|hide|open|expand|collapse|read) )?(?:(?:assessment|application|more) )?(?:instructions?|details|information|help|overview|more|less|requirements|faq|accessibility|description|accommodations?|all|close)$/i.test(label))return false
 el.click()
 return true
}

export function controller({page,check,until,now=Date.now}){
 let frame,locked=false
 const live=async()=>{need(now()<until,'expired');const status=await check();need(status&&now()<until,'session');return status}
 return async c=>{
   need(commandOK(c)&&!locked,'command')
   locked=true
   try{
    need(c.type==='take'||frame&&frame===c.frame,'stale')
    frame=null
    const stage=await live()
    if(c.type==='return')return {state:'returned',stage}
    const accepted=await page.evaluate(applicantInput,c)
    if(c.type==='point'&&accepted)await wait(200)
    await live()
    const image=await page.screenshot({type:'jpeg',encoding:'base64',quality:83})
    need(image.length<1800000,'size')
    const observed=await live()
    frame=randomUUID()
    return {state:'view',frame,image,accepted,stage:observed}
   }finally{locked=false}
 }
}

// One private management channel, no public VM port or persistent images.
export async function holdPage({page,check,until,handoff,dir='/dev/shm'}){
 const send=async(key,data)=>{
   await writeFile(dir+'/waiting-reply',JSON.stringify(data),{mode:0o600})
   await rename(dir+'/waiting-reply',dir+'/'+key)
 }
 const operate=controller({page,check,until})
 need(await check(),'session')
 await send('paused',handoff)
 let last
 try{
  while(Date.now()<until){
   const paths=(await readdir(dir)).filter(n=>n.startsWith('cmd-')&&uuid(n.slice(4)))
   if(!paths.length){await wait(210);continue}
   for(const name of paths){
    const path=dir+'/'+name
    let c
    try{c=JSON.parse(await readFile(path,'utf8'))}catch{continue}
    await unlink(path)
    if(!commandOK(c))continue
    if(c.type==='close')return
    let result
    try{result=await operate(c)}catch(e){
     if(e.message!=='stale')return
     result={state:'stale'}
    }
    if(last)await unlink(dir+'/'+last).catch(()=>{})
    last='reply-'+name.slice(4)
    await send(last,result)
   }
  }
 }finally{
   await unlink(dir+'/paused').catch(()=>{})
   if(last)await unlink(dir+'/'+last).catch(()=>{})
 }
}
