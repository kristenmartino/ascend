import {confirmRegistration} from './registration.mjs'
import {incoming,address} from '../mail/message.mjs'
import {requireStep as need} from '../executor/observe.mjs'
import {setTimeout as wait} from 'node:timers/promises'

// Only poll during an approved, pending signup. The mailbox stays on the
// trusted server. The browser receives only a checked first-party destination.
export async function activate(scope,requested,{read,claim,visit}){
 const {sender,subject,mailbox,portal,tenant}=scope
 need(scope.mode==='rehearse'?sender==='registration@example.invalid':
    /^[a-z0-9._+-]+@otp\.workday\.com$/.test(sender),'origin')
 for(let n=0;n<11&&Date.now()+31000<scope.expires;n++){
   const messages=await read({since:requested,until:Date.now()+1})
   const matching=messages.filter(m=>incoming(m,mailbox)&&address(m.from)===sender&&m.subject===subject)
   if(!matching.length){await wait(3000);continue}
   need(matching.length===1,'ambiguous')
   const [m]=matching
   const urls=m.bodyPreview?.match(/https:\/\/[^\s<>"\]]+/g)
   need(urls?.length===1,'destination')
   const url=new URL(urls[0])
   const parts=url.pathname.replace(/\/$/,'').split('/')
   need(url.origin===portal&&parts.length===4&&parts[1]===tenant&&parts[2]==='activate'&&
     /^[\w-]{32,128}$/.test(parts[3])&&!url.search&&!url.hash,'destination')
   return confirmRegistration({scope,record:{state:'pending',owner:scope.applicant,ref:scope.account,
     tenant,portal,email:mailbox,requested},sender,message:{...m,activation:url.href},activationPath:url.pathname,
     verifySender:async()=>address(m.sender)===sender&&m.toRecipients.length===1,visit,claim})
 }
 return false
}

// Explicit operator recovery only. The existing task remains immutable and a
// single claim must bind the independently received invitation to its login.
// No access to a registration action, password reset or application.
export async function completePending(scope,{read,claim,release,isolate}){
 const {requested,applicant,account,portal,tenant,mailbox,expires}=scope
 need(scope.posting===scope.home&&scope.packet&&scope.session&&scope.mode==='register'&&scope.continuation===true&&scope.approved===true&&scope.purpose==='registration'&&
   Number.isSafeInteger(requested)&&requested<=Date.now()&&Date.now()-requested<1800000&&
   expires>Date.now()&&expires<=Date.now()+105000,'identity')
 return isolate(scope,async invoke=>{
   let claimed=false
   const ok=await activate(scope,requested,{read,claim:async(ref,key)=>{
     if(claimed||ref!==account||!await claim(ref,key))return false
     claimed=true
     return true
   },visit:async activation=>claimed&&await invoke({scope,phase:'activation',activation})==='activated'})
   need(ok&&claimed&&Date.now()<expires,'activation')
   const entry=await release()
   need(entry&&entry.ref===account&&entry.owner===applicant&&entry.portal===portal&&
     entry.tenant===tenant&&entry.email===mailbox&&Date.now()<expires,'identity')
   need(await invoke({scope,phase:'login',entry})==='verified','login')
   return 'verified'
 })
}
