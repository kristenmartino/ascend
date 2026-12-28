// This module runs next to the viewer, in the same Node process as Chromium.
// The held action has no packet parameter or permission-bearing input.
import {automaticForm} from './automatic-form.mjs'
import {randomBytes} from 'node:crypto'
import {readFile,writeFile,rename} from 'node:fs/promises'

const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
// Only an already-authorized sender can supply a current() guard and the
// in-process callback. There is no transition between these capabilities.
export function retainedForm(options){
  const {page,url,original,check,viewer,current}=options
  const keys=Object.keys(options).sort().join()
  if(keys==='current,original,page,url'&&typeof current==='function'){
    let consumed=false,retired=false
    function live(){
      if(retired)return false
      try{if(!page.isClosed()&&current()===true)return true}catch{}
      retired=true
      return false
    }
    return {async use(callback){
      if(consumed||retired)throw Error('Sender unavailable')
      consumed=true
      try{
        if(typeof callback!=='function'||!live()||page.url()!==url||
           !await page.evaluate(([d,f])=>d===document&&f?.isConnected===true&&
            f===document.querySelector('form#application-form')&&
            document.querySelectorAll('form#application-form').length===1,original)||
           !live()||page.url()!==url)throw Error('Form changed')
        return await callback({page,original,current:live})
      }finally{retired=true}
    },retire(){retired=true}}
  }
  if(keys!=='check,original,page,url,viewer'||typeof check!=='function'||typeof viewer!=='function')
    throw Error('Invalid browser binding')
  const documentId=randomBytes(32).toString('hex')
  let busy=false,retired=false
  async function held(){
    if(retired||busy)return null
    busy=true
    let form
    try{
      const lease=viewer()
      const active=()=>!retired&&lease===viewer()&&lease()===true&&!page.isClosed()&&page.url()===url
      const intact=async()=>active()&&await original.evaluate(([d,f])=>
        d===document&&f?.isConnected===true&&f===d.querySelector('form#application-form')&&
        d.querySelectorAll('form#application-form').length===1)&&
        await check()===false&&active()
      if(!await intact())return null
      let blocked=false
      form=await automaticForm(page,url,{beforeFill:async()=>{
        if(await intact())blocked=true
        return false
      }},active,original)
      // Only a deliberate denial at the actual beforeFill boundary counts.
      try{await form.start();return null}
      catch{if(!blocked||!await intact())return null}
      return documentId
    }catch{return null}
    finally{
      await form?.dispose().catch(()=>{})
      busy=false
    }
  }
  return {held,retire(){retired=true}}
}

// Commands are private Sandbox management files. Nothing sent to the public
// viewer port can start a check or choose the document.
export function probeChannel(retained){
  let seen
  return async()=>{
    const bytes=await readFile('sender-check.json').catch(()=>null)
    if(!bytes||bytes.length>160)return
    let command
    try{command=JSON.parse(bytes)}catch{return}
    const {nonce,at}=command||{}
    if(!hex(nonce)||nonce===seen||Object.keys(command).sort().join()!=='at,nonce'||
       !Number.isSafeInteger(at)||Math.abs(Date.now()-at)>5000)return
    seen=nonce
    const documentId=await retained.held()
    const result={nonce,at:Date.now(),documentId}
    await writeFile('sender-result.tmp',JSON.stringify(result),{mode:0o600})
    await rename('sender-result.tmp','sender-result.json')
  }
}
