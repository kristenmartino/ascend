import {invitation} from './invitation.mjs'
import postgres from 'postgres'
import {randomBytes,randomUUID} from 'node:crypto'
import {ca} from '../journal-connection.mjs'
import {hash,requireThat as need} from '../review/material.mjs'
import {vault} from '../mail/vault.mjs'
import {delegated} from '../mail/delegated.mjs'
import {isolated} from './cloud.mjs'
import {activate} from './activation.mjs'

function disposable(){
 const tenant='example',portal='https://candidate.invalid'
 return {tenant,portal,home:portal+'/en-US/'+tenant,applicant:randomUUID(),account:randomUUID(),
  mailbox:'candidate@example.invalid',sender:'registration@example.invalid',subject:'Confirm account',terms:hash(['Accept terms'])}
}
function envelope(s){
 const address=a=>({emailAddress:{address:a}})
 return {from:address(s.sender),sender:address(s.sender),toRecipients:[address(s.mailbox)],isDraft:false,
  id:randomUUID(),subject:s.subject,receivedDateTime:new Date().toISOString(),
  bodyPreview:s.portal+'/'+s.tenant+'/activate/'+hash(s.session)}
}
const failures=['setup','registration','email','storage','activation','home','form','challenge','login','identity','shutdown']
export async function executeTask({task,config,release,isolate=isolated}){
 const demo=task.mode==='rehearse'
 const account=demo?disposable():{applicant:config.owner,mailbox:config.mailbox,account:task.ref,
   home:task.home,portal:task.portal,tenant:task.tenant,sender:task.sender,subject:task.subject,terms:task.terms}
 const scope={...account,mode:task.mode,purpose:task.mode==='login'?'login':'registration',approved:true,
  expires:Date.now()+105000,posting:account.home,session:randomUUID(),packet:task.id}
 let stage='setup'
 try{
   return await isolate(scope,async invoke=>{
     stage='storage'
     const entry=demo?{email:scope.mailbox,owner:scope.applicant,ref:scope.account,tenant:scope.tenant,
       portal:scope.portal,password:randomBytes(24).toString('hex')}:await release()
     need(entry&&entry.ref===scope.account&&entry.owner===scope.applicant&&entry.email===scope.mailbox&&
       entry.portal===scope.portal&&entry.tenant===scope.tenant,'identity')
     const step=async(phase,expected,values)=>{
       stage=phase
       const state=await invoke({scope,phase,...values})
       if(/^throttled:(?:home|form(?:_cookies|_choice|_email|_fields)?|registration|login|activation):(?:unknown|\d{1,11})$/.test(state)){
         console.info('account-worker rate limit',phase,state)
         stage='challenge'
       }else if(['form_cookies','form_choice','form_email','form_fields'].includes(state)){
         console.info('account-worker form step',phase,state)
         stage='form'
       }else if(failures.includes(state))stage=state
       need(state===expected,'stage')
       return true
     }
     if(task.mode!=='login'){
       const requested=Date.now()
       await step('registration','pending',{entry})
       stage='email'
       let consumed=false
       const message=demo?envelope(scope):null
       const verified=await activate(scope,requested,{
         read:window=>demo?[message]:vault(config,async record=>{
           need(record.cache&&!record.paused,'account')
           return invitation(await delegated({config}).reader(record),scope,window)
         }),
         claim:async(ref,key)=>{
           if(ref!==scope.account||consumed)return false
           consumed=true
           if(demo)return true
           return vault(config,record=>{
             const used=record.used??={}
             if(!record.cache||record.paused||used[key])return false
             used[key]=Date.now()
             return true
           })
         },
         visit:activation=>step('activation','activated',{activation})
       })
       need(verified===true,'email')
     }
     await step('login','verified',{entry})
     return 'verified'
   })
 }catch(e){return e.message==='shutdown'?'shutdown':stage}
}
export async function consume(sql,config,isolate=isolated){
 const {owner,mailbox}=config
 const [{task}]=await sql`select ascend_accounts.take_task(${owner},${mailbox}) as task`
 if(!task)return 'idle'
 const release=async()=>{
   const [{entry}]=await sql`select ascend_accounts.task_entry(${owner},${mailbox},${task.id}) as entry`
   return entry
 }
 const state=await executeTask({task,config,release,isolate})
 const [{ok}]=await sql`select ascend_accounts.end_task(${owner},${task.id},${state}) as ok`
 need(ok,'state')
 return state
}
export async function scheduledAccount(config,password){
 const {project,host}=config.db
 need(/^[a-z0-9]{20}$/.test(project)&&process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')==='https://'+project+'.supabase.co'&&
   /^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(host)&&password,'storage')
 const sql=postgres({host,port:6543,database:'postgres',user:'ascend_task_runtime.'+project,password,
   ssl:{ca,rejectUnauthorized:true,servername:host},max:1,fetch_types:false,prepare:false,
   connect_timeout:5,onnotice:()=>{},debug:false})
 try{return await consume(sql,config)}finally{await sql.end({timeout:1})}
}
