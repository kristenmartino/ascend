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
