// Trusted host. Only an approved account page and the relevant static assets.
// Neither job URLs nor arbitrary user-provided actions enter this adapter.
import {withPortal} from '../executor/continuity.mjs'
import {requireStep as need} from '../executor/observe.mjs'
import {register,registrationAction} from './registration.mjs'
import {hash} from '../review/material.mjs'

export function sites({home,portal,tenant,mode}){
 const u=new URL(home)
 need(u.origin===portal&&home===portal+'/en-US/'+tenant&&/^[\w-]+$/.test(tenant)&&u.href===home,'home')
 if(mode==='rehearse'){
   need(portal==='https://candidate.invalid','home')
   return []
 }
 const wd=u.hostname.match(/^[a-z0-9-]+\.(wd\d+)\.myworkdayjobs\.com$/)?.[1]
 need(['register','login'].includes(mode)&&wd&&portal==='https://'+u.hostname,'home')
 return [u.hostname,wd+'.myworkday.com','prod-'+wd+'.myworkdaycdn.com']
}

// Workday can return the user to a tenant login page after activation.
// This handoff permits a fresh login check, never a verified result by itself.
export function accountReturn(scope,value){
 try{
   const u=new URL(value)
   if(u.origin!==scope.portal||u.username||u.password||u.hash)return false
   const base='/'+scope.tenant
   if(![base,'/en-US'+base].some(path=>[path,path+'/login',path+'/signIn',path+'/userHome'].includes(u.pathname)))return false
   return !u.search||([...u.searchParams].length===1&&[base,'/en-US'+base,base+'/userHome','/en-US'+base+'/userHome'].includes(u.searchParams.get('redirect')))
 }catch{return false}
}

export function permit(scope,{url,method,type,top},step,activation){
 try{
  const u=new URL(url)
  if(u.protocol!=='https:'||u.username||u.password)return false
  if(top)return method==='GET'&&(url===scope.home||(step==='activation'&&(url===activation||accountReturn(scope,url))))
  if(u.origin!==scope.portal)return method==='GET'&&sites(scope).slice(1).includes(u.hostname)&&
    !u.port&&['script','stylesheet','font','fetch','image'].includes(type)
  const path=decodeURIComponent(u.pathname)
  if(/%|\\/.test(path))return false
  // Ignore only the two routing identifiers in a recognized careers prefix.
  const cxs=path.match(/^\/wday\/cxs\/([\w-]+)\/([\w-]+)(\/.*)$/)
  if(cxs&&cxs[2]!==scope.tenant)return false
  const action=cxs?cxs[3]:path
  if(/\/(?:job|jobapplications?|apply\w*|application\w*|submit\w*|reset\w*|upload\w*|resumes?|changepassword|attachments?|withdraw\w*|forgot\w*)(?:\/|$|\.)/i.test(action))return false
  if(['GET','HEAD','OPTIONS'].includes(method))return true
  if(method!=='POST'||!['xhr','fetch'].includes(type))return false
  // Allow the site's own browser-managed startup resource. Never read its
  // payload or interact with a human verification prompt.
  if(path.startsWith('/cdn-cgi/challenge-platform/'))return step==='home'||step==='activation'
  if(cxs&&action==='/jobs')return step==='home'||step==='activation'
  if(step==='login')return /\/(?:login|signIn|authenticate|loginWithEmail)(?:\.htmld?)?\/?$/i.test(path)
  if(step==='registration')return /\/(?:createAccount|register|registration)(?:\.htmld?)?\/?$/i.test(path)
  return step==='activation'&&/\/(?:activate|verify)\/?$/i.test(path)
 }catch{return false}
}
// Emit only a bounded, non-sensitive stop reason. Never retry a blocked
// request in this task, including when the timer has already elapsed.
export function retryDelay(value,now=Date.now()){
 const text=value?.trim()||''
 if(/^\d{1,10}$/.test(text))return Number(text)
 if(!/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(text))return null
 const date=Date.parse(text)
 return Number.isFinite(date)?Math.max(0,Math.ceil((date-now)/1000)):null
}
async function open(browser,scope,stage,mock,activation){
 const page=await browser.newPage()
 await page.setViewport({width:1440,height:1420})
 page.setDefaultTimeout(12000)
 await page.setBypassServiceWorker(true)
 await page.setRequestInterception(true)
 let step=activation?'activation':'home',blocked=false
 let limited=false
 const mark=s=>{need(!limited,'challenge');stage(s);step=s}
 page.on('response',r=>{
   if(limited||r.status()!==429)return
   limited=blocked=true
   const delay=retryDelay(r.headers()['retry-after'])
   stage('throttled:'+step+':'+(delay??'unknown'))
   // Interrupt even a stalled dialog. No more requests in this browser.
   page.close().catch(()=>{})
 })
 const check=()=>{
   need(!blocked&&page.url()===scope.home&&Date.now()<scope.expires,'home')
 }
 page.on('request',req=>{
   const top=req.isNavigationRequest()&&req.frame()===page.mainFrame()
   const allow=!limited&&Date.now()<scope.expires&&permit(scope,{top,url:req.url(),method:req.method(),type:req.resourceType()},step,activation)
   if(!allow&&(top||req.method()==='POST'&&new URL(req.url()).origin===scope.portal&&!req.url().endsWith('/jobs')))blocked=true
   const action=!allow?req.abort():mock?mock(req):req.continue()
   action.catch(()=>{blocked=true})
 })
 const response=await page.goto(activation||scope.home,{waitUntil:'domcontentloaded',timeout:22000})
 need(![403,429].includes(response?.status()),'challenge')
 need(response?.ok(),activation?'activation':'home')
 if(activation){
   const outcome=await page.waitForFunction(()=>{
     const t=document.body?.innerText||''
     if(/expired|invalid (?:link|token)|no longer valid|unable to verify|verification failed|could not verify|error occurred|verify you are human|verification code/i.test(t))return 'stop'
     if(/\bsign out\b/i.test(t)&&/candidate home/i.test(t))return 'login'
     if(/account (?:has been |is )?(?:successfully )?(?:activated|verified)|verification complete/i.test(t))return 'ok'
     if([...document.querySelectorAll('button,a,[role=button]')].some(n=>n.offsetWidth&&/^sign in$/i.test(n.innerText?.trim())))return 'login'
   })
   need(await outcome.jsonValue()!=='stop'&&!blocked&&Date.now()<scope.expires&&
     (page.url()===activation||accountReturn(scope,page.url())),'activation')
 }
 return {page,check,mark}
}
async function inspect(view,creating){
 const {page,check}=view
 check()
 const state=await page.evaluate(()=>{
   const visible=x=>x.offsetWidth&&x.offsetHeight&&!x.closest('[inert],[aria-hidden=true],[hidden]')
   const inputs=[...document.querySelectorAll('input')].filter(visible)
   return {terms:inputs.filter(x=>x.type==='checkbox').map(x=>x.labels?.[0]?.innerText.trim()),
    passwords:inputs.filter(x=>x.type==='password').length,
    challenge:[...document.querySelectorAll('iframe')].some(x=>visible(x)&&x.offsetHeight>90&&/captcha|verification|challenge/i.test(x.title+' '+x.src))||
      /verify you are human|verify you are a human|verification code|two.factor authentication|enter (?:the )?security code/i.test(document.body.innerText)}
 })
 need(!state.challenge,'challenge')
 need(state.passwords===(creating?2:1),'form')
 return state.terms
}
// Runs in Chromium. A loading modal can leave the background controls in
// the DOM. Inspect only the currently visible, enabled account choices.
function accountChoice(phase,creating){
 const visible=n=>n.offsetWidth&&n.offsetHeight&&n.checkVisibility({visibilityProperty:true,opacityProperty:true})&&
   !n.closest('[inert],[hidden],[aria-hidden=true]')
 const body=document.body?.innerText||''
 if(/verify you are (?:a )?human|verification code|two.factor authentication|enter (?:the )?security code|too many requests|access denied/i.test(body)||
    [...document.querySelectorAll('iframe')].some(n=>visible(n)&&n.offsetHeight>90&&/captcha|verification|challenge/i.test(n.title+' '+n.src)))return 'challenge'
 if(creating&&/account already exists|email (?:address )?(?:is )?already (?:in use|registered)/i.test(body))return 'existing'
 const passwords=[...document.querySelectorAll('input[type=password]')].filter(visible)
 const actions=[...document.querySelectorAll('a,button,[role=button]')].filter(n=>visible(n)&&!n.disabled&&!n.closest('[aria-disabled=true]'))
 const unique=name=>{
   const matches=actions.filter(n=>(n.innerText?.trim()||n.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ').toLowerCase()===name)
   if(matches.length===1)return matches[0]
 }
 if(phase==='home'&&!passwords.length){
   const decline=unique('decline')
   if(decline&&/cookie/i.test(body)&&/cookie/i.test(decline.parentElement?.parentElement?.innerText||'')&&
      unique('accept cookies')&&!decline.form)return decline
 }
 if(phase==='home'||phase==='cookies')return !passwords.length&&unique('sign in')||null
 if(passwords.length===(creating?2:1)&&passwords.every(i=>!i.disabled&&!i.readOnly))return 'ready'
 if(phase==='fields'||passwords.length>1)return null
 if(!passwords.length&&phase==='choice'){
   const email=unique('sign in with email')
   if(email)return email
 }
 if(creating){
   const link=unique('create account')
   // Never treat a submit control in an existing form as navigation.
   if(!link||link.form&&link.type==='submit')return null
   if(passwords.length===1&&passwords[0].autocomplete!=='new-password')return link
   if(!passwords.length&&!link.closest('form')&&link.matches('a,button[type=button]')&&
     ![...(link.closest('[role=dialog],dialog')||document).querySelectorAll('input')].some(visible))return link
 }
 return null
}
async function form(view,creating){
 const {page,check,mark}=view
 let phase='home'
 const until=Date.now()+30000
 while(true){
   if(phase!=='home')mark('form_'+phase)
   const node=await page.waitForFunction(accountChoice,{timeout:Math.max(1,Math.min(20000,until-Date.now()))},phase,creating)
   check()
   const button=node.asElement()
   if(!button){
     const state=await node.jsonValue()
     need(state!=='challenge','challenge')
     need(state==='ready','form')
     break
   }
   const label=await button.evaluate(n=>(n.innerText?.trim()||n.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ').toLowerCase())
   need(phase==='home'?['decline','sign in'].includes(label):phase==='cookies'?label==='sign in':phase==='choice'&&label==='sign in with email'||
     creating&&phase!=='fields'&&label==='create account','form')
   check()
   await button.click()
   phase=label==='decline'?'cookies':label==='sign in'?'choice':label==='sign in with email'?'email':'fields'
 }
 mark('form')
 await inspect(view,creating)
}
// A visible keyboard control may say Submit while its native sign-in
// button is hidden from assistive technology. Require proof from the exact
// enclosing sign-in form before considering that generic label.
export function loginControl(email,password){
 const owner=password.form||password.closest('[role=dialog]')
 if(!owner||!owner.contains(email)||owner.querySelectorAll('input[type=password]').length!==1)return null
 const native=[...owner.querySelectorAll('button[type=submit],input[type=submit]')]
 const hiddenSignIn=owner.tagName==='FORM'&&email.form===owner&&native.length===1&&
   native[0].getAttribute('aria-hidden')==='true'&&!native[0].disabled&&
   native[0].innerText?.trim()==='Sign In'&&(!owner.hasAttribute('action')||new URL(owner.action,location.href).origin===location.origin)
 const items=[...owner.querySelectorAll('button,[role=button]')].filter(n=>{
   if(!n.offsetWidth||!n.offsetHeight||n.disabled||n.closest('[hidden],[aria-hidden=true],[inert],[aria-disabled=true]'))return false
   const name=(n.getAttribute('aria-label')||n.innerText).trim()
   return name==='Sign In'||(hiddenSignIn&&name==='Submit'&&n.getAttribute('role')==='button')
 })
 if(items.length!==1)return null
 const [button]=items
 button.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
 const rect=button.getBoundingClientRect()
 return button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))?button:null
}
async function fill(view,entry,creating){
 const {page,check}=view
 const field=async(type,index=0)=>(await page.waitForFunction((type,index)=>{
  const items=[...document.querySelectorAll('input')].filter(i=>i.offsetWidth&&i.offsetHeight&&!i.disabled&&!i.readOnly&&
   !i.closest('[inert],[hidden],[aria-hidden=true]')&&(type==='email'?/^Email Address/i.test(i.labels?.[0]?.innerText.trim()||''):i.type===type))
  if(type!=='email'||items.length===1)return items[index]
 },{},type,index)).asElement()
 const targets=[['email',0,entry.email],['password',0,entry.password]]
 if(creating)targets.push(['password',1,entry.password])
 for(const [type,index,value] of targets){
   const el=await field(type,index)
   await inspect(view,creating)
   need(await el.evaluate(i=>!i.value),'form')
   await el.type(value,{delay:18})
 }
 if(creating){
   const terms=await inspect(view,true)
   need(hash(terms)===view.terms,'form')
   for(const [i,label] of terms.entries()){
     need(label&&!/optional|marketing|subscribe|opt in/i.test(label),'form')
     const el=await field('checkbox',i)
     check()
     if(!await el.evaluate(x=>x.checked))await el.click()
     need(await el.evaluate(x=>x.checked),'form')
   }
 }
 return async()=>{
   const submit=creating?await registrationAction(page,'Create Account'):
     (await page.waitForFunction(loginControl,{},await field('email'),await field('password'))).asElement()
   for(const [type,i,v] of targets)need(await (await field(type,i)).evaluate((x,s)=>x.value===s,v),'form')
   const labels=await inspect(view,creating)
   need(!creating||hash(labels)===view.terms,'form')
   check()
   view.mark(creating?'registration':'login')
   await submit.click()
 }
}
export const accountStep=input=>runAccount(input)
// Separate trusted entry point. Scheduled account tasks never get this callback.
export function prepareWithLogin(input,prepare,finish){
 const {scope,phase}=input
 need(phase==='login'&&scope.mode==='login'&&scope.purpose==='draft'&&scope.approved===true&&
  scope.posting.startsWith(scope.home+'/job/')&&typeof prepare==='function','scope')
 return runAccount(input,prepare,finish)
}
async function runAccount({scope,entry,phase,activation,root,launch,stage,mock,awaitLink},prepare,finish){
 sites(scope)
 need((scope.mode==='rehearse')===!!mock&&Date.now()<scope.expires,'home')
 if(phase==='activation'){
   const prefix=scope.portal+'/'+scope.tenant+'/activate/'
   need(scope.mode!=='login'&&activation?.startsWith(prefix)&&/^[\w-]{32,128}\/?$/.test(activation.slice(prefix.length)),'activation')
   const browser=await launch({})
   try{await open(browser,scope,stage,mock,activation);return 'activated'}finally{await browser.close()}
 }
 need(entry.owner===scope.applicant&&entry.email===scope.mailbox&&entry.portal===scope.portal&&
   entry.tenant===scope.tenant&&entry.ref===scope.account&&entry.password?.length>=16,'identity')
 if(phase==='registration'){
   need(scope.mode!=='login'&&!scope.continuation,'registration')
   const browser=await launch({})
   try{
     const view=await open(browser,scope,stage,mock)
     view.terms=scope.terms
     await form(view,true)
     // The durable reservation and single handoff already happened on the host.
     let state='staged',submit
     const result=await register({scope,storage:{find:()=>null,reserve:()=>entry.ref,use:(s,r,cb)=>cb(entry),
       transition:(s,r,from,to)=>state===from&&!!(state=to)},
       inspect:async()=>({purpose:scope.purpose,home:scope.home,challenge:false,terms:hash(await inspect(view,true))}),
       fill:async()=>!!(submit=await fill(view,entry,true)),create:async()=>{
         await submit()
         // A registration may send the invitation without replacing the
         // form. Only the host's matched email can advance to activation.
         const status=await view.page.waitForFunction(()=>{
           const t=document.body.innerText
           if(/already exists|already in use|invalid password|an error occurred|unable to create|verify you are (?:a )?human|verification code/i.test(t))return 'stop'
           if(/check your (?:e-?mail|inbox)|verify your e-?mail|verification e-?mail|activate your account|e-?mail has been sent|we(?:'ve| have) sent|verify your candidate account|verification message|sent.*?to your e-?mail/i.test(t)&&
             ![...document.querySelectorAll('input[type=password]')].some(x=>x.offsetWidth))return 'pending'
         },{timeout:7000}).catch(e=>{
           if(e.name!=='TimeoutError')throw e
           return null
         })
         need(!status||await status.jsonValue()==='pending','registration')
         if(!status){
           const blocked=await view.page.evaluate(()=>[...document.querySelectorAll('iframe,[role=alert],[aria-invalid=true]')].some(
             x=>x.offsetWidth&&x.offsetHeight&&(x.tagName!=='IFRAME'||/challenge|verification|captcha/i.test(x.title+' '+x.src))))
           need(!blocked,'challenge')
         }
         view.check()
         return 'pending'
       }})
     if(!awaitLink||result.state!=='pending')return result.state
     // Discard the registration document before receiving the link. Keep
     // this task's isolated browser context for first-party activation.
     await view.page.close()
     stage('email')
     const link=await awaitLink()
     const prefix=scope.portal+'/'+scope.tenant+'/activate/'
     need(Date.now()<scope.expires&&link.startsWith(prefix)&&/^[\w-]{32,128}\/?$/.test(link.slice(prefix.length)),'activation')
     stage('activation')
     await open(browser,scope,stage,mock,link)
     return 'activated'
   }finally{await browser.close()}
 }
 need(phase==='login','login')
 let view
 return withPortal({scope,root,launch,attest:async browser=>{
   view??=await open(browser,scope,stage,mock)
   view.check()
   const proof=await view.page.evaluate(email=>{
     const t=document.body?.innerText||''
     const signed=/sign out|candidate home/i.test(t)&&!document.querySelector('input[type=password]')
     return {signedIn:signed&&t.toLowerCase().split(/\s+/).includes(email),
       challenge:/verify you are human|enter (?:the )?security code|verification code/i.test(t),priorApplication:/you already applied/i.test(t)}
   },entry.email)
   return {...scope,...proof}
 },signIn:async()=>{
   await form(view,false)
   // A modal can still be mounting when the inputs first become visible.
   // Allow focus transitions to settle before typing, never retry a login.
   if(prepare){
     await new Promise(done=>setTimeout(done,750))
     await inspect(view,false)
   }
   const submit=await fill(view,entry,false)
   await submit()
   await view.page.waitForFunction(()=>/sign out|candidate home|verification code|verify your|invalid email|incorrect/i.test(document.body.innerText),{timeout:17000})
   if(await view.page.evaluate(()=>/verification code|verify your/i.test(document.body.innerText)))view.mark('challenge')
   return true
 }},async({browser,restored,current})=>{
   need(!restored&&await current(),'identity')
   if(prepare)return prepare({browser,current})
   return 'verified'
 },finish)
}
