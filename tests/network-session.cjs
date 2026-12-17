// Run against a production-mode fixture build. All requests are intercepted.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const origin='https://network-test.invalid'
const lock='[aria-label="Lock workspace"]',refresh='[aria-label="Refresh workspace"]'
;(async()=>{
 const browser=await require('puppeteer-core').launch({executablePath:process.env.ASCEND_TEST_CHROME,headless:'shell',pipe:true,args:['--disable-gpu','--single-process','--no-zygote']})
 const page=await browser.newPage()
 const errors=[],log=[]
 let mode='ok',pending,renewals=0,short=false
 page.setDefaultTimeout(4000)
 page.on('pageerror',e=>errors.push(e.message))
 await page.setRequestInterception(true)
 await page.setOfflineMode(true)
 page.on('request',async req=>{
   const url=new URL(req.url()),route=url.pathname
   const reply=(data,status=200)=>req.respond({status,contentType:'application/json',body:JSON.stringify(data)})
   try{
     if(url.origin!==origin)throw Error('Unexpected origin')
     if(route==='/')return await req.respond({contentType:'text/html',body:fs.readFileSync('.next/server/pages/index.html')})
     if(route.startsWith('/_next/static/')&&!route.includes('..')){
       const file=path.join('.next',route.slice(7))
       return await req.respond({contentType:file.endsWith('.css')?'text/css':file.endsWith('.js')?'application/javascript':'application/octet-stream',body:fs.readFileSync(file)})
     }
     if(route==='/favicon.ico')return await req.respond({status:204})
     assert.equal(req.headers().apikey,'fixture-only')
     const token=req.headers().authorization?.split(' ')[1],id=token?.split('-')[0]
     log.push([route,id])
     if(route==='/auth/v1/token'){
       const body=JSON.parse(req.postData()),renew=!!body.refresh_token
       const who=renew&&mode==='mismatch'?'other':renew?body.refresh_token.split('-')[0]:body.email.split('@')[0]
       if(renew)renewals++
       if(renew&&mode==='expired')return await reply({},400)
       return await reply({user:{id:who,email:who+'@example.invalid'},access_token:who+'-fictional',refresh_token:who+'-refresh',expires_at:short&&!renew?1:Math.floor(Date.now()/1000)+3600})
     }
     if(route==='/auth/v1/logout')return await reply({})
     assert.equal(req.method(),'GET')
     assert.ok(['alpha','beta','outsider'].includes(id))
     if(route==='/rest/v1/pipeline'){
       if(mode==='transient')return await reply({},503)
       if(mode==='unauthorized')return await reply({},401)
       if(mode==='forbidden')return await reply({},403)
       return await reply(mode==='revoked'||id==='outsider'?[]:[{revision:1,data:{jobs:[]}}])
     }
     if(route==='/rest/v1/career_records'){
       assert.equal(url.searchParams.get('owner_id'),'eq.'+id)
       if(mode==='private-denial')return await reply({},403)
       if(mode==='late')await new Promise(resolve=>pending=resolve)
       return await reply([{owner_id:id,record_key:'p:contact',revision:1,payload:JSON.stringify({name:'Private-'+id,company:'Fictional',title:'Analyst'})}])
     }
     throw Error('Unexpected request '+route)
   }catch(e){errors.push(e.message);await req.abort().catch(()=>{})}
 })
 const visible=t=>page.waitForFunction(t=>document.body.innerText.includes(t),{},t)
 const login=async id=>{
   await page.waitForSelector('input[name=email]')
   await page.type('input[name=email]',id+'@example.invalid')
   await page.type('input[name=password]','fictional')
   await page.click('button[type=submit]')
 }
 const clean=async marker=>assert.equal(await page.evaluate(marker=>[document.body.innerText,...Array.from(document.querySelectorAll('input,textarea'),i=>i.value),JSON.stringify(localStorage),JSON.stringify(sessionStorage)].some(t=>t.includes(marker)),marker),false)
 try{
   await page.goto(origin+'/#network')
   short=true;await login('alpha');await visible('Private-alpha');assert.equal(renewals,1);short=false
   await page.type('[aria-label="Search network"]','Private-alpha')
   mode='transient';await page.click(refresh);await visible('Could not access the workspace')
   assert.equal(await page.$eval('[aria-label="Search network"]',x=>x.value),'Private-alpha')
   mode='ok';await page.click(lock);await page.waitForSelector('input[name=email]');await clean('Private-alpha')
   mode='late';await login('alpha');await page.waitForSelector(lock)
   for(let i=0;i<100&&!pending;i++)await new Promise(r=>setTimeout(r,25))
   assert.ok(pending);await page.click(lock);mode='ok';await login('beta');await visible('Private-beta')
   pending();await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
   await clean('Private-alpha');await visible('Private-beta')
   console.log('PASS renewal, transient error, lock, account switch and late private response')
   for(const denial of ['revoked','forbidden','unauthorized','expired','mismatch']){
     mode=denial
     if(['expired','mismatch'].includes(denial))await page.evaluate(()=>{window.originalNow=Date.now;Date.now=()=>window.originalNow()+7200000})
     await page.click(refresh);await page.waitForSelector('input[name=email]');await clean('Private-beta')
     if(['expired','mismatch'].includes(denial))await page.evaluate(()=>{Date.now=window.originalNow})
     mode='ok';await login('beta');await visible('Private-beta')
   }
   assert.equal(renewals,3)
   await page.click(lock);mode='private-denial'
   const denied=page.waitForResponse(r=>r.url().includes('/career_records')&&r.status()===403)
   await login('beta');await denied
   await page.waitForSelector('input[name=email]');await clean('Private-beta')
   mode='ok';await login('outsider');await visible('does not have workspace access')
   assert.ok(!log.some(([r,id])=>id==='outsider'&&r.endsWith('career_records')))
   await page.reload();await page.waitForSelector('input[name=email]');await clean('Private-beta')
   assert.deepEqual(errors,[])
   console.log('PASS renewal identity mismatch, private read denial, revoked membership, forbidden access, outsider, reload, no unexpected requests')
 }catch(e){console.error(errors,log.slice(-6),await page.evaluate(()=>document.body.innerText.slice(0,180)));throw e}
 finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
