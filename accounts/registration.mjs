// Trusted browser host only. A page and the model never supply the destination,
// grant or vault identity. No application actions belong in this module.
import {requireStep as need} from '../executor/observe.mjs'
import {hash} from '../review/material.mjs'
import {address,incoming} from '../mail/message.mjs'
function authorize(scope,now){
 const u=new URL(scope.home)
 need(scope.approved===true&&scope.purpose==='registration'&&scope.applicant&&scope.mailbox&&
   scope.portal===u.origin&&u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&!u.search&&
   scope.tenant&&u.pathname.split('/').filter(Boolean).at(-1)===scope.tenant&&now()<scope.expires,'identity')
}
export async function register({scope,storage,inspect,fill,create,now=Date.now}){
 authorize(scope,now)
 const prior=await storage.find(scope)
 if(prior)return {state:prior.state,existing:true}
 const valid=async()=>{
   authorize(scope,now)
   const p=await inspect()
   need(p.home===scope.home&&p.purpose==='registration'&&p.terms===scope.terms&&p.challenge===false,'review')
 }
 await valid()
 const ref=await storage.reserve(scope)
 await valid()
 await storage.use(scope,ref,async entry=>{
   need(entry.owner===scope.applicant&&entry.email===scope.mailbox&&entry.portal===scope.portal&&
     entry.tenant===scope.tenant&&entry.ref===ref&&entry.password?.length>=16,'mismatch')
   await valid()
   need(await fill(entry.email,entry.password)===true,'fields')
 })
 await valid()
 need(await storage.transition(scope,ref,'staged','requested')===true,'used')
 await valid()
 const state=await create()
 need(['pending','verified','review'].includes(state),'unknown')
 need(await storage.transition(scope,ref,'requested',state)===true,'state')
 return {state,existing:false}
}

// Only a separately verified, current registration may consume a first-party
// activation URL. No resets, generic redirects, or links from the periodic scan.
export async function confirmRegistration({scope,record,message,sender,verifySender,activationPath,visit,claim,now=Date.now}){
 authorize(scope,now)
 need(record.state==='pending'&&record.owner===scope.applicant&&record.tenant===scope.tenant&&
   record.portal===scope.portal&&record.email===scope.mailbox&&record.ref&&sender&&incoming(message,scope.mailbox)&&
   address(message.from)===sender&&await verifySender(message,scope)===true,'origin')
 const received=Date.parse(message.receivedDateTime)
 need(received>=record.requested&&received<=now()&&now()-record.requested<=30*60000,'stale')
 const u=new URL(message.activation)
 need(u.origin===scope.portal&&!u.username&&!u.password&&!u.hash&&activationPath.startsWith('/')&&
   u.pathname===activationPath&&activationPath.split('/').includes(scope.tenant)&&
   !/reset|password|redirect|apply|submit/i.test(u.href)&&/confirm|activate|verify/i.test(u.pathname)&&
   [...u.searchParams].every(([k,v])=>/^(token|code|id)$/i.test(k)&&/^[A-Za-z0-9._~-]+$/.test(v)),'destination')
 need(await claim(record.ref,hash([scope.applicant,message.internetMessageId||message.id]))===true,'used')
 authorize(scope,now)
 return await visit(u.href,scope)===true
}

// Select the single accessible action. Some pages keep a hidden native
// submit element underneath a separate keyboard-accessible button.
export async function registrationAction(page,label){
 const action=await page.evaluateHandle(name=>{
   const buttons=[...document.querySelectorAll('button,[role="button"]')].filter(x=>
     !x.closest('[inert],[aria-hidden=true],[hidden]')&&!x.disabled&&x.getAttribute('aria-disabled')!=='true'&&
     x.getBoundingClientRect().width&&x.getBoundingClientRect().height&&
     (x.getAttribute('aria-label')||x.innerText).trim()===name)
   if(buttons.length===1)return buttons[0]
 },label)
 const element=action.asElement()
 need(element,'registration')
 await element.evaluate(x=>x.scrollIntoView({block:'center',behavior:'instant'}))
 need(await element.evaluate(x=>{
   const rect=x.getBoundingClientRect()
   return x.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))
 }),'covered')
 return element
}
