'use strict'
// Dedicated offline practice VM. No navigation to an employer, no identity,
// no persisted browser profile and no inbound port or desktop server.
const {writeFile,rename,readFile}=require('node:fs/promises')
const {randomBytes}=require('node:crypto')
const {pathToFileURL,fileURLToPath}=require('node:url')
const {setTimeout:sleep}=require('node:timers/promises')
const frame=()=>randomBytes(32).toString('hex')
const fail=()=>{throw Error('Closed')}
let browser,seq=0
async function publish(state,extra={}){
  await writeFile('next.json',JSON.stringify({seq:++seq,at:Date.now(),state,...extra}))
  await rename('next.json','practice.json')
}
const site=`<!doctype html><html lang="en"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>Practice application</title><style>
*{box-sizing:border-box}body{background:#e9f2ee;color:#153f38;font:22px Arial,sans-serif;margin:0}
main{width:760px;height:450px;margin:75px auto;border:1px solid #c7dcd4;background:white;border-radius:22px;text-align:center;padding-top:50px}
b{color:#236859;letter-spacing:2px;font-size:16px}
h1{font-size:36px;margin:36px 0 16px}p{line-height:1.45;margin:0 auto;max-width:620px}
button{position:absolute;top:352px;left:260px;width:440px;height:76px;border:none;border-radius:14px;font:700 26px Arial,sans-serif;color:white;background:#086052}
small{position:absolute;top:451px;left:0;width:960px;color:#526c66;font-size:18px}
[hidden]{display:none}
</style><main>
<b>FICTION LABS &nbsp; / &nbsp; PRACTICE ONLY</b>
<h1>Ready to continue?</h1><p>Choose the button in this window to return control to Ascend and finish the practice application.</p>
<form id="practice" hidden><input name="name" required><input name="email" type="email" required></form>
<button type="button">Continue rehearsal</button>
<small>No real application will be sent.</small></main></html>`
async function run(){
  const {default:chrome}=await import('@sparticuz/chromium')
  const {default:puppeteer}=await import('puppeteer-core')
  const entry=pathToFileURL(require.resolve('@sparticuz/chromium'))
  const {inflate}=await import(new URL('lambdafs.js',entry))
  const libs=await inflate(fileURLToPath(new URL('../bin/al2023.tar.br',entry)))
  const args=chrome.args.filter(x=>!x.startsWith('--disable-web-security')&&!x.startsWith('--allow-running-insecure-content'))
  browser=await puppeteer.launch({executablePath:await chrome.executablePath(),headless:'shell',pipe:true,
    args:[...args,'--host-resolver-rules=MAP * ~NOTFOUND'],env:{HOME:'/tmp',PATH:process.env.PATH,FONTCONFIG_PATH:'/tmp/fonts',LD_LIBRARY_PATH:libs+'/lib'}})
  const page=await browser.newPage()
  await page.setViewport({width:960,height:600,deviceScaleFactor:1})
  await page.setBypassServiceWorker(true)
  await page.setOfflineMode(true)
  await page.setRequestInterception(true)
  page.on('request',r=>void r.abort().catch(()=>{}))
  page.on('popup',p=>void p.close().catch(()=>{}))
  await page.setContent(site,{waitUntil:'load'})
  const original=await page.evaluateHandle(()=>document)
  const form=await page.evaluateHandle(()=>{
    const f=document.forms.practice
    const sample=['Alex Example','alex@example.invalid','+1','Example City','Workflow','SQL','Portfolio','Yes']
    for(let i=0;i<sample.length;i++){
      if(i>1){const field=document.createElement('input');field.name='answer'+i;f.appendChild(field)}
      f.elements[i].value=sample[i]
    }
    let accepted=false,receipt=false
    const button=document.querySelector('button')
    const intact=()=>f.isConnected&&f.checkValidity()&&f.elements.length===sample.length&&
      sample.every((v,i)=>f.elements[i].value===v)
    button.addEventListener('click',e=>{
      if(!e.isTrusted||e.target!==button||!intact())return
      accepted=true
      button.disabled=true
    },{once:true})
    f.addEventListener('submit',e=>{
      e.preventDefault()
      if(!accepted||!intact()||receipt)return
      receipt=true
      document.querySelector('main').textContent='Practice complete'
    },{once:true})
    return (op,x,y)=>{
      if(navigator.onLine||location.href!=='about:blank')return false
      if(op==='receipt')return receipt&&document.querySelector('main')?.textContent==='Practice complete'
      if(!intact())return false
      if(op==='resume'&&accepted&&!receipt){f.requestSubmit();return receipt}
      return !accepted&&button.isConnected&&!button.disabled&&document.elementFromPoint(x,y)===button
    }
  })
  const same=async()=>browser.connected&&!page.isClosed()&&page.url()==='about:blank'&&await original.evaluate(doc=>doc===document)
  const check=(op,x=480,y=390)=>form.evaluate((f,...a)=>f(...a),op,x,y)
  if(!await same()||!await check('visible'))fail()
  const image=await page.screenshot({type:'jpeg',quality:84,encoding:'base64'})
  if(image.length>300000)fail()
  let key=frame(),used=null,state='prompt',beat=0
  while(await same()){
    if(!await check(state==='prompt'?'visible':'receipt'))fail()
    if(Date.now()-beat>750){
      await publish(state,state==='prompt'?{frame:key,image,width:960,height:600}:{})
      beat=Date.now()
    }
    const cmd=await readFile('input-'+key+'.json','utf8').catch(()=>null)
    if(cmd&&state==='prompt'){
      const value=JSON.parse(cmd)
      const {frame:id,x,y}=value
      if(id!==key||id===used||Object.keys(value).sort().join()!=='frame,x,y'||
         !Number.isInteger(x)||x<0||x>=960||!Number.isInteger(y)||y<0||y>=600)fail()
      used=key
      key=frame()
      beat=0
      if(!await same()||!await check('visible',x,y))continue
      await page.mouse.click(x,y)
      if(!await same()||!await check('resume'))fail()
      await sleep(350)
      if(!await same()||!await check('receipt'))fail()
      state='complete'
    }
    await sleep(110)
  }
  fail()
}
run().catch(async()=>{await publish('unavailable').catch(()=>{});await browser?.close().catch(()=>{})})
