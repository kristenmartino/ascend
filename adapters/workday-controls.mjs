import {observeHistory,candidateHistory} from './workday-history.mjs'
import {requireStep as need,normalize} from '../executor/observe.mjs'
import {workdayDraft,telemetry} from './workday-draft.mjs'
import {setTimeout as wait} from 'node:timers/promises'
export function navigation(state,kind){
 if(state.handoff||state.challenge||state.applied||state.review)return
 if(kind==='add'){
   const a=state.buttons.filter(b=>normalize(b.label)==='add another'&&b.type==='add-button')
   if(state.intermediate&&a.length===1)return {...a[0],kind:'advance'}
   return
 }
 const labels={begin:['apply manually','start your application'],open:['apply'],resume:['continue','continue application','resume application','continue applying','continue your application','continue my application'],advance:['save and continue','next','continue to review']}
 if(!labels[kind]||kind==='advance'&&!state.intermediate||kind!=='advance'&&state.step)return
 const matches=state.buttons.filter(b=>labels[kind].includes(normalize(b.label)))
 if(matches.length===1)return {...matches[0],kind:'advance'}
}
export function surface(){
 const visible=e=>!!e.getClientRects().length&&e.checkVisibility({opacityProperty:true,visibilityProperty:true})
 const clean=s=>(s||'').replace(/\s+/g,' ').trim()
 const text=document.body.innerText
 const step=clean(text.match(/current step\s+\d+\s+of\s+\d+[^\n]*/i)?.[0])
 const m=step.match(/(\d+) of (\d+)/i)
 const buttons=[...document.querySelectorAll('button,a,[role=button]')].flatMap((e,id)=>!visible(e)||e.disabled||e.getAttribute('aria-disabled')==='true'?[]:[{id,label:clean(e.innerText),type:e.getAttribute('data-automation-id')}]).filter(b=>b.label&&b.label.length<120)
 const fields=[...document.querySelectorAll('input,textarea,select,[aria-haspopup=listbox],button[aria-haspopup=true],button[data-automation-id=dropdownButton],main button[id*="--"],main button[aria-controls]')].flatMap((e,id)=>{
   if(!visible(e)&&e.type!=='file'&&!(['checkbox','radio'].includes(e.type)&&e.labels?.[0]&&visible(e.labels[0]))||['password','hidden'].includes(e.type))return []
   const label=clean(e.labels?.[0]?.innerText||e.closest('fieldset')?.querySelector('legend')?.innerText||e.getAttribute('aria-label')||e.closest('[data-automation-id^=formField]')?.querySelector('label,legend')?.innerText)
   return [{id,label,group:clean(e.closest('fieldset,[role=group],[data-automation-id^=formField]')?.innerText).slice(0,460),name:e.id,selected:e.tagName==='BUTTON'?clean(e.innerText):e.type==='password'?undefined:e.value,type:e.type||e.tagName,aid:e.getAttribute('data-automation-id'),required:e.required||e.getAttribute('aria-required')==='true'||label.includes('*'),filled:!!(e.checked||e.type!=='checkbox'&&e.type!=='radio'&&e.value)}]
 })
 // An upcoming progress label is not the current task.
 const assessment=/current step\s+\d+\s+of\s+\d+\s+(?:take (?:an? )?|complete (?:an? )?)?(?:online )?assessments?\b/i.test(text)
 const review=buttons.some(x=>/^submit( application)?$/i.test(x.label))||!!m&&m[1]===m[2]
 return {location:location.pathname,step,review,...(assessment?{handoff:'assessment'}:{}),intermediate:!!m&&+m[1]<+m[2]&&!review&&!/review|confirm/i.test(step),
   applied:/already applied|application submitted|withdraw application|thank you for applying/i.test(text),
   challenge:/verification code|verify (you are|your identity)|security code/i.test(text)||[...document.querySelectorAll('input[type=password],iframe[src*=captcha]')].some(visible),
   invalid:!!document.querySelector('[aria-invalid=true]'),fields,buttons,
   text:text.slice(0,24000)}
}
export async function signedPage({browser,scope,current,diagnostic,reviewHistory},scratch='/dev/shm'){
 const fence=workdayDraft(scope),page=await browser.newPage()
 await page.setViewport({width:1440,height:1150})
 await page.setBypassServiceWorker(true)
 await page.setRequestInterception(true)
 let resume=false,manual=false
 let blocked=false,editing=false,request,accepted=false,fileOK=false
 page.on('response',r=>{
   if(request&&r.request()===request&&r.ok())accepted=true
   if(r.request().method()==='POST'&&r.ok()&&/\/attachments$/.test(r.url()))fileOK=true
   if(r.status()>=400&&r.url().startsWith(scope.portal+'/')&&['POST','PUT','PATCH'].includes(r.request().method())&&!telemetry(r.url(),r.request().method()))blocked=true
 })
 // Workday reads the instructions and availability by GET. The schema is
 // a separate read (form-definition POST) which the page can request again
 // when it mounts. A 200 for the schema does not prove the page rendered.
 let locked=false,transitionUntil=0,definitionUntil=0,definitions=0
 let readStatus,definitionStatus,description='',failure='',rendered=false,renderError=''
 const schema=new WeakSet(),reads=new WeakSet()
 const locationOK=()=>page.url()===scope.posting+'/apply/applyManually'
 const native=req=>!req.isNavigationRequest()&&req.frame()===page.mainFrame()&&
   !req.redirectChain().length&&['fetch','xhr'].includes(req.resourceType())
 page.on('response',async r=>{
   if(schema.has(r.request())){
     definitionStatus=r.status()
     diagnostic('instruction response '+r.status())
   }
   if(!reads.has(r.request())||manual)return
   readStatus=r.status()
   if(!r.ok()||!/^application\/json\b/i.test(r.headers()['content-type']||''))return
   try{
     // Only take the published introductory text. No launch URL, provider
     // navigation, question content or unfiltered response leaves this VM.
     const value=(await r.json())?.instructionalText
     if(!manual&&locationOK()&&!description)description=publicIntroduction(value)
   }catch{failure='unreadable instructions'}
 })
 // Only report a category. Exception messages may contain private URLs.
 const categorize=message=>{
   if(!locked||manual)return
   if(/invalid url|failed to construct .URL./i.test(message))renderError='invalid link'
   else if(/TypeError|ReferenceError|SyntaxError/.test(message)&&!renderError)renderError='page script error'
 }
 page.on('pageerror',e=>categorize(e.message))
 page.on('console',e=>{if(e.type()==='error'&&locked&&!manual)categorize(e.text())})
 const questionnaires=new WeakSet()
 page.on('response',r=>{
   if(questionnaires.has(r.request()))diagnostic('questionnaire response '+r.status())
 })
 page.on('requestfailed',r=>{
   if(questionnaires.has(r))diagnostic('questionnaire transport failed')
   if(schema.has(r)||reads.has(r))failure='request interrupted'
 })
 page.on('response',r=>{if(/\/attachments$/.test(r.url())&&r.request().method()==='POST')diagnostic('file status '+r.status());if(r.status()>=400&&r.url().startsWith(scope.portal+'/')&&['POST','PUT','PATCH'].includes(r.request().method()))diagnostic('save error '+r.status());if(r.status()===429){blocked=true;diagnostic('restricted')}})
 page.on('request',async req=>{
   const method=req.method(),url=req.url()
   const top=req.isNavigationRequest()&&req.frame()===page.mainFrame()
   if(manual){await req.abort().catch(()=>{});return}
   const inline=new URL(url).pathname.endsWith('/inlineassessment')
   if(inline&&method==='GET'&&scope.instructions===true&&scope.delivery===false&&
      (locked||Date.now()<transitionUntil)&&locationOK()&&native(req)&&fence.instructionPath(url))reads.add(req)
   if(inline&&method==='POST'){
    const refuse=()=>{failure='request held';diagnostic('instruction blocked');return req.abort().catch(()=>{})}
    if(blocked||!native(req)||scope.instructions!==true||scope.delivery!==false||!locationOK()||
       req.headers()['form-definition']!=='true')return refuse()
    // Reserve the one transition synchronously. Simultaneous schema reads
    // still have to pass their own document and session checks.
    if(!locked){
     locked=true
     if(!fence.takeInstructions(url,method,diagnostic))return refuse()
     definitionUntil=transitionUntil
     transitionUntil=0
    }else if(!fence.instructionPath(url))return refuse()
    try{
     const observed=await page.evaluate(surface)
     const limit=definitionUntil
     if((!observed.handoff&&!nextAssessment(observed))||Date.now()>=limit){
       diagnostic('instruction step mismatch');return refuse()
     }
     if(observed.challenge||observed.applied||observed.review||!observed.text.toLowerCase().includes(scope.mailbox)||
        !await current()||manual||blocked||!locationOK()||Date.now()>=Math.min(limit,scope.expires)){
       diagnostic('instruction session mismatch');return refuse()
     }
     definitions++
     schema.add(req)
     diagnostic('loading instructions')
     await req.continue()
    }catch{diagnostic('instructions unavailable');await refuse()}
    return
   }
   if(locked&&(top||req.isNavigationRequest()||!['GET','HEAD','OPTIONS'].includes(method))){
    if(req.isNavigationRequest())diagnostic('instruction navigation held')
    else if(!telemetry(url,method))failure='other write held'
    req.abort().catch(()=>{})
    return
   }
   if(!blocked&&!top&&method==='POST'&&req.frame()===page.mainFrame()&&page.url()===scope.posting+'/apply/applyManually'&&fence.location(page.url())&&fence.takeFinal(url,method)){
     request=req
     req.continue().catch(()=>{blocked=true})
     return
   }
   const permit=!blocked&&fence.permits(url,method,top,diagnostic)
   if(permit&&['POST','PUT','PATCH'].includes(method)&&new URL(url).pathname.endsWith('/questionnaireresponse'))questionnaires.add(req)
   if(permit&&method!=='GET'&&/jobapplications$/.test(url))diagnostic('draft initialized')
   if(!permit&&!top&&telemetry(url,method)){req.abort().catch(()=>{});return}
   if(!permit&&(top||!['GET','HEAD','OPTIONS'].includes(method))){
    const u=new URL(url)
    if(u.pathname.includes('/jobpostings/'))diagnostic('posting-match:'+u.pathname.includes('/'+scope.posting.split('/').at(-1)+'/')+' query:'+Boolean(u.search))
    const path=u.pathname.split('/').map(x=>/^[a-zA-Z_-]{1,29}$/.test(x)?x:'_').join('/')
    diagnostic(method+' denied '+path.slice(0,150))
    if(top||/submit|withdraw|finaliz|delete|completeapplication/i.test(u.pathname))blocked=true
   }
   ;(permit?req.continue():req.abort()).catch(()=>{blocked=true})
 })
 const open=async()=>{
   need(!blocked&&await current(),'identity')
   const response=await page.goto(scope.posting,{waitUntil:'domcontentloaded',timeout:25000})
   need(response.ok()&&page.url()===scope.posting,'posting')
   await page.waitForFunction((id,title,email)=>document.body.innerText.includes(id)&&document.body.innerText.includes(title)&&
     document.body.innerText.toLowerCase().includes(email),{timeout:13000},scope.reqId,scope.title,scope.mailbox)
   await wait(1300)
 }
 const history=await browser.newPage()
 await history.setViewport({width:1400,height:1150})
 try{
   await history.setBypassServiceWorker(true)
   await history.setRequestInterception(true)
   const url=scope.home+'/userHome'
   history.on('request',r=>{
    const ok=r.isNavigationRequest()?r.url()===url&&r.method()==='GET':
      ['GET','OPTIONS','HEAD'].includes(r.method())&&fence.permits(r.url(),r.method())
    ;(ok?r.continue():r.abort()).catch(()=>{})
   })
   const response=await history.goto(url,{waitUntil:'domcontentloaded'})
   need(response?.status()!==429,'restricted')
   need(response?.ok()&&history.url()===url,'history_load')
   await wait(6800)
   const read=async()=>candidateHistory(await history.evaluate(observeHistory),scope)
   const state=await read()
   diagnostic('history '+state)
   if(scope.delivery===true||scope.draftVisit===true){
    need(['empty','other','draft'].includes(state),'history_'+state)
    await wait(350)
    need(history.url()===url&&await read()===state&&await current(),'history_changed')
    resume=state==='draft'
   }else if(state!=='empty'||scope.verifyDraft===true){
    const record=await history.evaluate(()=>document.body.innerText.slice(0,5500))
    need(!['identity','challenge','prior','incomplete'].includes(state)&&typeof reviewHistory==='function'&&await reviewHistory(record)===true&&await current(),'history')
   }
 }finally{await history.close()}
 if(scope.delivery===true)diagnostic('opening posting')
 await open()
 return {page,resume,
 instructionsRendered:()=>rendered,
 instructionDetail(){
   return ['Instructions '+(readStatus||'not observed'),'form definition '+(definitionStatus||'not observed')+
     (definitions>1?' ('+definitions+' reads)':''),failure,rendered?'':renderError||'page did not render'].filter(Boolean).join(' · ')
 },pause(reason){
   need(!manual&&scope.delivery===false&&scope.draftVisit===true&&['assessment','review'].includes(reason),'handoff')
   manual=true
   const bound=page.url()
   need(bound===scope.posting+'/apply/applyManually','location')
   return async()=>{
     if(page.url()!==bound||page.isClosed())return false
     const state=await page.evaluate(surface)
     if(state.applied||state.challenge||!state.text.toLowerCase().includes(scope.mailbox))return false
     if(state.handoff==='assessment'){
       return rendered&&visibleInstructions(state)?'assessment':'instructions'
     }
     return state.review?'review':false
   }
 },action(state,kind){
   const action=navigation(state,kind)
   if((scope.delivery===true||scope.draftVisit===true)&&kind==='resume')need(resume&&action&&normalize(action.label)!=='continue','history_changed')
   return action
  },
  finalControl(state){
   const list=state.buttons.filter(x=>/^submit( application)?$/i.test(x.label)&&x.type==='pageFooterNextButton')
   if(page.url()===scope.posting+'/apply/applyManually'&&state.review&&!state.challenge&&!state.invalid&&!blocked&&fileOK&&list.length===1)return {...list[0],kind:'final'}
  },
  armFinal:()=>fence.armFinal(),
  async receipt(){
   // A button press or a successful HTTP status alone is never proof.
   await page.waitForFunction(()=>/thank you for applying|application (has been )?(submitted|received)/i.test(document.body.innerText),{timeout:14000})
   need(!blocked&&request&&accepted&&await current()&&new URL(page.url()).origin===scope.portal,'receipt')
   const text=await page.evaluate(()=>document.body.innerText)
   need(text.toLowerCase().includes(scope.mailbox)&&(text.includes(scope.reqId)||text.includes(scope.title))&&
    !/error|not (?:been )?submitted|unable to submit|verification code|failed to submit/i.test(text),'receipt')
   return {state:'confirmed',proof:hash([scope.packet,scope.posting,text])}
  },inspect:async()=>{
    for(let n=0;n<20;n++){
     const s=await page.evaluate(surface)
     if(s.handoff||locked){
     // Let the portal finish its own reads. Never refresh, create a
     // request or click a launch control. Stop at an error boundary too.
     if(scope.instructions!==true||scope.delivery!==false)return {handoff:'assessment',challenge:s.challenge,applied:s.applied}
     let now=s
     for(let i=0;i<30&&Date.now()<scope.expires;i++){
       await wait(500)
       now=await page.evaluate(surface)
       if(now.challenge||now.applied||now.review||blocked)break
       if(i>=5&&now.handoff&&definitionStatus&&(pageError(now.text)||visibleInstructions(now)))break
     }
     const signed=!blocked&&Date.now()<scope.expires&&locationOK()&&!now.review&&now.handoff&&now.text.toLowerCase().includes(scope.mailbox)
     rendered=Boolean(signed&&definitionStatus>=200&&definitionStatus<300&&visibleInstructions(now))
     const intro=signed&&readStatus===200&&instructionText(now)?description:''
     return {handoff:'assessment',challenge:now.challenge,applied:now.applied,
       instructions:rendered?instructionText(now):intro||undefined}
    }
    if(!s.step||!/(^|\n)Loading(\n|$)/i.test(s.text)||s.buttons.some(b=>/^(save and continue|submit)$/i.test(b.label)))return s
     await wait(500)
    }
    return page.evaluate(surface)
   },
  valid:async()=>!blocked&&fence.location(page.url())&&await page.evaluate(email=>document.body.innerText.toLowerCase().includes(email),scope.mailbox),
  arm(kind,state){
   transitionUntil=editing&&kind==='advance'&&!locked&&nextAssessment(state)?Date.now()+12000:0
   if(scope.verifyDraft===true){need(['resume','open'].includes(kind),'read only');return}
   if((scope.delivery===true||scope.draftVisit===true)&&!editing){
    need(resume?kind==='resume':kind==='begin'||kind==='open','history_changed')
   }
   if(!editing&&['begin','resume'].includes(kind)){fence.edit(kind==='resume');editing=true}
  },
  control:async action=>page.evaluateHandle(id=>document.querySelectorAll('button,a,[role=button]')[id],action.id),
  reopen:async()=>{
   need(editing&&fence.location(page.url()),'review')
   fence.reopen()
   await page.reload({waitUntil:'domcontentloaded'})
   await wait(6500)
  },enter:(plan,valid)=>{
   need(scope.verifyDraft!==true,'read only')
   return populate(page,fence,plan,valid,scratch)
  }}
}
import {hash} from '../review/material.mjs'
import {checkedClick} from '../executor/observe.mjs'
import {writeFile,unlink} from 'node:fs/promises'
export async function populate(page,fence,plan,valid,scratch='/dev/shm'){
 const surfaceBefore=await page.evaluate(surface)
 need(surfaceBefore.intermediate&&!surfaceBefore.review,'step')
 const q=surfaceBefore.fields.find(x=>x.id===plan.id)
 need(q&&q.label===plan.label&&q.type===plan.type,'field')
 const node=await page.evaluateHandle(i=>document.querySelectorAll('input,textarea,select,[aria-haspopup=listbox],button[aria-haspopup=true],button[data-automation-id=dropdownButton],main button[id*="--"],main button[aria-controls]')[i],q.id)
 const current=async()=>await valid()&&await node.evaluate(e=>e.isConnected&&!e.disabled&&!e.readOnly)&&
  await page.evaluate(surface).then(s=>s.step===surfaceBefore.step&&!s.review&&!s.challenge)
 try{
   need(await current(),'identity')
   const v=plan.value
   if(plan.kind==='file'){
    const {name,sha256,bytes}=plan.document
    const data=Buffer.from(v,'base64')
    need(q.type==='file'&&/^[a-zA-Z0-9_-]+\.pdf$/.test(name)&&data.length===bytes&&hash(data)===sha256&&
      data.subarray(0,5).toString()==='%PDF-'&&await node.evaluate(e=>!e.files.length),'document')
    const path=scratch+'/'+name
    await writeFile(path,data,{flag:'wx',mode:0o600})
    try{
     fence.attachments(true)
     await node.uploadFile(path)
     await page.waitForFunction(name=>document.body.innerText.includes(name),{timeout:15000},name)
     await wait(3900)
    }finally{fence.attachments(false);await unlink(path)}
   }else if(['checkbox','radio'].includes(q.type)){
    need(v===true&&plan.confirmed===true,'consent')
    if(!q.filled){
     const label=await node.evaluateHandle(e=>e.labels?.[0]||e)
     try{await checkedClick(page,label,current)}finally{await label.dispose()}
    }
    need(await node.evaluate(e=>e.checked),'readback')
   }else if(q.type==='button'||q.type==='BUTTON'||plan.choice){
    const path=Array.isArray(v)?v:[v]
    need(path.every(x=>typeof x==='string'&&x.trim())&&await node.evaluate(e=>
     e.getAttribute('aria-haspopup')||e.id.startsWith('primaryQuestionnaire--')||e.id.startsWith('secondaryQuestionnaire--')||e.dataset.automationId==='searchBox'||e.id.endsWith('--source')||e.hasAttribute('aria-controls')||e.getAttribute('role')==='combobox'||e.dataset.automationId==='dropdownButton'||e.closest('[data-automation-id*=multiSelect]')),'widget')
    await checkedClick(page,node,current)
    for(const value of path){
     await wait(850)
     const options=await page.$$('[role=option],[role=menuitem]')
     try{
      const names=await Promise.all(options.map(o=>o.evaluate(e=>e.offsetWidth?e.innerText.trim():'').catch(()=>'')))
      if(names.filter(s=>s===value).length!==1){
       await page.keyboard.press('Escape');await wait(400)
       return {options:names.filter(Boolean)}
      }
      await checkedClick(page,options[names.indexOf(value)],current)
     }finally{for(const o of options)await o.dispose()}
    }
    await wait(600)
    need(await node.evaluate((e,v)=>e.innerText.includes(v)||e.value===v||e.closest('[data-automation-id^=formField]')?.innerText.includes(v.split(' --> ').at(-1)),path.at(-1)),'readback')
   }else{
    need(['text','email','tel','url','textarea','number'].includes(q.type)&&typeof v==='string'&&v.trim()&&!/[\r\n]/.test(v),'value')
    const date=/^dateSection(Month|Day|Year)-input$/.test(q.aid)
    if(date)need(q.aid.includes('Day')?/^(0?[1-9]|[12][0-9]|3[01])$/.test(v):q.aid.includes('Month')?/^(0?[1-9]|1[0-2])$/.test(v):/^\d{4}$/.test(v),'date')
    const before=await node.evaluate(e=>e.value)
    if(before!==v&&!(date&&before&&Number(before)===Number(v))){
     need(!before||before===plan.previous,'existing')
     await node.focus()
     await node.evaluate(e=>e.select())
     await page.keyboard.sendCharacter(v)
     await page.keyboard.press('Tab')
    }
    need(await node.evaluate((e,v,date)=>e.value===v||date&&!!e.value&&Number(e.value)===Number(v)||e.type==='tel'&&e.value.replace(/\D/g,'')===v.replace(/\D/g,''),v,date),'readback')
   }
   await wait(650)
   return {verified:q.id}
 }finally{await node.dispose()}
}

// End only the private draft session. Never look for account controls in a
// live application form, or treat closing Chromium as proof of signing out.
export async function signOutDraft(browser,scope,diagnostic){
 const page=await browser.newPage()
 let armed=false,logout,success=false
 const {home,portal,mailbox,expires}=scope
 const live=()=>Date.now()<expires
 try{
  await page.setBypassServiceWorker(true)
  await page.setRequestInterception(true)
  page.on('request',r=>{
   const u=new URL(r.url()),method=r.method(),top=r.isNavigationRequest()
   let allowed=permit(scope,{url:u.href,method,top,type:r.resourceType()},'home')
   if(/\/(?:signout|logout)(?:\.html?)?\/?$/i.test(u.pathname)){
    allowed=armed&&!logout&&u.origin===portal&&!u.username&&!u.password&&!u.search&&
     !/apply|jobapplication|submit|withdraw|delete/i.test(u.pathname)&&['GET','POST'].includes(method)
    if(allowed)logout=r
   }
   ;(allowed&&live()?r.continue():r.abort()).catch(()=>{})
  })
  page.on('response',r=>{
   if(r.request()===logout){
    success=r.status()>=200&&r.status()<400
    diagnostic('sign-out response '+r.status())
   }
  })
  await page.goto(home,{waitUntil:'domcontentloaded'})
  await page.waitForFunction(email=>document.body.innerText.toLowerCase().includes(email),{timeout:12000},mailbox)
  const press=async(label,exit)=>{
   const selector='button,a,[role=menuitem],[role=button]'
   const nodes=await page.$$(selector)
   const matches=[]
   try{
    for(const n of nodes)if(await n.evaluate((e,t)=>e.getClientRects().length&&e.innerText.trim().toLowerCase()===t,label))matches.push(n)
    need(matches.length===1,'account control')
    const control=matches[0]
    await checkedClick(page,control,async()=>live()&&page.url()===home&&await control.evaluate((e,t,email)=>
     e.innerText.trim().toLowerCase()===t&&document.body.innerText.toLowerCase().includes(email),label,mailbox),
     ()=>{armed=exit})
   }finally{await Promise.allSettled(nodes.map(n=>n.dispose()))}
  }
  if(!await page.evaluate(()=>/^sign out$/im.test(document.body.innerText))){
   await press(mailbox,false)
   await page.waitForFunction(()=>/^sign out$/im.test(document.body.innerText),{timeout:5000})
  }
  await press('sign out',true)
  const signedOut=email=>!document.body.innerText.toLowerCase().includes(email)&&
    [...document.querySelectorAll('button,a,[role=button]')].some(n=>n.offsetWidth&&/^sign in$/i.test(n.innerText.trim()))
  try{await page.waitForFunction(signedOut,{timeout:5000},mailbox)}
  catch{
   // A logout redirect can leave a blank page. Check the original public
   // home in this same browser once, without repeating the account action.
   need(success&&live(),'sign-out')
   await page.goto(home,{waitUntil:'domcontentloaded'})
   await page.waitForFunction(signedOut,{timeout:11000},mailbox)
  }
  diagnostic(success?'sign-out confirmed':'signed-out page only')
 }catch{diagnostic(logout?'sign-out unverified':'sign-out unavailable')}
 finally{await page.close().catch(()=>{})}
}
import {permit} from '../accounts/portal.mjs'

// Only the owner's draft host receives instruction text. No links, answers,
// provider frames or form values travel with it.
const pageError=text=>/something went wrong|refresh the page|failed to|try again|unable to load|problem loading your assessment/i.test(text)
function visibleInstructions(s){
 return !pageError(s.text)&&!s.review&&!s.invalid&&!!instructionText(s)&&
   s.buttons.some(b=>b.type==='inlineAssessmentButton'||/^(?:take|start|begin) (?:the )?assessment$/i.test(b.label))
}
export function publicIntroduction(value){
 if(typeof value!=='string'||value.length>16000)return ''
 // Plain text only. Refuse links, hidden content, opaque tokens and prompts.
 const text=value.replace(/<\/?(?:p|br|li|ol|ul|strong|em|b|i|div|span|h[1-6])\s*\/?>/gi,' ')
   .replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim()
 if(text.length>3600||/[<>@]|https?:|www\.|[\w-]{28,}|\b(?:question\s*\d+|choose (?:one|the correct)|time remaining|password|code to enter|access code)\b/i.test(text))return ''
 return text
}
export function instructionText(s){
 if(s.challenge||s.applied||!s.handoff||s.fields.some(f=>f.label||f.type!=='submit'))return ''
 const part=s.text.split(/current step\s+\d+\s+of\s+\d+\s+/i)[1]||''
 const text=part.split(/\n(?:Follow Us|US State Privacy|Back|Save and Continue)\s*(?:\n|$)/i)[0]
 if(/\b(?:question\s*\d+|choose (?:one|the correct)|time remaining|password|code to enter|access code)\b/i.test(text))return ''
 return text.replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+|[a-z0-9_-]{30,}/gi,'[private]').slice(0,3600).trim()
}

// Only an immediately following step counts. Future labels elsewhere on
// the page cannot turn ordinary form editing into an assessment handoff.
export function nextAssessment(state){
 if(!state?.intermediate||state.invalid||state.challenge||state.applied||state.review)return false
 const m=state.text?.match(/current step\s+(\d+) of (\d+)\s*\n[^\n]+\n\s*step (\d+) of (\d+)\s+(?:take (?:an? )?|complete (?:an? )?)?(?:online )?assessments?\b/i)
 return !!m&&+m[1]+1===+m[3]&&m[2]===m[4]&&+m[3]<=+m[4]
}
