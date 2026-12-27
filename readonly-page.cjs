'use strict'
// There is no inbound listener. Only verified labels and choices are rendered. Never export site pixels.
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
const cdn='https://job-boards.cdn.greenhouse.io'
const csp="default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; script-src 'unsafe-inline' "+cdn+"; style-src 'unsafe-inline' "+cdn+"; connect-src "+cdn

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
  // Require the original form to stay blank and the loaded document to stay offline.
  async function inspect(){
    if(!browser.connected||page.isClosed()||page.url()!==url||!await original.evaluate(doc=>doc===document))return 'changed'
    const step=await page.evaluate(visibleStep)
    if(['email','login','human'].includes(step))return 'verification'
    if(step!=='monitoring')return 'changed'
    const empty=await page.evaluate(()=>{
      const form=document.querySelector('form#application-form')
      return !navigator.onLine&&document.querySelector('h1')?.innerText.trim()==='Systems Analyst'&&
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
  // Keep the original document open. A second isolated surface displays only
  // matched text, so login UI, third-party widgets and file inputs cannot leak.
  const review=await browser.newPage()
  await review.setOfflineMode(true)
  await review.setRequestInterception(true)
  review.on('request',request=>void request.abort().catch(()=>{}))
  await review.setViewport({width:960,height:600})
  await review.setContent(`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';form-action 'none';base-uri 'none'">
    <style>
    *{box-sizing:border-box}body{margin:0;background:#f2f6f5;color:#122f2c;font:22px/1.26 Arial,sans-serif}
    header{height:108px;background:#133d37;color:white;padding:18px 36px}
    strong{letter-spacing:1.5px;font-size:16px;color:#a4dfc9}
    h1{font-size:30px;margin:5px 0}aside{float:right;margin-top:18px;border:1px solid #81b4a8;padding:8px 16px;border-radius:30px;font-size:18px}
    article{padding:16px 32px;height:492px;display:flex;flex-direction:column;justify-content:space-evenly}
    section{border-bottom:1px solid #cedcd7;display:grid;grid-template-columns:60px 1fr;align-items:start;padding:14px 0}
    section:last-child{border:0}b{color:#17765b;font-size:20px}
    small{display:block;font-size:17px;color:#46665d;margin-top:7px}
    </style><header><aside></aside><strong>EVIO &nbsp; / &nbsp; GREENHOUSE &nbsp; / &nbsp; READ ONLY</strong><h1>Systems Analyst &nbsp; #105</h1></header><article></article></html>`)
  let current=0,frame=fresh(),image
  async function render(data){
    const items=data.questions.slice(current,current+3)
    await page.evaluate(id=>document.getElementById(id)?.scrollIntoView({block:'start'}),items[0].key)
    const fits=await review.evaluate(({items,current})=>{
      document.querySelector('aside').textContent='Questions '+(current+1)+'–'+(current+3)+' of 6'
      const root=document.querySelector('article')
      root.replaceChildren()
      for(const [i,q] of items.entries()){
        const section=document.createElement('section'),num=document.createElement('b'),body=document.createElement('div')
        const note=document.createElement('small')
        num.textContent=String(i+current+1).padStart(2,'0')
        body.textContent=q.label
        note.textContent=q.kind==='dial'?'Reviewed country code   '+q.choices[0]:q.choices.length?'Options   '+q.choices.join('   /   '):q.kind==='city'?'City search':q.kind==='textarea'?'Written response':'Text response'
        body.append(note);section.append(num,body);root.append(section)
      }
      return root.scrollHeight<=root.clientHeight&&root.scrollWidth<=root.clientWidth&&root.lastChild.getBoundingClientRect().bottom<=600
    },{items,current})
    if(!fits)return false
    image=await review.screenshot({encoding:'base64',type:'jpeg',quality:86})
    return image.length<300000
  }
  if(!await render(first))return 'unavailable'
  while(browser.connected&&!page.isClosed()&&!review.isClosed()){
    const command=await readFile('scroll-'+frame+'.json','utf8').catch(e=>{if(e.code!=='ENOENT')throw e})
    if(command){
      if(!['up','down'].includes(command)||command!==(current?'up':'down'))return 'changed'
      current=current?0:3
      frame=fresh()
    }
    const data=await verify()
    if(typeof data==='string')return data
    if(data.raw!==first.raw)return 'changed'
    if(command&&!await render(data))return 'unavailable'
    const last=await inspect()
    if(typeof last==='string')return last
    if(JSON.stringify(last)!==first.raw)return 'changed'
    await pulse('ready',{frame,image,atTop:current===0,atBottom:current===3,width:960,height:600})
    await sleep(1100)
  }
  return 'unavailable'
}
run().catch(()=>'unavailable').then(state=>pulse(state)).finally(()=>browser?.close()).catch(()=>process.exitCode=1)
