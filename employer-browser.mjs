import {leverPreview} from './lever-preview.mjs'
import {screenPage,fillScreen,questionControls,checkDropdowns} from './employer-questions.mjs'
import {visitForm} from './form-browser.mjs'
import {makePdf,filename} from './application-pdf.mjs'
import {loadPosting} from './read-posting.mjs'
import {fitsJob} from './posting.mjs'
import path from 'node:path'

// No persistent profile, employer login, or browser reuse between applications.
export async function launchBrowser(){
  const {default:puppeteer}=await import('puppeteer-core')
  if(process.platform!=='linux'){
    if(process.env.VERCEL)throw Error('Unsupported host')
    return puppeteer.launch({channel:'chrome',headless:true,timeout:12000})
  }
  const {default:chromium}=await import('@sparticuz/chromium')
  chromium.setGraphicsMode=false
  const executablePath=await chromium.executablePath(path.join(process.cwd(),'node_modules/@sparticuz/chromium/bin'))
  const env=Object.fromEntries(['PATH','HOME','LANG','TMPDIR','LD_LIBRARY_PATH','FONTCONFIG_PATH'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  return puppeteer.launch({executablePath,env,headless:'shell',timeout:12000,
    args:chromium.args.filter(x=>!x.startsWith('--disable-web-security')&&!x.startsWith('--allow-running-insecure-content'))})
}

// Runs in the employer tab. The inspection pass receives no applicant data.
// Recheck the destination and form before filling and again before clicking.
export function inspectForm(meta,values=null,verify=false){
  const norm=s=>String(s||'').toLowerCase().replace(/\bsr\.?\b/g,'senior').replace(/[^a-z0-9]+/g,' ').trim()
  const clean=u=>{const x=new URL(u,location.href);return x.origin+x.pathname.replace(/\/$/,'')}
  const visible=el=>!!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'
  const pageText=document.body?.innerText||''
  if(/you(?: have|.ve)? already (?:applied|submitted)/i.test(pageText))return {reason:'prior'}
  if(/application (?:is )?closed|no longer accepting applications|job (?:has been |is )(?:closed|expired|filled)/i.test(pageText))return {reason:'closed'}
  if(/(?:sign in|log in|login|create an account) to (?:apply|continue (?:your |the )?application)/i.test(pageText)||visible(document.querySelector('input[type=password]')))return {reason:'login'}
  if(/verify (?:that )?(?:you are|you['’]re) human|complete the captcha|security verification/i.test(pageText))return {reason:'verification'}
  if(clean(location.href)!==clean(meta.url))return {reason:'changed'}
  const brook=meta.provider==='brooksource',lever=meta.provider==='lever'
  const form=document.querySelector(brook?'form#gform_8':'form#application-form')
  if(!form||!visible(form)||clean(form.action||location.href)!==clean(meta.url))return {reason:'changed'}
  if(brook){
    if(!document.body.innerText.includes(meta.number)||![...document.querySelectorAll('h3')].some(h=>norm(h.innerText)===norm(meta.title))||form.method!=='post')return {reason:'changed'}
  }else{
    const heading=document.querySelector(lever?'h2':'h1')
    if(!heading||norm(heading.innerText)!==norm(meta.title))return {reason:'changed',liveTitle:heading?.innerText?.trim().slice(0,300)}
  }
  const text=form.innerText
  if(/already (?:applied|submitted)/i.test(text))return {reason:'prior'}
  if(/no longer accepting/i.test(text))return {reason:'closed'}
  if(/by (?:clicking|applying|submitting).{0,100}(?:agree|accept|consent|authorize)/i.test(pageText.replace(/\s+/g,' ')))return {reason:'consent'}
  if([...form.querySelectorAll('iframe[title*="challenge" i],iframe[title*="captcha" i]')].some(el=>visible(el)&&el.clientHeight>64))return {reason:'verification'}
  const fields=brook?{first:'#input_8_1_3',last:'#input_8_1_6',email:'#input_8_2',phone:'#input_8_3'}:
    lever?{name:'input[name="name"]',email:'input[name="email"]',phone:'input[name="phone"]'}:
    {first:'#first_name',last:'#last_name',email:'#email',phone:'#phone'}
  const resume=form.querySelector(brook?'#input_8_5':lever?'input[type="file"][name="resume"]':'input#resume')
  const cover=!brook&&!lever?form.querySelector('input#cover_letter[type=file]'):null
  const submit=form.querySelector(brook?'#gform_submit_button_8':lever?'#btn-submit':'button[type="submit"]')
  // Native inputs render their value. Never treat a text field or an
  // override of the reviewed form action as a submit control.
  if(!submit||!visible(submit)||submit.form!==form||submit.hasAttribute('formaction'))return {reason:'changed'}
  const native=submit instanceof HTMLInputElement
  if(native&&(!lever||submit.type!=='submit'||form.method!=='post'||form.action!==meta.url||
    form.noValidate||form.target||['formmethod','formtarget','formenctype','formnovalidate'].some(a=>submit.hasAttribute(a))))return {reason:'changed'}
  const caption=native?submit.value:submit.innerText
  if(!/^submit (your )?application$/i.test(caption.trim()))return {reason:'changed'}
  if(!resume||resume.type!=='file'||resume.disabled||resume.form!==form)return {reason:'changed'}
  if(brook&&form.querySelector('#input_8_4')?.value!=='Yes')return {reason:'questions'}
  const known=new Set([resume,cover,brook&&form.querySelector('#input_8_4')])
  for(const [key,selector] of Object.entries(fields)){
    const input=form.querySelector(selector)
    if(key==='phone'&&!input&&!brook)continue
    if(!input||!visible(input)||input.disabled||input.readOnly||!['tel','email','text'].includes(input.type)||input.form!==form)return {reason:'changed'}
    known.add(input)
  }
  if(!meta.screened&&[...form.elements].some(el=>!known.has(el)&&!el.disabled&&el.type!=='hidden'&&
    (el.required||el.getAttribute('aria-required')==='true'||(visible(el)&&[...(el.labels||[])].some(x=>/\*\s*$/.test(x.innerText))))))return {reason:'questions'}
  if([...form.querySelectorAll('input[type=checkbox]:checked,input[type=radio]:checked')].some(el=>visible(el)&&
    !(meta.screened&&['radio','checkbox'].includes(el.type)&&meta.radioNames?.includes(el.name))))return {reason:'questions'}
  if(cover?.required&&!meta.withLetter)return {reason:'letter'}
  const letter=!!(meta.withLetter&&cover&&!cover.disabled)
  if(!values)return {letter}
  const contact=[]
  const labels={first:'First name',last:'Last name',name:'Full name',email:'Email',phone:'Phone'}
  for(const [key,selector] of Object.entries(fields)){
    const input=form.querySelector(selector)
    if(!input)continue
    const value=values[key]
    if(!verify){
      if(input.value&&input.value!==value)return {reason:'questions'}
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value)
      input.dispatchEvent(new Event('input',{bubbles:true}))
      input.dispatchEvent(new Event('change',{bubbles:true}))
      input.blur()
    }
    if((key==='phone'?input.value.replace(/\D/g,'').slice(-10):input.value)!==value||!input.validity.valid)return {reason:'questions'}
    if(verify)contact.push({question:labels[key],answer:input.value})
  }
  if(verify&&brook){
    const field=form.querySelector('#input_8_4')
    contact.push({question:field.labels?.[0]?.innerText?.trim().slice(0,400)||'Brooksource field 8_4',answer:field.value})
  }
  for(const [input,doc] of [[resume,values.resume],[letter&&cover,values.coverLetter]]){
    if(!input)continue
    if(!doc)return {reason:'changed'}
    if(!verify){
      const dt=new DataTransfer()
      dt.items.add(new File([Uint8Array.from(atob(doc.data),c=>c.charCodeAt(0))],doc.name,{type:'application/pdf'}))
      input.files=dt.files
      input.dispatchEvent(new Event('change',{bubbles:true}))
    }
    if(input.files?.length!==1||input.files[0].name!==doc.name||input.files[0].size!==doc.size)return {reason:'changed'}
  }
  if(verify){
    if(!form.checkValidity()||submit.disabled||submit.getAttribute('aria-disabled')==='true'||
      form.querySelector('[aria-invalid=true]'))return {reason:'questions'}
    submit.click()
  }
  return verify?{letter,contact}:{letter}
}
export function receiptOnPage(provider){
  const root=document.querySelector(provider==='brooksource'?'#gform_confirmation_message_8, .gform_confirmation_message':
    provider==='lever'?'.application-confirmation, .posting-page, .success, main':'[data-testid="application-confirmation"],.confirmation,main')
  if(!root||!root.getClientRects().length||document.querySelector('#application-form, #gform_8')?.getClientRects().length)return false
  return /thank you for (?:applying|your application|submitting your (?:résumé|resume|application))|application (?:has been |was )?(?:successfully )?(?:received|submitted)|we(?: have|.ve)? received your (?:application|resume|résumé)/i.test(root.innerText)
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
export async function drive(page,meta,docs,beforeSubmit,guard=async()=>{}){
  const {screen,...view}=meta
  if(screen)view.screened=true
  const inspect=(values,verify)=>page.evaluate(inspectForm,view,values,verify)
  const check=await inspect()
  if(check.reason)return check
  const values={first:docs.first,last:docs.last,name:docs.first+' '+docs.last,email:docs.email,phone:docs.phone}
  for(const key of check.letter?['resume','coverLetter']:['resume']){
    const bytes=await makePdf(docs,key)
    values[key]={name:filename(docs,key),size:bytes.length,data:Buffer.from(bytes).toString('base64')}
  }
  let answers
  if(screen){
    const result=await fillScreen(page,meta,guard)
    if(!result.answers)return result
    answers=result.answers
    view.radioNames=answers.fields.filter(q=>q.kind==='radio'||q.kind==='range').map(q=>q.key)
  }
  const filled=await inspect(values,false)
  if(filled.reason||filled.letter!==check.letter)return {reason:filled.reason||'changed'}
  await wait(750)
  if(answers){
    await guard()
    if(!await checkDropdowns(page,answers))return {reason:'questions'}
    const verified=await page.evaluate(questionControls,meta.provider,'verify',answers)
    if(!verified?.ok)return {reason:verified?.reason||'questions'}
  }
  await beforeSubmit()
  // Ignore uploads and other requests that started during preparation.
  const pending=new Set()
  let accepted=false
  page.on('request',r=>{
    if(r.method()==='POST'&&new URL(r.url()).origin===new URL(meta.url).origin)pending.add(r)
  })
  page.on('response',response=>{
    if(pending.delete(response.request())&&response.status()>=200&&response.status()<400)accepted=true
  })
  const click=await inspect(values,true)
  if(click.reason)return click
  for(let n=0;n<22;n++){
    await wait(500)
    if(accepted&&new URL(page.url()).origin===new URL(meta.url).origin&&await page.evaluate(receiptOnPage,meta.provider).catch(()=>false))
      return {reason:'confirmed',letter:filled.letter,contact:click.contact,
        responses:answers?answers.fields.map((field,i)=>({question:field.label,answer:answers.answers[i]})):[]}
  }
  return {reason:'uncertain',letter:filled.letter}
}

export async function inspectDirect(target,job,privateReview=false){
  return runDirect(target,job,null,null,privateReview===true)
}
export async function submitApplication({target,docs},guard){
  if(target.assist)return visitForm(launchBrowser,target,{company:docs.company,title:docs.title,reqId:target.reqId},docs,guard)
  return runDirect(target,docs,docs,guard)
}
async function runDirect(target,job,docs,guard,privateReview=false){
  let browser,attempted=false
  try{
    let mismatch=''
    if(target.provider!=='brooksource'){
      const record=await loadPosting(target.url)
      if(!fitsJob({...job,url:target.url},record)){
        if(docs||!fitsJob({...job,title:record.title,url:target.url},record))return {reason:'changed'}
        mismatch=record.title
      }
    }
    browser=await launchBrowser()
    const page=await browser.newPage()
    await page.setBypassServiceWorker(true)
    const host=new URL(target.url).hostname
    const staticHosts=target.provider==='greenhouse'?['job-boards.cdn.greenhouse.io','job-boards.cdn.eu.greenhouse.io','boards.greenhouse.io']:target.provider==='lever'?['jobs.lever.co','jobs.eu.lever.co','lever-client-logos.s3.amazonaws.com']:[]
    await page.setRequestInterception(true)
    page.on('request',req=>{
      const u=new URL(req.url())
      // Greenhouse fetches a static JSON resource before
      // hydrating its dropdowns. Restrict this exception to static assets.
      const boardAsset=target.provider==='greenhouse'&&staticHosts.includes(u.hostname)&&u.hostname.startsWith('job-boards.cdn.')&&
        req.method()==='GET'&&req.resourceType()==='fetch'&&/\.(?:m?js|css|json)$/i.test(u.pathname)
      const ok=u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&(u.hostname===host||boardAsset||
        (req.method()==='GET'&&staticHosts.includes(u.hostname)&&['script','stylesheet','font'].includes(req.resourceType()))||
        ['challenges.cloudflare.com','www.google.com','www.gstatic.com','hcaptcha.com','newassets.hcaptcha.com','js.hcaptcha.com','api.hcaptcha.com','www.recaptcha.net'].includes(u.hostname))
      const allowed=!docs&&target.provider==='lever'
        ? ok&&req.method()==='GET'&&(req.isNavigationRequest()
          ? req.frame()===page.mainFrame()&&!req.redirectChain().length&&u.href===target.url
          : staticHosts.includes(u.hostname)&&['script','stylesheet','font'].includes(req.resourceType()))
        : ok&&(docs||['GET','HEAD','OPTIONS'].includes(req.method()))
      void (allowed?req.continue():req.abort()).catch(()=>{})
    })
    const response=await page.goto(target.url,{waitUntil:'domcontentloaded',timeout:14000})
    if(response?.status()===410)return {reason:'closed'}
    if(response?.status()===401)return {reason:'login'}
    if(!response?.ok())return {reason:'unavailable'}
    const found=await page.waitForSelector(target.provider==='brooksource'?'#gform_8':'#application-form',{timeout:4500}).catch(()=>null)
    if(!found){
      // Login or challenge pages may never render an application form.
      const stop=await page.evaluate(inspectForm,{provider:target.provider,url:target.url,title:job.title})
      return {reason:['login','verification','prior','closed'].includes(stop.reason)?stop.reason:'unavailable'}
    }
    if(target.provider==='greenhouse'){
      await page.waitForFunction(()=>document.readyState==='complete',{timeout:4000}).catch(()=>{})
    }
    await wait(850)
    if(!docs){
      const meta={...target,title:mismatch||job.title,screened:true,withLetter:!!job.hasLetter}
      const checked=await page.evaluate(inspectForm,meta)
      if(checked.liveTitle)mismatch=checked.liveTitle
      if(target.provider==='lever'){
        if(mismatch||page.url()!==target.url)return {reason:'changed'}
        if(checked.reason)return {reason:checked.reason}
        // Classify passively before any widget interaction. Never promote a partial response.
        const view=await leverPreview(page,meta)
        const again=await page.evaluate(inspectForm,meta)
        if(again.reason||page.url()!==target.url)return {reason:again.reason||'changed'}
        if(view!==null)return privateReview&&view?.preview?view:{reason:view?.reason||'questions'}
      }
      if(checked.reason&&!mismatch)return {reason:checked.reason}
      const report=await screenPage(page,meta)
      if(target.provider==='lever'){
        if(await leverPreview(page,meta)!==null)return {reason:'questions'}
        const after=await page.evaluate(inspectForm,meta)
        if(after.reason||page.url()!==target.url)return {reason:after.reason||'changed'}
        const repeat=await screenPage(page,meta)
        if(!report.digest||repeat.digest!==report.digest)return {reason:'questions'}
      }
      if(mismatch)return {...report,blocked:'Live title differs from the saved role. Verify the posting in Role first.',liveTitle:mismatch}
      return {...report,letter:!!checked.letter}
    }
    return await drive(page,{...target,title:docs.title,withLetter:!!docs.coverLetter},docs,async()=>{
      if(!target.screen)await guard()
      attempted=true
    },guard)
  }catch{return {reason:attempted?'uncertain':'unavailable'}}
  finally{await browser?.close().catch(()=>{})}
}
