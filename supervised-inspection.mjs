import {visibleStep} from './visible-step.mjs'
export {visibleStep}
// One anonymous, blank inspection. No access to approval, documents, answers,
// identity, receipt writes, or the send path. Only anonymous public GETs are allowed.
import {verificationConnection,frameSources,scriptSources} from './verification-browser.mjs'
import {launchBrowser,inspectForm} from './employer-browser.mjs'
import {closeBrowser} from './delivery-budget.mjs'
import {screenPage} from './employer-questions.mjs'
import {boardMatches,reviewedQuestions} from './greenhouse-menus.mjs'
import {submissionHold} from './submission-pause.mjs'
import {receiptSyncHold} from './recovery-policy.mjs'

const cdn='https://job-boards.cdn.greenhouse.io'
const csp="default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; script-src 'unsafe-inline' "+cdn+" "+scriptSources+"; frame-src "+frameSources+"; worker-src 'none'; style-src 'unsafe-inline' "+cdn+"; connect-src "+cdn

export function publicAsset(raw){
  try{
    const u=new URL(raw)
    return raw===cdn+u.pathname&&/^\/[A-Za-z0-9_./-]{1,350}\.(m?js|json|css)$/.test(u.pathname)
  }catch{return false}
}
export function matchingQuestions(view){
  return !!(view?.screen===true&&!view.blocked&&!view.reason&&view.digest===reviewedQuestions&&
    view.questions?.length===6&&view.questions.every(q=>q&&!q.blocked&&!q.personal))
}

async function inspect(page,meta,signal){
  const {url}=meta
  let opened=false,sealed=false,count=0,total=0
  await page.setBypassServiceWorker(true)
  await page.setViewport({width:1280,height:900,isMobile:false,hasTouch:false})
  await page.setCacheEnabled(false)
  await page.setRequestInterception(true)
  const connection=verificationConnection(page,signal)
  async function respond(req){
    if(sealed||signal.aborted||req.method()!=='GET'||
      req.redirectChain().length||req.hasPostData())return req.abort()
    if(opened&&page.url()===url&&connection.accept(req))return req.continue()
    if(req.frame()!==page.mainFrame())return req.abort()
    const path=req.url(),doc=req.isNavigationRequest()
    if(doc?opened||path!==url:!opened||!publicAsset(path)||++count>48)return req.abort()
    if(doc)opened=true
    const r=await fetch(path,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal})
    if(r.status!==200||Number(r.headers.get('content-length'))>8000000)return req.abort()
    const contentType=r.headers.get('content-type')||''
    if(doc?!/^text\/html\b/i.test(contentType):!/^(?:application|text)\/(?:javascript|json|css|x-javascript)\b/i.test(contentType))return req.abort()
    const chunks=[]
    for await(const chunk of r.body){
      total+=chunk.length
      if(total>16000000||sealed||signal.aborted)return req.abort()
      chunks.push(chunk)
    }
    const headers=doc?{'content-security-policy':csp}:{'access-control-allow-origin':new URL(url).origin}
    return req.respond({status:200,contentType,headers,body:Buffer.concat(chunks)})
  }
  page.on('request',req=>{void respond(req).catch(()=>req.abort().catch(()=>{}))})
  const response=await page.goto(url,{waitUntil:'load',timeout:15000})
  if(response?.status()!==200||page.url()!==url)return 'unavailable'
  await page.waitForSelector('#application-form',{timeout:3000}).catch(()=>null)
  await new Promise(resolve=>setTimeout(resolve,850))
  sealed=true
  const loaded=connection.close()
  await page.setOfflineMode(true)
  for(let pass=0;pass<2;pass++){
    if(signal.aborted||page.url()!==url)return 'unavailable'
    // Only classify the blank page. No content, challenge or link leaves it.
    const step=await page.evaluate(visibleStep)
    if(['login','email','human'].includes(step))return step
    if(step!=='monitoring')return 'changed'
    const form=await page.evaluate(inspectForm,meta)
    if(form?.reason==='verification')return 'verification'
    if(form?.reason||form?.letter!==false)return 'changed'
    if(!matchingQuestions(await screenPage(page,meta)))return 'changed'
    const blank=await page.evaluate(()=>{
      const controls=document.querySelectorAll('form#application-form input:not([type=hidden]),form#application-form textarea')
      return !navigator.onLine&&controls.length>0&&[...controls].every(el=>
        ['radio','checkbox'].includes(el.type)?!el.checked:!el.value)
    })
    if(!blank||page.url()!==url)return 'changed'
  }
  return signal.aborted?'unavailable':loaded?'matched':'verification'
}

export async function inspectHeldBoard(input){
  if(!submissionHold||!receiptSyncHold||!input||Object.keys(input).sort().join()!=='company,reqId,title,url'||
     !boardMatches(input.url)||input.company!=='Evio'||input.title!=='Systems Analyst'||input.reqId!=='105')return 'changed'
  const meta={url:input.url,title:input.title,provider:'greenhouse',screened:true,withLetter:false}
  const controller=new AbortController()
  let browser,timer
  async function run(){
    const instance=await launchBrowser()
    if(controller.signal.aborted){await closeBrowser(instance);return 'unavailable'}
    browser=instance
    return inspect(await browser.newPage(),meta,controller.signal)
  }
  try{
    const expiry=new Promise(resolve=>{timer=setTimeout(()=>resolve('unavailable'),30000)})
    return await Promise.race([run(),expiry])
  }catch{return 'unavailable'}
  finally{clearTimeout(timer);controller.abort();await closeBrowser(browser)}
}
