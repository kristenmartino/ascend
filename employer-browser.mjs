import {attendedResources,verificationResource} from './verification-browser.mjs'
import {retainedForm} from './viewer-runner.mjs'
import {needsEmployerCheck,attachTwoStep,takeViewerGate,driveTwoStep,twoStepDocuments,twoStepShape,isSetup,setupFor,phoneReadyMs} from './greenhouse-two-step.mjs'
import {pairFor} from './greenhouse-pair.mjs'
import {boardMatches} from './greenhouse-menus.mjs'
import {verifyMenusOffline,localSuggestion} from './greenhouse-menus.mjs'
import {priorReceipt,restrictDelivery,lockDelivery,receiptAfterClick} from './receipt-evidence.mjs'
import {closeBrowser} from './delivery-budget.mjs'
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
  if(meta.priorReceipt&&new RegExp(meta.priorReceipt,'i').test(pageText))return {reason:'prior'}
  if(/you(?: have|.ve)? already (?:applied|submitted)/i.test(pageText))return {reason:'prior'}
  if(/application (?:is )?closed|no longer accepting applications|job (?:has been |is )(?:closed|expired|filled)/i.test(pageText))return {reason:'closed'}
  if(/(?:sign in|log in|login|create an account) to apply/i.test(pageText)||visible(document.querySelector('input[type=password]')))return {reason:'login'}
  if(/verify (?:you are|you're) human|complete the captcha|security verification/i.test(pageText))return {reason:'verification'}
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
  // Greenhouse replaces the file input with the name after the storage response.
  const replaced=!values&&!verify&&!meta.delivering&&meta.provider==='greenhouse'&&
    typeof meta.uploadedName==='string'&&meta.uploadedName.endsWith('.pdf')&&
    !resume&&!form.querySelector('input[type=file]')
  // The single-file widget removes its input while its multipart request is
  // paused. Only the verified storage callback may inspect this exact state.
  const uploading=verify==='beforeUpload'&&meta.provider==='greenhouse'&&values?.resume&&
    !resume&&!form.querySelector('input[type=file]')&&form.querySelectorAll('.file-upload .file-upload__progressbar').length===1
  if(!replaced&&!uploading&&(!resume||resume.type!=='file'||resume.disabled||resume.form!==form))return {reason:'changed'}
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
  const letter=!!(meta.withLetter&&cover&&!cover.disabled)||!!(replaced&&meta.uploadedLetter)
  if(meta.delivering){
    if(!['greenhouse','lever'].includes(meta.provider))return {reason:'unverified'}
    if(location.href!==meta.url||form.action!==meta.url||form.method!=='post'||form.enctype!=='multipart/form-data'||
      form.noValidate||form.target||submit.name||submit.formNoValidate||
      ['formmethod','formtarget','formenctype'].some(a=>submit.hasAttribute(a))||
      [...form.querySelectorAll('[role=combobox]')].some(el=>lever||!el.id||el.id!==el.name||el.type!=='text'||!visible(el))||
      [...form.elements].some(el=>el!==submit&&!el.disabled&&
        ['INPUT','SELECT','TEXTAREA'].includes(el.tagName)&&(!el.name||el.type==='hidden')))return {reason:'unverified'}
    if(meta.expectedLetter!==undefined&&meta.expectedLetter!==letter)return {reason:'changed'}
    if((!lever&&['first_name','last_name'].some(k=>form.querySelector('#'+k).name!==k)||
      form.querySelector(fields.email).name!=='email'||resume.name!=='resume'||letter&&cover.name!=='cover_letter'||
      form.querySelector(fields.phone)&&form.querySelector(fields.phone).name!=='phone'))return {reason:'unverified'}
  }
  if(!values)return meta.delivering?{letter,phone:!!form.querySelector(fields.phone)}:{letter}
  const contactOnly=verify==='contactOnly'||verify==='readContact',attachOnly=verify==='attachOnly'
  if((contactOnly||attachOnly)&&(meta.provider!=='greenhouse'||!meta.screened||meta.delivering||
    letter||!resume||resume.files.length||location.href!==meta.url))return {reason:'changed'}
  const contact=[]
  const labels={first:'First name',last:'Last name',name:'Full name',email:'Email',phone:'Phone'}
  for(const [key,selector] of Object.entries(fields)){
    const input=form.querySelector(selector)
    if(!input)continue
    const value=values[key]
    if(!verify||verify==='contactOnly'){
      if(input.value&&input.value!==value)return {reason:'questions'}
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value)
      input.dispatchEvent(new Event('input',{bubbles:true}))
      input.dispatchEvent(new Event('change',{bubbles:true}))
      input.blur()
    }
    if((key==='phone'?input.value.replace(/\D/g,'').slice(-10):input.value)!==value||!input.validity.valid)return {reason:'questions'}
    if(verify)contact.push({question:labels[key],answer:input.value})
  }
  if(contactOnly)return {checked:contact.length===4&&!resume.files.length}
  if(attachOnly&&contact.length!==4)return {reason:'changed'}
  if(verify&&brook){
    const field=form.querySelector('#input_8_4')
    contact.push({question:field.labels?.[0]?.innerText?.trim().slice(0,400)||'Brooksource field 8_4',answer:field.value})
  }
  for(const [input,doc] of [[resume,values.resume],[letter&&cover,values.coverLetter]]){
    if(!input||input===cover&&meta.deferLetter&&!verify&&!meta.delivering)continue
    if(!doc)return {reason:'changed'}
    if(!verify||attachOnly){
      const dt=new DataTransfer()
      dt.items.add(new File([Uint8Array.from(atob(doc.data),c=>c.charCodeAt(0))],doc.name,{type:'application/pdf'}))
      input.files=dt.files
      input.dispatchEvent(new Event('change',{bubbles:true}))
    }
    if(input.files?.length!==1||input.files[0].name!==doc.name||input.files[0].size!==doc.size)return {reason:'changed'}
  }
  if(attachOnly)return {letter:false}
  if(verify==='beforeUpload')return {checked:!!uploading&&!letter&&contact.length===4}
  if(verify){
    if(!form.checkValidity()||submit.disabled||submit.getAttribute('aria-disabled')==='true'||
      form.querySelector('[aria-invalid=true]'))return {reason:'questions'}
    // Match each visible widget and its literal form value immediately before
    // clicking. No hidden ID, formatted alias or unreviewed field can qualify.
    const expected=new Set([...known].filter(Boolean))
    for(const {key,kind,value} of meta.written||[]){
      const inputs=[...form.elements].filter(el=>el.name===key&&!el.disabled)
      const el=kind==='radio'?inputs.find(el=>el.checked):inputs.length===1&&inputs[0]
      if(!el||!visible(el)||!el.checkVisibility({opacityProperty:true,visibilityProperty:true})||
        el.value!==value||!lever&&kind!=='radio'&&(el.id||el.name)!==key)return {reason:'changed'}
      if(['dial','city','combo'].includes(kind)){
        const chosen=(el.closest('.select__control')||el.parentElement?.parentElement)
          ?.querySelector('.select__single-value,[class*="singleValue"],[class*="single-value"]')
        if(el.getAttribute('role')!=='combobox'||chosen&&(!visible(chosen)||chosen.innerText!==value))return {reason:'changed'}
      }
      for(const item of inputs)expected.add(item)
    }
    if([...form.elements].some(el=>!el.disabled&&el!==submit&&['INPUT','SELECT','TEXTAREA'].includes(el.tagName)&&!expected.has(el)))return {reason:'changed'}
    let submitted=false
    form.addEventListener('submit',e=>{submitted=e.submitter===submit},{capture:true,once:true})
    submit.click()
    return {letter,contact,submitted}
  }
  return {letter}
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
export async function drive(page,meta,docs,beforeSubmit,guard=async()=>{},reviewedFiles){
  const {screen,...view}=meta
  Object.assign(view,{priorReceipt,delivering:true,expectedLetter:screen?.letter})
  if(screen)view.screened=true
  const inspect=(values,verify)=>page.evaluate(inspectForm,view,values,verify)
  const check=await inspect()
  if(check.reason)return check
  if(!lockDelivery(page,meta.url,guard))return {reason:'unverified'}
  if(!screen)return {reason:'unverified'}
  view.expectedLetter=check.letter
  const values={first:docs.first,last:docs.last,name:docs.first+' '+docs.last,email:docs.email,phone:docs.phone}
  for(const key of check.letter?['resume','coverLetter']:['resume']){
    const bytes=reviewedFiles===undefined?await makePdf(docs,key):reviewedFiles[key]
    values[key]={name:filename(docs,key),size:bytes.length,data:Buffer.from(bytes).toString('base64')}
  }
  let answers
  if(screen){
    const result=await fillScreen(page,meta,guard)
    if(!result.answers)return result
    answers=result.answers
    view.radioNames=answers.fields.filter(q=>q.kind==='radio'||q.kind==='range').map(q=>q.key)
  }
  // Only literal, named bindings. A menu label does not prove its wire value.
  const fields=meta.provider==='lever'?[['name',values.name],['email',values.email]]:
    [['first_name',values.first],['last_name',values.last],['email',values.email]]
  if(check.phone)fields.push(['phone',values.phone])
  fields.push(['resume',values.resume])
  if(check.letter)fields.push(['cover_letter',values.coverLetter])
  for(const [i,q] of (answers?.fields||[]).entries()){
    if(!q.key||!['text','textarea','email','tel','url','number','radio','select-one','combo','dial','city'].includes(q.kind)||
      fields.some(([name])=>name===q.key))return {reason:'unverified'}
    fields.push([q.key,answers.answers[i]])
  }
  view.written=answers.fields.map(({key,kind},i)=>({key,kind,value:answers.answers[i]}))
  const filled=await inspect(values,false)
  if(filled.reason||filled.letter!==check.letter)return {reason:filled.reason||'changed'}
  await wait(750)
  if(answers){
    await guard()
    const fresh=await screenPage(page,meta)
    if(fresh.blocked||fresh.digest!==screen.digest)return {reason:'changed'}
    if(!await checkDropdowns(page,answers))return {reason:'questions'}
    const verified=await page.evaluate(questionControls,meta.provider,'verify',answers)
    if(!verified?.ok)return {reason:verified?.reason||'questions'}
  }
  await beforeSubmit()
  return receiptAfterClick(page,meta,fields,guard,()=>inspect(values,true),click=>({
    reason:'confirmed',letter:filled.letter,contact:click.contact,
    responses:answers?answers.fields.map((field,i)=>({question:field.label,answer:answers.answers[i]})):[]
  }))
}

// Wait only on the blank single-file review, before isolating the tab for
// dropdown checks. Late setup can never promote a timed-out review.
export async function reviewReady(page,meta,configured,mark=()=>{}){
  const stop=stage=>{mark(stage);return {ready:false}}
  const end=performance.now()+phoneReadyMs
  while(page.url()===meta.url){
    const shape=await page.evaluate(twoStepShape,null,true)
    if(shape!==true&&shape!=='phone_pending')return stop('initial_shape')
    const check=await page.evaluate(inspectForm,meta)
    if(check.reason)return {reason:check.reason}
    if(check.letter!==false)return stop('letter')
    if(page.url()!==meta.url)return stop('destination')
    if(performance.now()>=end)return stop(shape===true?'setup_timeout':'phone_timeout')
    const setup=configured()
    if(setup===false)return stop('setup_failed')
    if(shape===true&&setup===true)return {ready:true}
    await wait(100)
  }
  return {reason:'changed'}
}

// Only the original approved review can select this independent blank
// inspection. No material, permission or prior browser is carried into it.
export async function inspectAttended(target,job){
  if(!boardMatches(target?.url)||target.provider!=='greenhouse'||job.reqId!=='105'||
    job.hasLetter!==false)return {reason:'unverified'}
  return runDirect(target,job,null,null,false,false,undefined,true)
}
export async function inspectDirect(target,job,privateReview=false){
  return runDirect(target,job,null,null,privateReview===true)
}
// Server-side worker entry only. The blank viewer has neither an application
// gate nor an approved packet. It can only run the read-only beforeFill check.
export async function submitInViewer(viewer,packet,guard,progress,reviewedFiles){
  const stop={reason:'unverified'}
  try{
    const {page,original,gate,current}=viewer
    const {target,docs,twoStep}=structuredClone(packet)
    if(!takeViewerGate(gate,page,target,guard,current,original)||twoStep!==true||
      target.assist||target.screen.letter!==false||(gate.layout?!reviewedFiles?.resume:!boardMatches(target.url)||target.screen.answers.length!==6)||
      !guard.preparing()||page.url()!==target.url)return stop
    const selected=twoStepDocuments(target,docs)
    if(!selected)return stop
    return await retainedForm({page,url:target.url,original,current}).use(async view=>{
      if(!view.current()||!guard.preparing())return stop
      return driveTwoStep(view.page,gate,{...target,title:selected.title,withLetter:false,priorReceipt},
        selected,guard,inspectForm,progress,reviewedFiles)
    })
  }catch{return stop}
}
export async function submitApplication({target,docs,twoStep=false},guard,progress){
  if(twoStep===true&&!target.assist){
    const selected=twoStepDocuments(target,docs)
    if(!selected)return {reason:'unverified'}
    return runDirect(target,selected,selected,guard,false,true,progress)
  }
  if(target.assist)return visitForm(launchBrowser,target,{company:docs.company,title:docs.title,reqId:target.reqId},docs,guard)
  return runDirect(target,docs,docs,guard)
}
// Server-only capability. Never read this from a client or a form report.
submitApplication.verifiesLiteralMultipart=true
submitApplication.verifiesGreenhouseTwoStep=true
submitApplication.verifiesGreenhousePair=true
async function runDirect(target,job,docs,guard,privateReview=false,twoStep=false,progress,attended=false){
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
    const read=req=>{
      const u=new URL(req.url())
      // Greenhouse fetches a static JSON resource before
      // hydrating its dropdowns. Restrict this exception to static assets.
      const boardAsset=target.provider==='greenhouse'&&staticHosts.includes(u.hostname)&&u.hostname.startsWith('job-boards.cdn.')&&
        req.method()==='GET'&&req.resourceType()==='fetch'&&/\.(?:m?js|css|json)$/i.test(u.pathname)
      const ok=u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&(u.hostname===host||boardAsset||
        (req.method()==='GET'&&staticHosts.includes(u.hostname)&&['script','stylesheet','font'].includes(req.resourceType()))||
        ['challenges.cloudflare.com','www.google.com','www.gstatic.com','hcaptcha.com','newassets.hcaptcha.com','js.hcaptcha.com','api.hcaptcha.com','www.recaptcha.net'].includes(u.hostname))
      return !docs&&target.provider==='lever'
        ? ok&&req.method()==='GET'&&(req.isNavigationRequest()
          ? req.frame()===page.mainFrame()&&!req.redirectChain().length&&u.href===target.url
          : staticHosts.includes(u.hostname)&&['script','stylesheet','font'].includes(req.resourceType()))
        : ok&&['GET','HEAD','OPTIONS'].includes(req.method())
    }
    let sealed=false,resources,gate,setupRequest,configured,verificationRequired=false
    // Only fixed categories leave this handler. Never include request or
    // response details, form text, sign-in state, or document metadata.
    let stage='ready',setupState='absent'
    const pair=pairFor(target.url)
    const matching=target.provider==='greenhouse'&&(!!pair||boardMatches(target.url))
    if(matching&&!pair){
      // A narrow viewport can put the phone picker outside the reviewed form.
      await page.setViewport({width:1280,height:900,isMobile:false,hasTouch:false})
    }
    if(docs&&twoStep)gate=await attachTwoStep(page,target,guard)
    else if(docs)await restrictDelivery(page,target.url,read)
    else{
      await page.setRequestInterception(true)
      if(attended){
        await page.setCacheEnabled(false)
        resources=attendedResources(page,()=>!page.isClosed()&&page.url()===target.url)
      }
      if(matching)page.on('requestfailed',req=>{
        if(req===setupRequest){
          configured=false
          setupState='network'
        }
      })
      if(matching)page.on('response',async res=>{
        if(res.request()===setupRequest){
          const setup=await setupFor(res,!!pair,label=>{setupState=label}).catch(()=>{
            setupState='body'
            return null
          })
          if(setup)setupState='valid'
          if(configured===undefined)configured=!!setup
        }
      })
      page.on('request',req=>{
        if(resources&&!sealed&&verificationResource(req)){
          if(resources.accept(req))return void req.continue().catch(()=>{verificationRequired=true})
          if(needsEmployerCheck(req))verificationRequired=true
          return void req.abort().catch(()=>{})
        }
        if(matching&&!pair&&req.frame()===page.mainFrame()&&needsEmployerCheck(req)){
          verificationRequired=true
          return void req.abort().catch(()=>{})
        }
        if(sealed){
          const reply=localSuggestion(req,page)
          void (reply?req.respond(reply):req.abort()).catch(()=>{})
          return
        }
        if(matching&&!setupRequest&&req.frame()===page.mainFrame()&&isSetup(req,!!pair)){
          setupRequest=req
          setupState='pending'
          return void req.continue().catch(()=>{})
        }
        if(matching&&!setupRequest&&req.url().startsWith('https://boards.greenhouse.io/uncacheable_attributes/presigned_fields'))
          setupState=req.frame()!==page.mainFrame()?'frame':'request_shape'
        void (read(req)?req.continue():req.abort()).catch(()=>{})
      })
    }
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
    if(matching&&!pair){
      await page.evaluate(()=>document.querySelector('form#application-form #phone')?.scrollIntoView({block:'center'}))
    }
    if(target.provider==='greenhouse'){
      await page.waitForFunction(()=>document.readyState==='complete',{timeout:4000}).catch(()=>{})
    }
    await wait(850)
    if(!docs){
      const meta={...target,priorReceipt,title:mismatch||job.title,screened:true,withLetter:!!job.hasLetter}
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
      let ready=true
      if(matching&&!pair&&!privateReview&&!mismatch){
        const result=await reviewReady(page,meta,()=>configured,label=>{stage=label})
        if(result.reason)return {reason:result.reason}
        ready=result.ready
      }
      const report=await screenPage(page,meta)
      if(target.provider==='lever'){
        if(await leverPreview(page,meta)!==null)return {reason:'questions'}
        const after=await page.evaluate(inspectForm,meta)
        if(after.reason||page.url()!==target.url)return {reason:after.reason||'changed'}
        const repeat=await screenPage(page,meta)
        if(!report.digest||repeat.digest!==report.digest)return {reason:'questions'}
      }
      if(mismatch)return {...report,blocked:'Live title differs from the saved role. Verify the posting in Role first.',liveTitle:mismatch}
      const literal=await page.evaluate(inspectForm,{...meta,delivering:true})
      const result={...report,letter:!!checked.letter,literalMultipart:!literal.reason}
      if(!privateReview&&await verifyMenusOffline(page,target,result,()=>{sealed=true}))result.menusCheckedOffline=true
      if(ready&&result.menusCheckedOffline&&configured&&page.url()===target.url&&await page.evaluate(twoStepShape,pair)){
        result.twoStepReady=true
        if(pair)result.twoFilesReady=true
      }
      if(verificationRequired||resources&&!resources.settled()){
        result.verificationRequired=true
        delete result.twoStepReady
        console.info('Greenhouse inspection','employer_verification',setupState)
        return result
      }
      if(matching&&!privateReview&&!pair&&result.menusCheckedOffline){
        if(ready&&!result.twoStepReady)stage=page.url()!==target.url?'final_destination':!configured?'late_setup_loss':'final_shape'
        if(stage==='initial_shape'||stage==='final_shape'){
          const code=await page.evaluate(()=>{
            const f=document.querySelector('form#application-form')
            if(!f||f.method!=='get'||f.action!==location.href||f.target)return 1
            if(f.querySelector('input[type=hidden],input[type=radio],button[formaction],input:checked,input[type=checkbox]'))return 2
            if(f.querySelectorAll('input[type=file]').length!==1||!f.querySelector('input#resume[type=file]:enabled'))return 3
            if(f.querySelectorAll('button[type=submit]').length!==1)return 4
            const b=[...f.querySelectorAll('[role=combobox]')]
            if(b.length!==4)return 5
            if(b[0].id!=='country'||b[2].id!=='candidate-location'||b[3].id!=='question_9206145005')return 6
            if(!f.querySelector('input#phone:enabled'))return 7
            if(b[1].type!=='search'||!/^iti-\d+__search-input$/.test(b[1].id))return 8
            return 0
          }).catch(()=>null)
          const detail=Number.isInteger(code)&&code>=0&&code<=8?
            ['later_match','form','extra','files','button','count','fields','phone','search'][code]:'unknown'
          stage+='_'+detail
        }
        console.info('Greenhouse inspection',stage,setupState)
      }
      return result
    }
    if(gate&&!gate.pair&&guard.beforeUpload){
      // Retain the original handle through the last form readback. A replaced
      // document or failed continuation never falls back to a fresh browser.
      const original=await page.evaluateHandle(()=>[document,document.querySelector('form#application-form')])
      try{
        return await submitInViewer({page,gate,original,current:()=>!page.isClosed()},
          {target,docs,twoStep:true},guard,progress)
      }finally{await original.dispose().catch(()=>{})}
    }
    if(gate)return await driveTwoStep(page,gate,{...target,title:docs.title,withLetter:!!docs.coverLetter,priorReceipt},docs,guard,inspectForm,progress)
    return await drive(page,{...target,title:docs.title,withLetter:!!docs.coverLetter},docs,async()=>{
      if(!target.screen)await guard()
      attempted=true
    },guard)
  }catch{return {reason:attempted?'uncertain':'unavailable'}}
  finally{await closeBrowser(browser)}
}
