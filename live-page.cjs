'use strict'
// There is no inbound listener. Show only the verified public posting. There is no input or submission command.
const {writeFile,rename,readFile}=require('node:fs/promises')
const {pathToFileURL,fileURLToPath}=require('node:url')
const {createHash,randomBytes}=require('node:crypto')
const {setTimeout:sleep}=require('node:timers/promises')
const {url,board,digest}=require('./target.json')
let browser,seq=0
const fresh=()=>randomBytes(32).toString('hex')
async function pulse(state,extra={}){
  await writeFile('pending.json',JSON.stringify({seq:++seq,at:Date.now(),state,...extra}))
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
// A new, anonymous browser may load the employer's ordinary verification UI.
// No provider API, script injection, user input, or inspection of frame content.
// Nothing here can authorize an upload or turn a resource load into a receipt.
const origins=new Set(['https://www.google.com','https://www.recaptcha.net'])
const staticHost='https://www.gstatic.com'
const frameSources=[...origins].map(origin=>origin+'/recaptcha/').join(' ')
const scriptSources=frameSources+' '+staticHost+'/recaptcha/'
function resourceClass(req,main){
  try{
    if(req.method()!=='GET'||req.hasPostData()||req.redirectChain().length)return null
    const raw=req.url(),u=new URL(raw),type=req.resourceType()
    if(raw!==u.href||!raw.startsWith(u.origin+'/recaptcha/')||u.username||u.password||u.hash||
       !/^\/recaptcha\/[a-zA-Z0-9_./-]{1,220}$/.test(u.pathname))return null
    if(req.isNavigationRequest()){
      if(main||type!=='document'||!origins.has(u.origin))return null
      return /^\/recaptcha\/enterprise\/(anchor|bframe)$/.test(u.pathname)?'frame':null
    }
    if(origins.has(u.origin)&&main&&type==='script'&&u.pathname==='/recaptcha/enterprise.js')
      return 'script'
    if(u.origin===staticHost&&u.pathname.startsWith('/recaptcha/releases/')){
      if(type==='script'&&u.pathname.endsWith('.js'))return 'script'
      if(!main&&type==='stylesheet'&&u.pathname.endsWith('.css'))return 'style'
    }
  }catch{}
  return null
}

// Requests stay inside the browser. Only a bounded load outcome is recorded.
function verificationConnection(page,signal){
  let closed=false,failed=false,requests=0
  const pending=new Set()
  function done(req){
    if(!pending.delete(req))return
    const response=req.response()
    if(response?.status()!==200||response.fromCache()||response.fromServiceWorker())failed=true
  }
  function fail(req){if(pending.delete(req))failed=true}
  page.on('requestfinished',done)
  page.on('requestfailed',fail)
  return {
    accept(req){
      if(signal.aborted||closed||page.isClosed()||!resourceClass(req,req.frame()===page.mainFrame()))return false
      if(++requests>24){failed=true;return false}
      pending.add(req)
      return true
    },
    close(){
      closed=true
      page.off('requestfinished',done)
      page.off('requestfailed',fail)
      return !signal.aborted&&!failed&&!pending.size
    }
  }
}

const cdn='https://job-boards.cdn.greenhouse.io'
const csp="default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; script-src 'unsafe-inline' "+cdn+" "+scriptSources+"; frame-src "+frameSources+"; worker-src 'none'; style-src 'unsafe-inline' "+cdn+"; connect-src "+cdn

function publicAsset(raw){
  try{
    const u=new URL(raw)
    return raw===cdn+u.pathname&&/^\/[A-Za-z0-9_./-]{1,350}\.(m?js|json|css)$/.test(u.pathname)
  }catch{return false}
}
// Read-only subset of employer-questions.mjs. The reviewed digest includes machine bindings.
function questionControls(){
  const form=document.querySelector('form#application-form')
  if(!form)return {reason:'changed'}

  const clean=s=>String(s||'').replace(/\s+/g,' ').replace(/[✱*]\s*$/,'').trim()
  const visible=e=>!!e?.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'
  // Wrapping labels include every select option in innerText.
  const captionOf=node=>{
    if(!node)return ''
    if(!node.querySelector('input,select,textarea,button'))return node.innerText||''
    const copy=node.cloneNode(true)
    copy.querySelectorAll('input,select,textarea,button,script,style,[hidden]').forEach(child=>child.remove())
    return copy.textContent.trim()
  }
  const accessible=node=>node?.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>captionOf(document.getElementById(id))).join(' ').trim()||node?.getAttribute('aria-label')
  const direct=node=>captionOf(node.labels?.[0])||accessible(node)||''

  const radioPrompt=node=>captionOf(node.closest('fieldset')?.querySelector(':scope > legend'))||
    accessible(node.closest('[role=radiogroup]'))
  const fields=[],groups=new Set()
  // Only the digest leaves the server with these machine identities.
  const bindings=[form.action,form.method,form.enctype]
  const basics=['first_name','last_name','email','phone','resume','cover_letter']
  const controls=[...form.elements]
  for(const el of controls){
    const radio=el.type==='radio'
    const name=radio?el.name:el.id||el.name
    if(el.matches(':disabled')||el.type==='hidden'||basics.includes(el.id)||!['INPUT','SELECT','TEXTAREA'].includes(el.tagName))continue


    const fieldset=el.closest('fieldset')
    const years=el.type==='checkbox'&&/^question_\d+\[\]$/.test(name?el.name:'')&&fieldset?.id===el.name&&
      /^how many years\b/i.test(fieldset.querySelector('legend')?.innerText||'')
    const caption=radio?radioPrompt(el):years?fieldset.querySelector('legend').innerText:direct(el)||el.placeholder
    const label=clean(caption)
    if(!years&&!el.closest('[role=radiogroup][aria-required=true]')&&!el.required&&el.getAttribute('aria-required')!=='true'&&!/[✱*]\s*$/.test(caption||'')&&!el.closest('.required-field'))continue
    if(!name&&el.getAttribute('aria-hidden')==='true'&&el.parentElement?.querySelector('input[role=combobox][id]'))continue
    if(!visible(el)&&el.type!=='file'&&el.type!=='radio'&&el.type!=='checkbox'&&!el.required)continue
    let kind=el.type,choices=[],members=[el],options=[],ambiguous=false
    if(years){
      if(groups.has(el.name))continue
      groups.add(el.name)
      kind='range'
      members=controls.filter(n=>n.type==='checkbox'&&n.name===el.name&&n.closest('fieldset')===fieldset&&!n.disabled)
      choices=members.map(n=>clean(n.labels?.[0]?.innerText))
      if(members.length<2||choices.some(c=>!/^\d+(?:\s*[-–]\s*\d+|\+)?\s*(?:yrs?|years?)\b/i.test(c)))kind='checkbox'
    }else if(radio){
      if(groups.has(el.name))continue
      groups.add(el.name)
      members=controls.filter(n=>n.type==='radio'&&n.name===el.name&&!n.matches(':disabled'))
      choices=members.map(n=>clean(direct(n)))
      ambiguous=members.length<2||choices.includes(label)||members.some(n=>clean(radioPrompt(n))!==label||!n.value)
      options=members
    }else if(el.type==='select-one'){
      options=[...el.options].filter(o=>!o.matches(':disabled')&&!o.hidden&&!o.closest('optgroup[hidden]')&&o.value)
      choices=options.map(o=>clean(o.label))
      ambiguous=!options.length
    }else if(el.getAttribute('role')==='combobox'){
      kind=el.id==='country'?'dial':el.id==='candidate-location'?'city':'combo'
    }
    const key=years?el.name:(name||'unidentified-'+fields.length)
    if(options.length!==new Set(options.map(o=>o.value)).size||choices.some(x=>!x||x.length>400)||
      choices.length!==new Set(choices.map(x=>x.toLowerCase())).size||choices.length>110)ambiguous=true
    bindings.push([members.map(n=>[n.name,n.id,n.type,n.required,n.getAttribute('aria-required'),n.min,n.max,n.step,n.pattern,n.minLength,n.maxLength,
      years||radio?n.value:null]),options.map(o=>o.value)])
    const blocked=ambiguous||!label||!name||el.readOnly||label.length>700||!['text','number','url','email','tel','textarea','radio','range','combo','city','dial','select-one'].includes(kind)
    fields.push({key,kind,label:kind==='dial'?'Phone country code':label.slice(0,700)||'Additional field',choices,blocked,limit:el.maxLength>0?el.maxLength:2500})

  }
  if(fields.length>40)return {reason:'questions'}
  for(const q of fields){
    if(q.kind==='dial')q.choices=['United States +1']
    if(fields.some(other=>other!==q&&other.key===q.key))q.blocked=true
  }
  return {fields,bindings}
}

function comboState(id,action){
  const el=document.getElementById(id)
  if(!el||el.form!==document.querySelector('form#application-form')||el.getAttribute('role')!=='combobox'||el.disabled||el.readOnly)return null
  if(action==='focus'){
    el.scrollIntoView({block:'center'})
    el.focus()
    return document.activeElement===el
  }
  if(action==='blur'){el.blur();return true}
  const box=document.getElementById(el.getAttribute('aria-controls'))
  const rows=box?[...box.querySelectorAll('[role=option]')].filter(o=>o.getClientRects().length&&o.getAttribute('aria-disabled')!=='true'):[]
  return rows.map(o=>o.innerText.replace(/\s+/g,' ').trim())
}

async function run(){
  if(createHash('sha256').update(url).digest('hex')!==board||new URL(url).origin!=='https://job-boards.greenhouse.io')return 'changed'
  const {default:chrome}=await import('@sparticuz/chromium')
  const {default:puppeteer}=await import('puppeteer-core')
  const entry=pathToFileURL(require.resolve('@sparticuz/chromium'))
  const {inflate}=await import(new URL('lambdafs.js',entry))
  const libs=await inflate(fileURLToPath(new URL('../bin/al2023.tar.br',entry)))
  const args=chrome.args.filter(x=>!x.startsWith('--disable-site-isolation')&&!x.startsWith('--disable-features=')&&!x.startsWith('--disable-web-security')&&!x.startsWith('--allow-running-insecure-content'))
  browser=await puppeteer.launch({executablePath:await chrome.executablePath(),headless:'shell',pipe:true,
    args:[...args,'--disable-background-networking','--disable-quic','--disable-sync','--disable-dev-shm-usage','--site-per-process'],env:{HOME:'/tmp',PATH:process.env.PATH,FONTCONFIG_PATH:'/tmp/fonts',LD_LIBRARY_PATH:libs+'/lib'}})
  const page=await browser.newPage()
  const signal=AbortSignal.timeout(30000)
  let opened=false,sealed=false,count=0,total=0
  await page.setBypassServiceWorker(true)
  await page.setViewport({width:960,height:600,isMobile:false,hasTouch:false})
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

  const loaded=connection.close()
  sealed=true
  // Keep the exact page and browser alive. Block further traffic after load.
  const original=await page.evaluateHandle(()=>[document,document.querySelector('form#application-form')])
  async function inspect(){
    if(!browser.connected||page.isClosed()||page.url()!==url||!await original.evaluate(([doc,form])=>doc===document&&form===document.querySelector('form#application-form')))return 'changed'
    const step=await page.evaluate(visibleStep)
    if(['email','login','human'].includes(step))return step
    if(step!=='monitoring')return 'changed'
    const empty=await page.evaluate(()=>{
      const form=document.querySelector('form#application-form')
      return document.querySelector('h1')?.innerText.trim()==='Systems Analyst'&&
        document.querySelectorAll('form#application-form').length===1&&
        !!form?.querySelector('button[type=submit]')&&!form.querySelector('#cover_letter')&&
        ['first_name','last_name','email','phone','resume','country','candidate-location'].every(id=>form.querySelector('#'+id))&&
        [...form.querySelectorAll('input:not([type=hidden]),textarea,select')].every(el=>
          ['radio','checkbox'].includes(el.type)?!el.checked:!el.value)
    })
    if(!empty)return 'changed'
    const scan=await page.evaluate(questionControls)
    if(scan.fields?.length!==6||scan.fields.some(f=>f.blocked)||scan.fields.map(f=>f.kind).join()!=='dial,city,textarea,textarea,text,combo')return 'changed'
    return scan
  }
  async function verify(){
    const scan=await inspect()
    if(typeof scan==='string')return scan
    const raw=JSON.stringify(scan)
    const q=scan.fields[5]
    const state=action=>page.evaluate(comboState,q.key,action)
    // Only read options on the sealed page, without selecting or typing.
    if(!await state('focus'))return 'changed'
    try{
      if(!await page.evaluate(id=>document.activeElement?.id===id,q.key))return 'changed'
      await page.keyboard.press('ArrowDown')
      for(let i=0;i<10;i++){
        q.choices=await state('options')
        if(q.choices?.length)break
        await sleep(75)
      }
    }finally{
      if(await page.evaluate(id=>document.activeElement?.id===id,q.key))await page.keyboard.press('Escape')
      await state('blur')
    }
    const questions=scan.fields.map(f=>({...f,personal:false}))
    const computed=createHash('sha256').update(JSON.stringify(['greenhouse',url,'Systems Analyst',questions,scan.bindings])).digest('hex')
    if(computed!==digest)return 'changed'
    const again=await inspect()
    if(typeof again==='string')return again
    if(raw!==JSON.stringify(again))return 'changed'
    return {questions,raw}
  }
  const first=await verify()
  if(typeof first==='string')return first
  if(!loaded)return 'verification'
  // Keep third-party surfaces, dialogs and alerts out of the viewport. This
  // does not affect the top-level visibleStep checks or operate any widget.
  await page.addStyleTag({content:'iframe,dialog,[role=dialog],[role=alertdialog],[role=alert],input[type=password],input[autocomplete=one-time-code]{clip-path:inset(100%)!important}html{scroll-behavior:auto!important}'})
  await sleep(600)
  await page.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}))
  const position=()=>page.evaluate(()=>[window.scrollY,document.scrollingElement.scrollHeight-window.innerHeight])
  await sleep(500)
  let frame=fresh(),y=0,unstable=0
  while(browser.connected&&!page.isClosed()){
    const check=await inspect()
    if(typeof check==='string')return check
    if(JSON.stringify(check)!==first.raw)return 'changed'
    const [old,max]=await position()
    if(old!==y||!Number.isFinite(max)||max<0)return 'changed'
    const command=await readFile('scroll-'+frame+'.json','utf8').catch(e=>{if(e.code!=='ENOENT')throw e})
    if(command!==undefined){
      if(!['up','down'].includes(command))return 'changed'
      y=Math.min(max,Math.max(0,y+(command==='up'?-480:480)))
      if(y===old)return 'changed'
      await page.evaluate(offset=>window.scrollTo(0,offset),y)
      frame=fresh()
    }
    const image=await page.screenshot({encoding:'base64',type:'jpeg',quality:77})
    if(image.length>300000)return 'unavailable'
    const last=await inspect()
    if(typeof last==='string')return last
    const [current,end]=await position()
    if(current!==y||JSON.stringify(last)!==first.raw)return 'changed'
    if(end!==max){if(++unstable>2)return 'changed';await sleep(250);continue}
    unstable=0
    await pulse('ready',{frame,image,atTop:y===0,atBottom:y===max,width:960,height:600})
    await sleep(1000)
  }
  return 'unavailable'
}
run().catch(()=>'unavailable').then(state=>pulse(state)).finally(()=>browser?.close()).catch(()=>process.exitCode=1)
