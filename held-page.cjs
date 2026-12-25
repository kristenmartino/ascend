'use strict'
// There is no inbound listener. The only output is a fixed state and heartbeat.
const {writeFile,rename}=require('node:fs/promises')
const {pathToFileURL,fileURLToPath}=require('node:url')
const {createHash}=require('node:crypto')
const {setTimeout:sleep}=require('node:timers/promises')
const {url,board}=require('./target.json')
let seq=0,browser
async function pulse(state){
  await writeFile('pending.json',JSON.stringify({seq:++seq,at:Date.now(),state}))
  await rename('pending.json','status.json')
}
function visibleStep(){
  const visible=el=>{
    if(!el||el.closest('[hidden],[inert],[aria-hidden="true"]')||
      !el.checkVisibility({visibilityProperty:true,opacityProperty:true}))return false
    const box=el.getBoundingClientRect()
    return box.width>=8&&box.height>=8
  }
  const nodes=s=>Array.from(document.querySelectorAll(s)).filter(visible)
  const text=el=>(el.innerText||'').replace(/\s+/g,' ').trim()
  const human=/verify (?:that )?you(?: are|.re) (?:a )?human|prove you(?: are|.re) human|complete (?:this |the )?(?:captcha|security check)|confirm you are not a robot/i
  const email=/verify (?:your )?email|check your (?:email|inbox)|(?:enter|type) (?:the |your )?(?:verification |security )?code|code (?:we )?(?:sent|emailed)/i
  const login=/sign in (?:with|to)|log in (?:with|to)|sign in to your account|account sign.in/i
  const sections=nodes('dialog[open],[role=dialog],[role=alertdialog],[role=alert],form')
  if(nodes('input[type=password]').length)return 'login'
  for(const node of sections){
    const words=text(node)
    const code=Array.from(node.querySelectorAll('input[autocomplete="one-time-code"],input[inputmode=numeric],input[type=text],input:not([type])'))
      .some(el=>visible(el)&&!el.disabled&&!el.readOnly)
    if(code&&login.test(words)&&email.test(words))return 'login'
    if(code&&email.test(words)&&
       (!node.matches('#application-form')||node.querySelector('input[autocomplete=one-time-code]')))return 'email'
    if(human.test(words)&&node.matches('dialog,[role=dialog],[role=alertdialog],[role=alert]')&&
      Array.from(node.querySelectorAll('button:not(:disabled),input[type=checkbox],iframe')).some(visible))return 'human'
  }
  for(const frame of nodes('iframe[title]')){
    const rect=frame.getBoundingClientRect()
    if(rect.width>120&&rect.height>90&&/recaptcha challenge|hcaptcha challenge|verification challenge|security challenge/i.test(frame.title))return 'human'
  }
  if(nodes('form :invalid[aria-invalid=true],form [aria-invalid=true]').length)return 'validation'
  return 'monitoring'
}
const cdn='https://job-boards.cdn.greenhouse.io'
const csp="default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; script-src 'unsafe-inline' "+cdn+"; style-src 'unsafe-inline' "+cdn+"; connect-src "+cdn

function publicAsset(raw){
  try{
    const u=new URL(raw)
    return raw===cdn+u.pathname&&/^\/[A-Za-z0-9_./-]{1,350}\.(m?js|json|css)$/.test(u.pathname)
  }catch{return false}
}
async function run(){
  if(createHash('sha256').update(url).digest('hex')!==board||new URL(url).origin!=='https://job-boards.greenhouse.io')return 'changed'
  const {default:chrome}=await import('@sparticuz/chromium')
  const {default:puppeteer}=await import('puppeteer-core')
  const entry=pathToFileURL(require.resolve('@sparticuz/chromium'))
  const {inflate}=await import(new URL('lambdafs.js',entry))
  const libs=await inflate(fileURLToPath(new URL('../bin/al2023.tar.br',entry)))
  const args=chrome.args.filter(x=>!x.startsWith('--disable-web-security')&&!x.startsWith('--allow-running-insecure-content'))
  browser=await puppeteer.launch({executablePath:await chrome.executablePath(),headless:'shell',pipe:true,
    args:[...args,'--host-resolver-rules=MAP * ~NOTFOUND'],env:{HOME:'/tmp',PATH:process.env.PATH,FONTCONFIG_PATH:'/tmp/fonts',LD_LIBRARY_PATH:libs+'/lib'}})
  const page=await browser.newPage()
  const signal=AbortSignal.timeout(24000)
  let opened=false,sealed=false,count=0,total=0
  await page.setBypassServiceWorker(true)
  await page.setViewport({width:1280,height:900,isMobile:false,hasTouch:false})
  await page.setRequestInterception(true)
  async function respond(req){
    if(sealed||signal.aborted||req.method()!=='GET'||req.frame()!==page.mainFrame()||
      req.redirectChain().length||req.hasPostData())return req.abort()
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
  await page.setOfflineMode(true)
  const original=await page.evaluateHandle(()=>document)
  while(browser.connected&&!page.isClosed()&&page.url()===url){
    if(!await original.evaluate(doc=>doc===document))return 'changed'
    const step=await page.evaluate(visibleStep)
    if(['login','email','human'].includes(step))return 'verification'
    if(step!=='monitoring')return 'changed'
    const blank=await page.evaluate(()=>{
      const form=document.querySelector('form#application-form')
      const title=document.querySelector('h1')?.innerText.trim()
      return !navigator.onLine&&title==='Systems Analyst'&&!!form?.querySelector('button[type=submit]')&&
        ['first_name','last_name','email','phone','resume','country','candidate-location'].every(id=>form.querySelector('#'+id))&&
        !form.querySelector('#cover_letter')&&
        [...form.querySelectorAll('input:not([type=hidden]),textarea')].every(el=>
          ['radio','checkbox'].includes(el.type)?!el.checked:!el.value)
    })
    if(!blank||page.url()!==url||!await original.evaluate(doc=>doc===document))return 'changed'
    await pulse('ready')
    await sleep(900)
  }
  return 'unavailable'
}
run().catch(()=>'unavailable').then(pulse).finally(()=>browser?.close()).catch(()=>process.exitCode=1)
